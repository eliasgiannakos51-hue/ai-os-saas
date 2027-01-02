import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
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
import { checkDescription, normalisePlatforms, postsEstimateInputChars, type PostPlatform } from "@/lib/posts/platforms";
import { POSTS_MODEL } from "@/lib/posts/prompt";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { generatePosts } from "@/lib/posts/generate";
import { businessBlock } from "@/lib/business/store";
import { memoryPromptFor } from "@/lib/memory/store";
import { memoryActiveFor } from "@/lib/memory/memory-policy";
import { isFeatureOn } from "@/lib/flags/flags";
import { isUnsplashConfigured, searchUnsplashPhoto, triggerUnsplashDownload } from "@/lib/unsplash";
import { isPostImageSource, type PostImage, type PostImageSource } from "@/lib/posts/post-images";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
// One forced-tool call returning at most five short posts; measured well
// under a minute, and the same ceiling as the other single-call routes.
export const maxDuration = 60;

/**
 * BRIEF IN, ONE POST PER PLATFORM OUT — AND NOTHING PUBLISHED.
 *
 * The same pipeline every paid route runs, in the same order the
 * route-refusals gate holds: body before user, breaker before plan, hold
 * before model, nothing spent before the last refusal. There is no
 * social API in this file or anywhere this file reaches: the result is
 * text the person copies, and the page says so.
 *
 * THE ROW IS WRITTEN THROUGH THE SERVICE ROLE, with user_id stamped from
 * the session, because generated_posts revokes insert from authenticated
 * (20260930000000_generated_posts.sql) for the same reason code_sessions
 * does. Reads go through the person's own client, so RLS decides them.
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
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const verdict = checkDescription(description);
  if (!verdict.ok) return NextResponse.json({ error: verdict.reason, limit: verdict.limit }, { status: 400 });
  const platforms: PostPlatform[] = normalisePlatforms(body.platforms);
  // THE PICTURE (package 15): none, the person's own photo by its path, or
  // one Unsplash finds for the posts.
  const picture = (body.image ?? null) as { source?: unknown; path?: unknown } | null;
  const pictureSource: PostImageSource = picture && isPostImageSource(picture.source) ? picture.source : "none";
  const ownPath = pictureSource === "own" && typeof picture?.path === "string" ? picture.path : null;
  if (pictureSource === "own" && (!ownPath || ownPath.includes(".."))) return NextResponse.json({ error: "bad_image_path" }, { status: 400 });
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
  // puts it behind `capabilities.posts`, and this is the line that
  // makes the pricing page's column true rather than decorative.
  // The owner is exempt; a beta credit bypass is NOT — a bypass waives
  // the charge, not what the plan includes.
  if (!accountHasCapability(await resolveEffectivePlanSlug(user), "posts", isAdminEmail(user.email))) {
    return NextResponse.json(
      { ok: false, code: "not_included", error: "Post generation is not included on this plan." },
      { status: 403 }
    );
  }

  // The switch, and a photo only from the person's own folder — both
  // before anything is spent.
  if (pictureSource !== "none" && !(await isFeatureOn("posts-images", user))) {
    return NextResponse.json({ error: "not_enabled" }, { status: 403 });
  }
  if (ownPath && !ownPath.startsWith(`${user.id}/`)) return NextResponse.json({ error: "bad_image_path" }, { status: 400 });

  try {
    const breaker = await checkAiCallAllowed(
      user.id,
      "posts_generate",
      fingerprintRequest(description, platforms.join(","))
    );
    if (!breaker.allowed) return NextResponse.json({ error: "rate_limited", code: breaker.code, retryAt: breaker.retryAt, detail: breaker.reason }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ error: "bypass_ceiling", detail: ceiling.reason }, { status: 429 });
    }

    // WHAT THIS ACCOUNT SELLS, BEFORE THE PRICE IS QUOTED.
    //
    // Copy.ai gets the sentence in the box and nothing else. So did this,
    // until now — which meant the one thing a post generator inside a
    // business OS can do that a standalone one cannot was not being done.
    // The brief steers WHICH modules are read (lib/ai/workspace-context.ts
    // sorts by relevance when it is given one), so "post about our summer
    // hours" reaches Products and Customers rather than the first eight
    // in registry order.
    //
    // THE USER'S OWN CLIENT, so RLS decides what is readable; the caps in
    // that file bound what a large account can turn this into; and a read
    // that fails contributes nothing rather than failing the request.
    //
    // LOADED BEFORE THE ESTIMATE ON PURPOSE. Its characters are part of
    // what the model is sent, so they are part of what is reserved. Sizing
    // the reservation on the brief alone would under-reserve every request
    // by the size of the account — the shape that makes a settlement
    // exceed its hold.
    const workspace = await loadWorkspaceContext(supabase, { include: true, brief: description });
    const businessContext = renderWorkspaceContext(workspace);

    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "postsGenerate",
      {
        model: POSTS_MODEL,
        inputChars: postsEstimateInputChars(description.length + businessContext.length, platforms),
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
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "posts_generate", {
        platforms,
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
      surface: "posts",
      user,
      planLimit: memoryWindowFor(plan?.capabilities.chatMemoryLimit ?? 0, isAdmin),
    })
      ? await memoryPromptFor(supabase, user.id, memoryWindowFor(plan?.capabilities.chatMemoryLimit ?? 0, isAdmin), { user, surface: "posts" })
      : "") + (await businessBlock(supabase, user.id));
    const outcome = await generatePosts({
      description,
      platforms,
      locale,
      costs,
      memoryBlock,
      businessContext,
      wantsPhoto: pictureSource === "unsplash" && isUnsplashConfigured(),
      userId: user.id,
      // THE STOP BUTTON: the request's own abort signal.
      signal: work,
    });

    const admin = createAdminClient();

    if (!outcome.ok && outcome.kind === "aborted") {
      // Nothing produced, nothing charged, no history row: the person
      // did this, and "failed" would be the wrong word for it.
      await releaseReservation(user.id, reservationId);
      return NextResponse.json({ error: "stopped" }, { status: 499 });
    }

    if (!outcome.ok && outcome.kind === "provider") {
      await releaseReservation(user.id, reservationId);
      logApiError("/api/posts/generate", new Error(outcome.detail), { kind: outcome.kind });
      const { error: failError } = await admin.from("generated_posts").insert({
        user_id: user.id,
        description,
        platforms,
        locale,
        status: "failed",
        error: "ai_unavailable",
      });
      if (failError) logApiError("/api/posts/generate", failError, { stage: "record_failure" });
      return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
    }

    if (!outcome.ok) {
      // The model answered and the answer was not a set of posts. The
      // tokens were spent, so the call SETTLES rather than pretending it
      // never happened.
      logApiError("/api/posts/generate", new Error(outcome.detail), { kind: outcome.kind });
      const settlement = await settleReservation({
        userId: user.id,
        reservationId,
        feature: "posts_generate",
        costs,
        plan,
        bypassCharge: bypass,
        metadata: { platforms, outcome: outcome.kind },
      });
      const { error: failError } = await admin.from("generated_posts").insert({
        user_id: user.id,
        description,
        platforms,
        locale,
        status: "failed",
        error: "unusable",
        credits_charged: settlement.creditsCharged,
      });
      if (failError) logApiError("/api/posts/generate", failError, { stage: "record_failure" });
      return NextResponse.json({ error: "unusable", creditsCharged: settlement.creditsCharged }, { status: 502 });
    }

    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "posts_generate",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { platforms, returned: outcome.set.posts.length, locale },
    });

    // THE ONE PICTURE: the person's photo as given, or the Unsplash photo
    // the posts' own words found, its use registered as Unsplash asks.
    let image: PostImage | null = ownPath ? { kind: "own", path: ownPath } : null;
    if (pictureSource === "unsplash" && outcome.imageQuery) {
      const photo = await searchUnsplashPhoto(outcome.imageQuery);
      if (photo) {
        image = { kind: "unsplash", ...photo };
        void triggerUnsplashDownload(photo);
      }
    }
    const set = image ? { ...outcome.set, image } : outcome.set;

    const { data: row, error: saveError } = await admin
      .from("generated_posts")
      .insert({
        user_id: user.id,
        description,
        platforms,
        posts: set,
        locale,
        status: "done",
        credits_charged: settlement.creditsCharged,
      })
      .select("id")
      .single();
    if (saveError) logApiError("/api/posts/generate", saveError, { stage: "save" });

    return NextResponse.json({
      ok: true,
      id: row?.id ?? null,
      set,
      creditsCharged: settlement.creditsCharged,
    });
  } catch (err) {
    logApiError("/api/posts/generate", err);
    return NextResponse.json({ error: "generate_failed" }, { status: 500 });
  }
}
