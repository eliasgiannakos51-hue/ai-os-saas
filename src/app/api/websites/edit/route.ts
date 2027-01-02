import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { editWebsiteHtml } from "@/lib/website-builder";
import { MAX_REFERENCE_IMAGES } from "@/lib/website-reference-image";
import { downloadReferenceImages } from "@/lib/website-reference-image-server";
import { resolveWebsiteImagePlaceholders, type ImageResolution } from "@/lib/website-image-resolver";
import { enforceUnsplashAttribution } from "@/lib/website-image-placeholders";
import { applyCinematicHeroParallax } from "@/lib/cinematic/hero-storyboard";
import { registerUnsplashUses } from "@/lib/website-image-resolver";
import { makeGeneratedLinksSafe } from "@/lib/website-link-safety";
import {
  describeSecurityScanIssue,
  scanWebsiteHtmlForSecurityIssues,
  stripDisallowedExternalScripts,
} from "@/lib/website-html-security-scan";
import { reviewWebsiteContentSafety } from "@/lib/website-security-review";
import { logSecurityCheck } from "@/lib/security-check-log";
import { getSiteUrl, getSiteHostname } from "@/lib/site-url";
import { nextVersionNumber } from "@/lib/website-versioning";
import { businessBlock } from "@/lib/business/store";
import { fillShop, shopBlock } from "@/lib/payments/shop";
import { soldBy } from "@/lib/payments/shop-store";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { accountHasCapability } from "@/lib/billing/capability-gate";
import { hasActiveBetaBypass } from "@/lib/beta";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import {
  hasEnoughCredits,
  insufficientCreditsMessage,
  resolveEffectivePlan,
  resolveEffectivePlanSlug,
  getPurchasedPackCreditPriceEur,
} from "@/lib/billing/credits";
import { speakingFor } from "@/lib/ai/next/talker";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { reserveCredits, settleReservation, releaseReservation } from "@/lib/billing/reservations";
import { buildUsageReceipt } from "@/lib/billing/usage-receipt";
import { WEBSITE_BUILDER_MODEL } from "@/lib/ai-models";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { logApiError } from "@/lib/log-error";
import { repairInventedNumbers } from "@/lib/website-invented-numbers-repair";
import { normalisePages } from "@/lib/publishing/website-pages";
import { parsePhotoSource } from "@/lib/website-design-brief";
import { enforceSeoHead } from "@/lib/seo/head";
import { enforceImageAltText } from "@/lib/seo/alt-text";
import { injectMotionRuntime } from "@/lib/website-motion";
import { applyEditedDocument, resolveEditTarget, HOME_INDEX } from "@/lib/publishing/page-edit-target";
import { findPageBoxes, markBoxForEdit, readBoxIndex, scopeChangeToBox, takeEditedBox } from "@/lib/website-boxes";

export const dynamic = "force-dynamic";

// Unlike api/websites/generate, this route is NOT split into a fast
// "start" request + background "process" request — the client awaits
// this single request directly, so it had NO explicit maxDuration at
// all before this (silently inheriting the platform default, as low as
// 10s on some tiers) despite calling editWebsiteHtml with the same
// WEBSITE_MAX_TOKENS ceiling as full generation (32000 when this was
// written, 128000 since ce6e60a), now also
// potentially downloading/resizing new reference images and resolving
// image placeholders afterward. This was the single biggest real gap
// found in this pass's timeout audit — a large edit (long change
// request, several new reference images) was genuinely at risk of the
// exact "Network error" symptom already fixed for generation. 300s
// (5 min) is the floor requested for AI-calling endpoints generally;
// full parity with generation's background-job architecture (which
// allows up to 800s) would need the same fast-start-then-process split,
// a larger change out of scope for this pass.
export const maxDuration = 300; // @function-limit 300

const MAX_CHANGE_REQUEST_LENGTH = 20000;

// Website Builder post-generation editing — takes the website's own
// current html_content as context (RLS-scoped read, not trusted from the
// client) plus a free-text change request, and asks Claude for a full
// updated HTML document (lib/website-builder.ts's editWebsiteHtml). Every
// edit appends a new website_versions row and updates user_websites'
// html_content in place, so the preview/download UI always shows the
// latest version without any changes there.
// The model's page came back without the box it was asked to change:
// nothing is saved and nothing is charged, like any failed edit here.
const BOX_LOST = "box_lost";

