import { NextResponse } from "next/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { runCompletion } from "@/lib/ai/providers/complete";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { hasActiveBetaBypass } from "@/lib/beta";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, insufficientCreditsMessage, resolveEffectivePlan } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { releaseReservation, reserveCredits, settleReservation } from "@/lib/billing/reservations";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { workSignal } from "@/lib/work/stop";
import { ASPECTS, MAX_PHOTOS, MAX_VIDEO_SAID, STORYBOARD_TOOL, VIDEO_MAX_TOKENS, VIDEO_MODEL, readStoryboard, storyboardMessage, storyboardSystemPrompt, type VideoAspect } from "@/lib/video/storyboard";

export const dynamic = "force-dynamic";
export const maxDuration = 180; // @function-limit 180

/**
 * A VIDEO FROM WORDS (AND THE PERSON'S PHOTOS), OR A CHANGE TO ONE
 * (2026-12-19, the owner's list of 510, «δρόμος χωρίς κλειδί»), behind
 * "video-tool".
 *
 * The same pipeline as api/audio/compose. The answer is a STORYBOARD
 * (lib/video/storyboard.ts readStoryboard); the page draws and records
 * it itself (lib/video/render.ts). The photos never come here: only how
 * many there are, so the storyboard can place them.
 */
export async function POST(request: Request) {
  if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_body" }, { status: 400 });
  }
  const said = typeof body.said === "string" ? body.said.trim() : "";
  if (!said) return NextResponse.json({ ok: false, code: "empty" }, { status: 400 });
  if (said.length > MAX_VIDEO_SAID) return NextResponse.json({ ok: false, code: "too_long", limit: MAX_VIDEO_SAID }, { status: 400 });
  const photos = Math.max(0, Math.min(MAX_PHOTOS, Math.floor(Number(body.photos) || 0)));
  const aspect: VideoAspect = typeof body.aspect === "string" && body.aspect in ASPECTS ? (body.aspect as VideoAspect) : "16:9";
  const previous = body.storyboard === undefined || body.storyboard === null ? null : readStoryboard(body.storyboard, photos);
  const uiLocale = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("video-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  const work = await workSignal(request, user);

  try {
    const breaker = await checkAiCallAllowed(user.id, "video_compose", fingerprintRequest(said, `${aspect}:${photos}:${previous ? previous.title : ""}`));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    }

    const system = storyboardSystemPrompt(resolveLanguage(said, uiLocale), aspect, photos);
    const message = storyboardMessage(said, previous);
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "videoCompose",
      { model: VIDEO_MODEL, inputChars: system.length + message.length, planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
    );

    let reservationId = "";
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!enough.ok) {
        return NextResponse.json({ ok: false, code: "insufficient_credits", detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) }, { status: 402 });
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "video_compose", { revise: Boolean(previous), aspect, photos });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    const outcome = await runCompletion(
      {
        purpose: "create",
        model: VIDEO_MODEL,
        maxTokens: VIDEO_MAX_TOKENS,
        system: [{ type: "text", text: system }],
        messages: [{ role: "user", content: message }],
        tools: [STORYBOARD_TOOL],
        toolChoice: { type: "tool", name: STORYBOARD_TOOL.name },
        requires: ["tool_calling"],
      },
      { userId: user.id, signal: work },
    );
    if (!outcome.ok) {
      await releaseReservation(user.id, reservationId);
      if (outcome.kind === "aborted") return NextResponse.json({ ok: false, code: "stopped" }, { status: 499 });
      logApiError("/api/video/compose", new Error(`${outcome.kind}: ${outcome.detail}`));
      return NextResponse.json({ ok: false, code: "ai_unavailable" }, { status: 503 });
    }
    costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
    const storyboard = readStoryboard(outcome.toolCalls.find((c) => c.name === STORYBOARD_TOOL.name)?.input, photos);
    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "video_compose",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { scenes: storyboard?.scenes.length ?? 0, music: Boolean(storyboard?.music), revise: Boolean(previous), aspect },
    });
    if (!storyboard) return NextResponse.json({ ok: false, code: "unusable", creditsCharged: settlement.creditsCharged }, { status: 502 });
    return NextResponse.json({ ok: true, storyboard, creditsCharged: settlement.creditsCharged });
  } catch (err) {
    logApiError("/api/video/compose", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
