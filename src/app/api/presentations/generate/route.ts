import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { recordOrigin } from "@/lib/origin/store";
import { logApiError } from "@/lib/log-error";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { memoryWindowFor } from "@/lib/memory/memory-window";
import { accountHasCapability } from "@/lib/billing/capability-gate";
import { hasActiveBetaBypass } from "@/lib/beta";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import {
  getPurchasedPackCreditPriceEur,
  hasEnoughCredits,
  insufficientCreditsMessage,
  resolveEffectivePlan,
  resolveEffectivePlanSlug,
} from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { loadWorkspaceContext, renderWorkspaceContext } from "@/lib/ai/workspace-context";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { releaseReservation, reserveCredits, settleReservation } from "@/lib/billing/reservations";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { isUnsplashConfigured } from "@/lib/unsplash";
import {
  MAX_BULLETS,
  MAX_OWN_IMAGES,
  MAX_SLIDES,
  MIN_SLIDES,
  checkDeckDescription,
  clampSlideCount,
  deckChartsChars,
  deckEstimateInputChars,
  isImageSource,
  slidesWantingImages,
  type Deck,
  type ImageSource,
  type SlideChart,
} from "@/lib/presentations/deck";
import { deckChartsFrom, ensureChartSlide } from "@/lib/presentations/deck-charts";
import { emailTranslator } from "@/lib/email/email-locale";
import type { TableProfile } from "@/lib/data-analysis/profile";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { generateDeck } from "@/lib/presentations/generate";
import { businessBlock } from "@/lib/business/store";
import { memoryPromptFor } from "@/lib/memory/store";
import { memoryActiveFor } from "@/lib/memory/memory-policy";
import { PRESENTATION_MODEL } from "@/lib/presentations/prompt";
import { resolveOwnImages, resolveUnsplashImages } from "@/lib/presentations/images";
import { isFeatureOn } from "@/lib/flags/flags";
import { researchBrief, withSourcesSlides } from "@/lib/research/research-to-slides";
import { workSignal } from "@/lib/work/stop";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";
// Twenty slides is one long Sonnet call — measured at 40-70s for the
// ceiling — plus up to eight Unsplash searches afterwards.
export const maxDuration = 120; // @function-limit 120

/**
 * DESCRIPTION IN, DECK OUT.
 *
 * The same pipeline every paid route in this app runs, in the same order
 * (scripts/tests/route-refusals.test.mjs holds the order): the body is
 * validated before the user is read, the breaker before the plan, the
 * hold before the model, and nothing is spent before the last refusal.
 *
 * WHAT IS WRITTEN, AND THROUGH WHICH CLIENT. The row goes into
 * ai_presentations through the person's OWN session client, so the
 * 20260803 policies decide the insert — the same table and the same
 * policies the hand-typed notes always used, with the deck in the
 * columns 20260929000000_presentation_decks.sql added. A failed
 * generation writes a row too, with a reason code, because a run that
 * cost a wait is something the person should see in their history.
 *
 * PHOTOS ARE CHOSEN HERE, AFTER THE MODEL. It writes an imageQuery per
 * slide that wants one; this route turns those into Unsplash photos, or
 * hands out the person's own uploads, or drops them — lib/presentations/
 * images.ts. None of that is a model call and none of it costs credits.
 *
 * FROM A RESEARCH REPORT (MASTER 16, package 11), behind the switch
 * "research-slides": `researchId` instead of `description`. The report is
 * read by id AND owner, after the plan gate and before the breaker, and
 * becomes the brief (lib/research/research-to-slides.ts) — so it is
 * estimated, held and settled exactly as a typed description is. Its
 * numbered sources are added after the model's slides by code, from the
 * stored list.
 *
 * FROM A FILE OF THE PERSON'S OWN (MASTER 16, package 13), behind the
 * switch "slides-charts": `dataId` names a spreadsheet already uploaded
 * through api/data-analysis/upload (free, no model). It is read by id AND
 * owner, its charts are computed from its rows here, before anything is
 * spent (lib/presentations/deck-charts.ts), and a file that allows none
 * is refused at that point. The list goes to the model with the brief and
 * into the estimate; the deck that comes back carries at least one of
 * them (ensureChartSlide), with the file's numbers, whatever was written.
 */