export async function POST(request: Request) {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { ok: false, error: "ANTHROPIC_API_KEY is not configured on the server." },
        { status: 500 }
      );
    }

    let websiteId: string;
    let changeRequest: string;
    let referenceImagePaths: string[];
    // WHICH page. Absent (or the literal "home") means the home
    // document, which is what every existing caller sends — a site with
    // no sub-pages behaves exactly as it did.
    let pageSlugRaw: string;
    // WHICH BOX of that page (package 4), or none for the whole page.
    let sectionRaw: unknown;
    try {
      const body = await request.json();
      websiteId = typeof body?.websiteId === "string" ? body.websiteId : "";
      changeRequest =
        typeof body?.changeRequest === "string"
          ? body.changeRequest.trim().slice(0, MAX_CHANGE_REQUEST_LENGTH)
          : "";
      referenceImagePaths = Array.isArray(body?.referenceImagePaths)
        ? body.referenceImagePaths.filter((p: unknown): p is string => typeof p === "string").slice(0, MAX_REFERENCE_IMAGES)
        : [];
      pageSlugRaw = typeof body?.pageSlug === "string" ? body.pageSlug.trim().toLowerCase() : "";
      sectionRaw = body?.section;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request body." }, { status: 400 });
    }

    if (!websiteId || !changeRequest) {
      return NextResponse.json(
        { ok: false, error: "A website and a change request are required." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ ok: false, error: "Not authenticated." }, { status: 401 });
    }

    // THE SAME PLAN GATE AS api/websites/generate, and it belongs here
    // because this route calls the model and charges for it. Editing a
    // site IS building a site; a gate on the create path and none on the
    // edit path is a paywall with a second door.
    //
    // NOT on api/websites/[id]/regenerate, deliberately: that one only
    // accepts a website already marked `flagged`, runs free, and exists
    // to repair something the product itself produced badly. Refusing it
    // would leave a downgraded account holding a broken page with no way
    // to fix it, which is a worse outcome than a free repair.
    if (!accountHasCapability(await resolveEffectivePlanSlug(user), "websiteBuilder", isAdminEmail(user.email))) {
      return NextResponse.json(
        { ok: false, code: "not_included", error: "The website builder is not included on this plan." },
        { status: 403 }
      );
    }

    // Circuit breaker: independent of credits (see lib/ai-circuit-breaker.ts).
    const breakerCheck = await checkAiCallAllowed(
      user.id,
      "website_edit",
      // The PAGE is part of what makes this request distinct: "make the
      // heading bigger" on /services is not a repeat of the same words on
      // the home page, and the breaker would otherwise treat it as one.
      fingerprintRequest(websiteId, `${pageSlugRaw}\n${typeof sectionRaw === "number" ? sectionRaw : ""}\n${changeRequest}`)
    );
    if (!breakerCheck.allowed) {
      // Which limit, and when it opens again (lib/website-builder/site-requests.ts).
      return NextResponse.json({ ok: true, edited: false, rateLimited: true, code: breakerCheck.code, retryAt: breakerCheck.retryAt, message: breakerCheck.reason });
    }

    const { data: website, error: fetchError } = await supabase
      .from("user_websites")
      .select("id, html_content, description, pages")
      .eq("id", websiteId)
      .single();

    if (fetchError || !website) {
      return NextResponse.json({ ok: false, error: "Website not found." }, { status: 404 });
    }

    // WHICH DOCUMENT IS BEING EDITED.
    //
    // Resolved here, before the edit lock below, so a request naming a
    // page this site does not have is a 404 that leaves the site
    // editable rather than one that locks it for two minutes.
    //
    // The home page is the site's html_content; every other page lives
    // in the `pages` array. "home" is a RESERVED slug (it is not a URL
    // under /s/<subdomain>/), so it is matched literally here instead of
    // being handed to validatePageSlug, which would reject it.
    const { pages: sitePages } = normalisePages(website.pages);
    const target = resolveEditTarget(website.html_content, sitePages, pageSlugRaw);
    if (!target.ok) {
      // A MACHINE-READABLE REASON BESIDE THE SENTENCE. The English here
      // is developer-facing: the workspace only ever offers pages the
      // site actually has, so a caller reaching this either hand-built
      // the request or is looking at a stale list. The client renders a
      // TRANSLATED sentence off `reason` (dashboard.websiteBuilder.
      // editPageGone) — see the workspace's handleEdit — rather than
      // showing either of these strings to a user.
      return target.reason === "invalid_slug"
        ? NextResponse.json(
            { ok: false, reason: "invalid_page", error: "That is not a page address." },
            { status: 400 }
          )
        : NextResponse.json(
            { ok: false, reason: "unknown_page", error: "That page is not part of this site." },
            { status: 404 }
          );
    }
    const targetIndex = target.index;
    // THE ONE DOCUMENT THE EDIT SEES. Every use of the site's HTML below
    // — the estimate, the model call, the safety passes — reads this,
    // never website.html_content, because sending the home page and
    // saving the result onto a sub-page is precisely the bug this
    // resolution exists to prevent.
    const sourceHtml = target.html;

    // ONE BOX, ONE CHANGE. Checked against the page before anything is
    // held, so a box the page does not have costs nothing and locks
    // nothing.
    const section = readBoxIndex(sectionRaw, findPageBoxes(sourceHtml).length);
    if (section === "bad") {
      // A code and no sentence: the shell only offers boxes the page has.
      return NextResponse.json({ ok: false, reason: "bad_section" }, { status: 400 });
    }

    // Idempotency guard — a real, atomic DB-level claim, not a check-
    // then-act race: this single UPDATE only succeeds (returns a row) if
    // no OTHER edit is currently in flight for this website (or the
    // previous one is stale — over 2 minutes old, presumably crashed/
    // abandoned without clearing itself, see the finally-equivalent
    // release below). Two concurrent edit requests for the same website
    // both reach this UPDATE; Postgres serializes them, and whichever
    // loses sees zero rows returned — genuinely impossible for both to
    // proceed to the real AI call below, unlike a SELECT-then-UPDATE
    // check in application code.
    const staleClaimCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const { data: claimedRows, error: claimError } = await createAdminClient()
      .from("user_websites")
      .update({ editing_started_at: new Date().toISOString() })
      .eq("id", websiteId)
      .eq("user_id", user.id)
      .or(`editing_started_at.is.null,editing_started_at.lt.${staleClaimCutoff}`)
      .select("id");

    if (claimError) {
      logApiError("/api/websites/edit", claimError, { stage: "claim_edit_lock" });
      return NextResponse.json({ ok: false, error: "Something went wrong. Please try again." }, { status: 500 });
    }
    if (!claimedRows || claimedRows.length === 0) {
      return NextResponse.json({
        ok: true,
        edited: false,
        // Named, so the Site says it in the reader's language
        // (lib/website-builder/site-requests.ts); `message` is for logs.
        busy: true,
        message: "A generation is already in progress for this — please wait for it to finish.",
      });
    }

    // Every return path from here on MUST release the claim — otherwise
    // a genuinely failed edit would leave the website locked out of
    // editing for the full 2-minute stale window for no reason. A plain
    // try/finally around the rest of the handler guarantees that: a
    // `return` inside the try below still runs this finally block before
    // actually returning, so every existing early-return further down
    // releases the claim automatically without needing to touch each one
    // individually.
    try {
    // Credits: RESERVE -> EXECUTE -> SETTLE, the same three-phase billing
    // as generation (lib/billing/reservations.ts). The edit used to charge
    // a size-based heuristic (lib/website-edit-cost.ts) — dynamic, but not
    // MEASURED, and priced against the list rate: on Ultimate's €0.008
    // per-credit rate the heuristic could land under the 4x guarantee.
    // Settlement now charges the real usage of every call the edit makes
    // (cheap patch or every regeneration round, plus the safety review).
    const isAdmin = isAdminEmail(user.email);
    const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));
    // THE BYPASS EUR CEILING. checkAiCallAllowed above caps volume for
    // every account; this caps real Anthropic SPEND specifically for the
    // accounts credits do not — admin and active beta. See
    // lib/billing/bypass-ceiling.ts for why this is one check in euros
    // rather than a counter re-implemented per feature.
    if (bypassCredits) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, bypassCredits && !isAdmin);
      if (!ceiling.allowed) {
        return NextResponse.json({ ok: false, error: ceiling.reason }, { status: 429 });
      }
    }
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const accountCreditPriceEur = bypassCredits
      ? pricingConfig.creditPriceEur
      : effectiveCreditPriceEurForAccount(
          plan,
          await getPurchasedPackCreditPriceEur(user.id),
          pricingConfig
        );
    // The current HTML is re-sent as context, so the estimate has to
    // scale with it — that is what the hold is sized from.
    const estimate = estimateForAction(
      "websiteEdit",
      {
        model: WEBSITE_BUILDER_MODEL,
        inputChars: sourceHtml.length + changeRequest.length,
        imageCount: referenceImagePaths.length,
        planSlug: plan?.slug ?? null,
      },
      pricingConfig,
      accountCreditPriceEur
    );
    if (!bypassCredits) {
      const check = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!check.ok) {
        return NextResponse.json({
          ok: true,
          edited: false,
          rateLimited: true,
          // The screen says this in its reader's language from the code
          // and the two numbers; the message is English, for logs
          // (lib/website-builder/site-requests.ts).
          code: "insufficientCredits",
          message: insufficientCreditsMessage(check.remaining, estimate.reserveCredits),
          available: check.remaining,
          needed: estimate.reserveCredits,
        });
      }
    }

    // New reference images attached to THIS edit request (e.g. "add this
    // photo to the hero section") — same download/resize/public-url
    // pipeline as initial generation (lib/website-reference-image-server.ts),
    // reused rather than duplicated. Independently best-effort: one bad
    // image never blocks the edit itself.
    const referenceImages =
      referenceImagePaths.length > 0
        ? await downloadReferenceImages(supabase, referenceImagePaths, "/api/websites/edit")
        : [];
    const formEndpointUrl = `${getSiteUrl()}/api/websites/${websiteId}/submit-form`;

    // RESERVE, before the first AI call, so a second concurrent action
    // sees a balance that already excludes this one.
    const costs = new CostAccumulator();
    let reservationId = "";
    if (!bypassCredits) {
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "website_edit", {
        websiteId,
        estimatedCredits: estimate.estimatedCredits,
      });
      if (!reservation.ok) {
        return NextResponse.json({
          ok: true,
          edited: false,
          rateLimited: true,
          ...(reservation.reason === "insufficient" ? { code: "insufficientCredits" } : {}),
          message:
            reservation.reason === "insufficient"
              ? insufficientCreditsMessage(reservation.available, estimate.reserveCredits)
              : "Could not reserve credits for this edit. No credits were charged — please try again.",
          ...(reservation.reason === "insufficient" ? { available: reservation.available, needed: estimate.reserveCredits } : {}),
        });
      }
      reservationId = reservation.reservationId;
    }

    let updatedHtml: string;
    let usedCheapPatch = false;
    // Out here for the same reason as generation: the photos are
    // registered with Unsplash after the edit is SAVED, and a safety-
    // rejected edit returns below without ever saving.
    let images: ImageResolution = { html: "", used: [], halted: null, dropped: null };
    // THE CHOICE SURVIVES AN EDIT. Without this, an owner who asked for a
    // page with no photographs gets one the first time somebody asks for
    // any change — the edit prompt is not the generation prompt, and the
    // resolver would happily fill a placeholder the model invented.
    const photoSource = parsePhotoSource(website.description ?? "");
    let business = "";
    try {
      void recordAiCallForDailySpend(estimate.estimatedCredits);
      const sold = await soldBy(user);
      business = (await businessBlock(supabase, user.id)) + shopBlock(sold);
      const editResult = await speakingFor(user.id, () => editWebsiteHtml(
        apiKey,
        section === null ? sourceHtml : (markBoxForEdit(sourceHtml, section) ?? sourceHtml),
        (section === null ? changeRequest : scopeChangeToBox(changeRequest)) + (business && `\n\nFOR REFERENCE, used only where the change asks for something about the business:${business}`),
        referenceImages,
        formEndpointUrl,
        costs
      ));
      updatedHtml = editResult.html;
      if (section !== null) {
        // The rest of the page is the STORED page, whatever the model
        // wrote; a page with the box gone is an edit that did not happen.
        const boxed = takeEditedBox(sourceHtml, updatedHtml, section);
        if (!boxed) throw new Error(BOX_LOST);
        updatedHtml = boxed;
      }
      usedCheapPatch = editResult.usedCheapPatch;
      images = await resolveWebsiteImagePlaceholders(updatedHtml, { photoSource });
      updatedHtml = sold.length > 0 ? fillShop(images.html, sold, getSiteUrl(), `${changeRequest}\n${sourceHtml}`).html : images.html;

      // Same enforcement as generation: an edit that adds a nav item can
      // reintroduce <a href="/about"> just as easily as a fresh generation
      // can, and the result is the same — the customer's menu pointing at
      // our login page. See lib/website-link-safety.ts.
      // The site's OTHER pages, so an edit that touches the navigation
      // does not flatten it — see the generate path for what happens
      // without this. Still relative: publish resolves them.
      updatedHtml = makeGeneratedLinksSafe(updatedHtml, {
        pageSlugs: sitePages.map((pg) => pg.slug),
      }).html;

      // THE PATH THIS EXISTS FOR. editWebsiteHtml returns a whole new
      // document, and a model rewriting a section routinely drops the
      // <span class="unsplash-credit"> beside a photo it kept — leaving a
      // hotlinked Unsplash image with nobody's name on it on a live
      // customer site, with nothing red anywhere. The prompt now asks; this
      // makes it true, the same way lib/website-link-safety.ts does for
      // internal links. See lib/website-image-placeholders.ts.
      {
        const attribution = enforceUnsplashAttribution(updatedHtml);
        updatedHtml = attribution.html;
        if (attribution.restored > 0 || attribution.removed > 0) {
          logApiError(
            "/api/websites/edit",
            new Error(
              `Unsplash attribution enforced after edit: ${attribution.restored} credit(s) rebuilt, ${attribution.removed} photo(s) removed as unattributable`
            ),
            { websiteId }
          );
        }
      }

      // AI Output Protection Layer — same two-layer check as generation
      // (see api/websites/generate/process/route.ts's file comment for
      // why): a free static scan, then a small AI content-safety review
      // folded into this SAME already-charged edit call. Unlike a fresh
      // generation, an edit always has a known-good PREVIOUS version to
      // fall back to, so a flagged edit is simply rejected outright
      // (html_content stays unchanged, nothing charged) rather than
      // shipped with a warning.
      // "cinematic-sites" (Phase 1a, agent/mistral 2026-11-08) — same
      // reasoning as api/websites/generate/process/route.ts: one flag
      // read, used by both the strip and the scan so they cannot drift
      // apart on which script path an edited page may keep.
      const cinematicSitesEnabled = await isFeatureOn("cinematic-sites", user);
      // Style ΣΤ — ONLY when the edited page is the site's home page
      // (targetIndex === HOME_INDEX, resolved above from pageSlugRaw):
      // an edit to "Contact" or "About" must not pick up that page's own
      // first <img> (often a small logo, not a hero) and parallax it.
      // Idempotent (lib/cinematic/hero-storyboard.ts's `data-ix-hero`
      // marker), so re-editing the home page repeatedly never doubles
      // the attribute or the caption. Same ordering reason as the
      // generate route: before stripDisallowedExternalScripts, which
      // only strips <script src> and would otherwise run on HTML that
      // doesn't have this step's attribute yet.
      if (cinematicSitesEnabled && targetIndex === HOME_INDEX) {
        updatedHtml = applyCinematicHeroParallax(updatedHtml).html;
      }
      // SCROLL MOTION (lib/website-motion.ts): the page's data-reveal /
      // data-parallax / … attributes get IONEXA's own runtime, refreshed on
      // every edit, so a model that dropped or garbled it cannot leave a
      // page hidden behind a script that never runs.
      updatedHtml = injectMotionRuntime(updatedHtml);
      updatedHtml = stripDisallowedExternalScripts(updatedHtml, cinematicSitesEnabled);
      const securityIssues = scanWebsiteHtmlForSecurityIssues(updatedHtml, { appHost: getSiteHostname() ?? undefined, cinematicSitesEnabled });
      const contentReview = await reviewWebsiteContentSafety(apiKey, updatedHtml, costs, user.id);
      const allIssueDescriptions = [
        ...securityIssues.map(describeSecurityScanIssue),
        ...contentReview.concerns,
      ];

      void logSecurityCheck(supabase, {
        userId: user.id,
        resourceType: "website",
        resourceId: websiteId,
        result: {
          passed: allIssueDescriptions.length === 0,
          checks: ["static HTML scan (script/iframe/handler/form/eval)", "AI content-safety review"],
          issues: allIssueDescriptions,
        },
      });

      if (allIssueDescriptions.length > 0) {
        logApiError("/api/websites/edit", "edited HTML flagged by AI Output Protection Layer", {
          websiteId,
          issues: allIssueDescriptions.join("; "),
        });
        // The promise in the message below is kept literally: the hold is
        // released and nothing is charged. The AI spend on the rejected
        // edit is the business's cost, same as before this change.
        await releaseReservation(user.id, reservationId);
        return NextResponse.json({
          ok: true,
          edited: false,
          flagged: true,
          message: `This edit was blocked by our safety review and wasn't applied: ${allIssueDescriptions.join("; ")}. No credits were charged — your website is unchanged.`,
        });
      }

      // FINDABLE ON THE WEB, re-established after every edit.
      //
      // This is the path where SEO actually goes missing. An edit
      // returns a WHOLE new document, and a model rewriting a section
      // routinely drops the <meta name="description"> or the alt on a
      // photo it kept — the same failure mode as the Unsplash credits
      // above, with the same silence: the page looks identical and the
      // search listing degrades weeks later. The prompt asks; this makes
      // it true. Idempotent, so an edit that changed nothing about the
      // head produces the same head.
      //
      // AFTER the safety review, so a rejected edit never had this work
      // done on it, and so the review reads the model's document rather
      // than ours.
      {
        const withAlt = enforceImageAltText(updatedHtml);
        updatedHtml = enforceSeoHead(withAlt.html).html;
      }
    } catch (err) {
      logApiError("/api/websites/edit", err, { stage: "anthropic_call" });
      await releaseReservation(user.id, reservationId);
      if (err instanceof Error && err.message === BOX_LOST) {
        return NextResponse.json({ ok: false, reason: BOX_LOST }, { status: 502 });
      }
      const errMessage = err instanceof Error ? err.message : "The website edit request failed.";
      // `error` carries the provider's own words and is for logs; the
      // screen says it from the code, and that the hold went back when
      // there was one (an admin or beta account holds nothing).
      return NextResponse.json(
        // `error` carries the provider's own words and is for logs; the
        // screen says it from the code, and that the hold went back when
        // there was one (an admin or beta account holds nothing) — released
        // just above (lib/errors/error-codes.ts).
        {
          ok: false,
          code: "upstreamUnavailable",
          ...(reservationId ? { creditsRefunded: true } : {}),
          error: `${errMessage} No credits were charged — please try again.`,
        },
        { status: 502 }
      );
    }

    // THE SAME CHECK AS GENERATION, on the same rule: never a number the
    // owner did not give. The brief for an EDIT is everything they have
    // ever said about this site — the original description plus every
    // change they have asked for, including this one — because "add our
    // phone 2310 555 123" is the owner giving a number, and a page that
    // then shows it is obeying rather than inventing.
    //
    // MOVED HERE, BEFORE applyEditedDocument/persistence (agent/mistral,
    // 2026-11-08): this used to run AFTER the update below had already
    // written updatedHtml to the database, so the only thing a finding
    // could do was log — never fix what was already saved. Repairing
    // first means the version the owner actually gets is the repaired
    // one, the same "fix and re-check" BUILD-SPECS.md §1.5 requires for
    // generation (api/websites/generate/process, same repair function).
    const { data: priorChanges } = await supabase
      .from("website_versions")
      .select("change_description")
      .eq("website_id", websiteId)
      .eq("user_id", user.id);
    const editBrief = [
      website.description ?? "",
      changeRequest,
      ...(priorChanges ?? []).map((v) => (v.change_description as string | null) ?? ""),
      business,
    ].join("\n");
    const inventedRepair = repairInventedNumbers(updatedHtml, editBrief);
    updatedHtml = inventedRepair.html;
    if (inventedRepair.remaining.length > 0) {
      logApiError(
        "/api/websites/edit",
        new Error(`${inventedRepair.remaining.length} number(s) on the page are not in the brief and could not be placeholdered`),
        {
          websiteId,
          kinds: inventedRepair.remaining.map((n) => n.kind).join(","),
          samples: inventedRepair.remaining.slice(0, 5).map((n) => n.text).join(" | ").slice(0, 200),
        }
      );
    }

    const { count: existingVersionCount } = await supabase
      .from("website_versions")
      .select("id", { count: "exact", head: true })
      .eq("website_id", websiteId);
    const versionNumber = nextVersionNumber(existingVersionCount ?? 0);

    // ONE EDITED DOCUMENT, WRITTEN BACK WHERE IT CAME FROM. A sub-page
    // edit leaves html_content untouched and replaces one entry of the
    // pages array; a home edit does the opposite. Writing updatedHtml
    // into html_content unconditionally would put a sub-page's HTML on
    // the front page — the site would still render, which is what makes
    // it worth being explicit about.
    const saved = applyEditedDocument(website.html_content, sitePages, targetIndex, updatedHtml);
    const nextPages = saved.pages;
    const nextHomeHtml = saved.htmlContent;

    const { data: updatedRecord, error: updateError } = await createAdminClient()
      .from("user_websites")
      .update({ html_content: nextHomeHtml, pages: nextPages.length > 0 ? nextPages : null })
      .eq("id", websiteId)
      .eq("user_id", user.id)
      .select()
      // maybeSingle, not single: the site can be DELETED while the edit
      // was generating. .single() reported that as PGRST116 ("Cannot
      // coerce the result to a single JSON object") — see the same fix in
      // generate/process.
      .maybeSingle();

    // UNSPLASH GUIDELINE 2 — after the edit is SAVED, never before.
    //
    // This route can reject the whole document: a safety-flagged edit
    // returns above with html_content untouched and the owner told their
    // site is unchanged. Registering at resolution time counted those
    // photos as used when nothing was ever stored or shown.
    if (!updateError && updatedRecord) {
      await registerUnsplashUses(
        images.used.filter((photo) => updatedHtml.includes(photo.url)),
        images.halted
      );
    }

    if (updateError || !updatedRecord) {
      if (updateError) logApiError("/api/websites/edit", updateError, { stage: "update" });
      await releaseReservation(user.id, reservationId);
      return NextResponse.json(
        {
          ok: false,
          error: updateError
            ? "Could not save the edit. No credits were charged — please try again."
            : "This website no longer exists — it was deleted while the edit was running. Nothing was charged.",
        },
        { status: updateError ? 500 : 410 }
      );
    }

    // Only now — the AI call succeeded AND the result is durably saved —
    // is this confirmed a success worth charging for. Settlement charges
    // the MEASURED cost of every call this edit made (the cheap patch or
    // every regeneration round, plus the content-safety review) at the
    // account's own per-credit rate and resolved margin, and releases the
    // rest of the hold — the same machinery as generation.
    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "website_edit",
      costs,
      plan,
      bypassCharge: bypassCredits,
      metadata: {
        websiteId,
        usedCheapPatch,
        outputChars: updatedHtml.length,
        estimatedCredits: estimate.estimatedCredits,
        reservedCredits: bypassCredits ? 0 : estimate.reserveCredits,
      },
    });

    // THE WHOLE SITE, not the page that changed. A version is what
    // rollback restores, and restoring one edited sub-page over a site
    // whose other pages have since moved on is not a previous state of
    // anything.
    const { error: versionError } = await supabase.from("website_versions").insert({
      user_id: user.id,
      website_id: websiteId,
      version_number: versionNumber,
      html_content: nextHomeHtml,
      pages: nextPages.length > 0 ? nextPages : null,
      change_description:
        targetIndex === HOME_INDEX ? changeRequest : `[${sitePages[targetIndex].slug}] ${changeRequest}`,
    });
    if (versionError) {
      logApiError("/api/websites/edit", versionError, { stage: "insert_version" });
    }

    return NextResponse.json({
      ok: true,
      edited: true,
      record: updatedRecord,
      usage: buildUsageReceipt({
        creditsCharged: settlement.creditsCharged,
        bypass: bypassCredits,
        wouldHaveCharged: null,
        freeRemaining: null,
      }),
    });
    } finally {
      // Release the claim regardless of how the try block above exits —
      // success, an early return, or an exception. Best-effort: if this
      // update itself fails, the claim still self-expires after 2
      // minutes via the staleClaimCutoff check above, so it can never
      // lock a website out of editing forever.
      const { error: releaseError } = await createAdminClient()
        .from("user_websites")
        .update({ editing_started_at: null })
        .eq("id", websiteId)
        .eq("user_id", user.id);
      if (releaseError) {
        logApiError("/api/websites/edit", releaseError, { stage: "release_edit_lock" });
      }
    }
  } catch (err) {
    logApiError("/api/websites/edit", err);
    return NextResponse.json(
      { ok: false, error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