export async function POST(request: Request) {
  // NOT "is the Anthropic key set" any more: the call below goes through
  // the router, which can be served by any configured provider
  // (lib/ai/providers/registry.ts). Still refused BEFORE the hold.
  if (!anyProviderConfigured(process.env)) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  // A REPORT BY ID, or a description typed in the field — never both.
  const researchId = typeof body.researchId === "string" && UUID.test(body.researchId) ? body.researchId : null;
  if (body.researchId !== undefined && researchId === null) return NextResponse.json({ error: "bad_research" }, { status: 400 });
  // A FILE BY ID, with a description; not with a report.
  const dataId = typeof body.dataId === "string" && UUID.test(body.dataId) ? body.dataId : null;
  if ((body.dataId !== undefined && dataId === null) || (dataId !== null && researchId !== null)) {
    return NextResponse.json({ error: "bad_data" }, { status: 400 });
  }
  let description = typeof body.description === "string" ? body.description.trim() : "";
  if (researchId === null) {
    const verdict = checkDeckDescription(description);
    if (!verdict.ok) return NextResponse.json({ error: verdict.reason, limit: verdict.limit }, { status: 400 });
  }
  let slideCount = clampSlideCount(body.slideCount);
  const imageSource: ImageSource = isImageSource(body.imageSource) ? body.imageSource : "none";
  const ownImagePaths = Array.isArray(body.ownImagePaths)
    ? body.ownImagePaths.filter((p): p is string => typeof p === "string" && p.length > 0)
    : [];
  if (ownImagePaths.length > MAX_OWN_IMAGES) {
    return NextResponse.json({ error: "too_many_images", limit: MAX_OWN_IMAGES }, { status: 400 });
  }
  // The INTERFACE language is only the fallback: the deck is written in
  // the language the brief is written in (lib/text/resolve-language.ts).
  const uiLocale =
    typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale)
      ? body.locale
      : "en";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
  // A Stop, told apart from a closed page (src/lib/work/stop.ts).
  const work = await workSignal(request, user);

  // THE PLAN GATE, before anything that costs money. V5 shipped this
  // feature and put it in no plan at all; the tiering of 2026-09-13
  // puts it behind `capabilities.presentations`, and this is the line that
  // makes the pricing page's column true rather than decorative.
  // The owner is exempt; a beta credit bypass is NOT — a bypass waives
  // the charge, not what the plan includes.
  if (!accountHasCapability(await resolveEffectivePlanSlug(user), "presentations", isAdminEmail(user.email))) {
    return NextResponse.json(
      { ok: false, code: "not_included", error: "Presentations is not included on this plan." },
      { status: 403 }
    );
  }

  // THE REPORT, the person's own and finished, becomes the brief.
  let reportSources: { title: string; url: string }[] = [];
  if (researchId !== null) {
    const { data: report, error: reportError } = await supabase
      .from("research_reports")
      .select("id, topic, status, sections, sources")
      .eq("id", researchId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (reportError) {
      logApiError("/api/presentations/generate", reportError, { stage: "load_research" });
      return NextResponse.json({ error: "generate_failed" }, { status: 500 });
    }
    if (!report) return NextResponse.json({ error: "research_not_found" }, { status: 404 });
    const made = report.status === "ready" ? researchBrief({ topic: String(report.topic ?? ""), sections: report.sections, sources: report.sources }) : null;
    if (!made) return NextResponse.json({ error: "research_not_ready" }, { status: 409 });
    description = made.brief;
    reportSources = made.sources;
    // Room for the sources slides inside the deck's own ceiling.
    slideCount = Math.max(MIN_SLIDES, Math.min(slideCount, MAX_SLIDES - Math.ceil(reportSources.length / MAX_BULLETS)));
  }

  // THE FILE, the person's own, and the charts it allows — computed here,
  // before the breaker and the hold, so a file with nothing to draw costs
  // nothing. The session client: RLS decides, and the owner filter says it.
  let charts: SlideChart[] = [];
  if (dataId !== null) {
    if (!(await isFeatureOn("slides-charts", user))) return NextResponse.json({ error: "not_enabled" }, { status: 403 });
    const { data: file, error: fileError } = await supabase
      .from("data_analyses")
      .select("id, file_name, title, headers, rows, profile")
      .eq("id", dataId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (fileError) {
      logApiError("/api/presentations/generate", fileError, { stage: "load_data" });
      return NextResponse.json({ error: "generate_failed" }, { status: 500 });
    }
    if (!file) return NextResponse.json({ error: "data_not_found" }, { status: 404 });
    const deckLocale = resolveLanguage(description, uiLocale);
    charts = deckChartsFrom(
      {
        dataId,
        file: String(file.file_name ?? file.title ?? ""),
        headers: Array.isArray(file.headers) ? (file.headers as string[]) : [],
        rows: Array.isArray(file.rows) ? (file.rows as string[][]) : [],
        profile: (file.profile ?? { rowCount: 0, columns: [], duplicateRows: 0, correlations: [] }) as TableProfile,
      },
      emailTranslator(deckLocale)("presentations.chart.other")
    );
    if (charts.length === 0) return NextResponse.json({ error: "no_chart_data" }, { status: 422 });
  }

  // An own-photo path that is not under the person's own folder would be
  // refused by storage RLS at export time; refusing it here says why
  // before anything is spent.
  if (ownImagePaths.some((p) => !p.startsWith(`${user.id}/`))) {
    return NextResponse.json({ error: "bad_image_path" }, { status: 400 });
  }

  try {
    const breaker = await checkAiCallAllowed(
      user.id,
      "presentation_generate",
      fingerprintRequest(description, slideCount, imageSource, dataId)
    );
    if (!breaker.allowed) return NextResponse.json({ error: "rate_limited", code: breaker.code, retryAt: breaker.retryAt, detail: breaker.reason }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ error: "bypass_ceiling", detail: ceiling.reason }, { status: 429 });
    }

    // THE REAL NUMBERS, IF THERE ARE ANY. See the same block in
    // api/posts/generate — the brief steers which modules are read, the
    // caps in lib/ai/workspace-context.ts bound it, the user's own
    // client means RLS decides, and a failed read contributes nothing
    // rather than failing the request.
    //
    // BEFORE THE ESTIMATE, because its characters are sent to the model
    // and therefore belong in the reservation.
    const workspace = await loadWorkspaceContext(supabase, { include: true, brief: description });
    const businessContext = renderWorkspaceContext(workspace);

    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "presentationGenerate",
      {
        model: PRESENTATION_MODEL,
        inputChars: deckEstimateInputChars(description.length + businessContext.length + deckChartsChars(charts), slideCount),
        planSlug: plan?.slug ?? null,
      },
      pricingConfig,
      plan
        ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig)
        : undefined
    );

    let reservationId = "";
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!enough.ok) {
        return NextResponse.json(
          { error: "insufficient_credits", detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) },
          { status: 402 }
        );
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "presentation_generate", {
        slideCount,
        imageSource,
        descriptionChars: description.length,
      });
      if (!reservation.ok) return NextResponse.json({ error: "reserve_failed", detail: reservation.reason }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const locale = resolveLanguage(description, uiLocale);
    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    // WHAT THE PRODUCT ALREADY KNOWS ABOUT THIS PERSON — V6 #2.
    //
    // ONE PREDICATE DECIDES BOTH SIDES. memoryActiveFor reads the global
    // switch, the per-feature switch and the plan's limit together, and a
    // surface that is not read is not written either: lib/chat/memory-policy
    // records what it cost when those two disagreed — Free's limit is 0, the
    // read came back empty, and the write kept making a second paid model
    // call per message for rows nothing would ever read back.
    //
    // Best-effort. A generator must not fail because the memory could not
    // be loaded; an empty block is what a person with memory off sends.
    // What they wrote on «Η επιχείρησή μου» is not memory: it is there whether or not memory is on (lib/business/store.ts).
    const memoryBlock = (memoryActiveFor({
      surface: "presentation",
      user,
      planLimit: memoryWindowFor(plan?.capabilities.chatMemoryLimit ?? 0, isAdmin),
    })
      ? await memoryPromptFor(supabase, user.id, memoryWindowFor(plan?.capabilities.chatMemoryLimit ?? 0, isAdmin), { user, surface: "presentation" })
      : "") + (await businessBlock(supabase, user.id));
    const outcome = await generateDeck({
      description,
      slideCount,
      locale,
      imageSource,
      costs,
      memoryBlock,
      businessContext,
      charts,
      userId: user.id,
      // THE STOP BUTTON: the request's own abort signal. When the person
      // stops, the provider call is aborted with it.
      signal: work,
    });

    if (!outcome.ok && outcome.kind === "aborted") {
      // Nothing produced, nothing charged, no history row — the person
      // did this, and "failed" would be the wrong word for it.
      await releaseReservation(user.id, reservationId);
      return NextResponse.json({ error: "stopped" }, { status: 499 });
    }

    if (!outcome.ok && outcome.kind === "provider") {
      await releaseReservation(user.id, reservationId);
      logApiError("/api/presentations/generate", new Error(outcome.detail), { kind: outcome.kind });
      await recordFailure(supabase, user.id, description, slideCount, "ai_unavailable");
      return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
    }

    if (!outcome.ok) {
      // The model answered and the answer was not a deck. The tokens were
      // spent, so the call SETTLES (as agent-builder does for an unusable
      // configuration) rather than pretending it never happened.
      logApiError("/api/presentations/generate", new Error(outcome.detail), { kind: outcome.kind });
      const settlement = await settleReservation({
        userId: user.id,
        reservationId,
        feature: "presentation_generate",
        costs,
        plan,
        bypassCharge: bypass,
        metadata: { slideCount, imageSource, outcome: outcome.kind },
      });
      await recordFailure(supabase, user.id, description, slideCount, "unusable", settlement.creditsCharged);
      return NextResponse.json({ error: "unusable", creditsCharged: settlement.creditsCharged }, { status: 502 });
    }

    let deck: Deck = withSourcesSlides(outcome.deck, reportSources);
    // The approved picture's colours (docs/design/approved/12-Slides.png); changed on the slide bar.
    if (await isFeatureOn("slides-stage", user)) deck = { ...deck, theme: "warm" };
    if (charts.length > 0) {
      const first = charts[0].source;
      const say = emailTranslator(locale);
      deck = ensureChartSlide(
        deck,
        charts,
        first.aggregation === "count" ? say("presentations.chart.fallbackCount", { x: first.x }) : say("presentations.chart.fallbackTitle", { y: first.y ?? "", x: first.x })
      );
    }
    const wanted = slidesWantingImages(deck);
    if (imageSource === "unsplash") deck = await resolveUnsplashImages(deck);
    else if (imageSource === "own") deck = resolveOwnImages(deck, ownImagePaths);
    const found = deck.slides.filter((s) => s.image !== null).length;

    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "presentation_generate",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: {
        slideCount,
        slides: deck.slides.length,
        imageSource,
        locale,
        imagesWanted: wanted,
        imagesFound: found,
        ...(researchId ? { researchId } : {}),
        ...(dataId ? { dataId, charts: deck.slides.filter((s) => s.chart).length } : {}),
      },
    });

    const { data: row, error: saveError } = await supabase
      .from("ai_presentations")
      .insert({
        user_id: user.id,
        title: deck.title,
        description,
        slide_count: deck.slides.length,
        status: "draft",
        slides: deck,
        locale,
        image_source: deck.imageSource,
        source: "generated",
        credits_charged: settlement.creditsCharged,
      })
      .select("id")
      .single();
    if (saveError) logApiError("/api/presentations/generate", saveError, { stage: "save" });
    if (row && (researchId ?? dataId)) await recordOrigin(supabase, user, { kind: "slides", id: String(row.id) }, researchId ? { kind: "research", id: researchId } : { kind: "analysis", id: String(dataId) });

    return NextResponse.json({
      ok: true,
      id: row?.id ?? null,
      deck,
      creditsCharged: settlement.creditsCharged,
      images: { wanted, found, unsplashConfigured: isUnsplashConfigured() },
    });
  } catch (err) {
    logApiError("/api/presentations/generate", err);
    return NextResponse.json({ error: "generate_failed" }, { status: 500 });
  }
}

/**
 * A history row for a run that produced nothing.
 *
 * Through the session client, so the same RLS that admits a deck admits
 * the record of its failure. A failed insert is logged and swallowed —
 * the response the person is waiting for is the failure itself.
 */
async function recordFailure(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  description: string,
  slideCount: number,
  error: "ai_unavailable" | "unusable",
  creditsCharged = 0
) {
  const { error: insertError } = await supabase.from("ai_presentations").insert({
    user_id: userId,
    title: description.slice(0, 80),
    description,
    slide_count: slideCount,
    status: "draft",
    source: "generated",
    error,
    credits_charged: creditsCharged,
  });
  if (insertError) logApiError("/api/presentations/generate", insertError, { stage: "record_failure" });
}
