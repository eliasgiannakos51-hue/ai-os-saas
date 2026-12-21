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
import type { AiImageBlock } from "@/lib/ai/providers/types";
import { MAX_WATCH_SAID, WATCH_MAX_TOKENS, WATCH_MODEL, WATCH_TOOL, formatAt, readFrames, readWatch, watchSystemPrompt } from "@/lib/editing/watch";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * WHAT A VIDEO SHOWS (2026-12-21, the owner's list of 510, number 366),
 * behind "editing-tool". The page sends up to twelve frames of the
 * person's own video, each with its second (lib/editing/frames.ts); this
 * sends them to a model that can see, through the key the app already
 * runs on — no video provider. The same pipeline as the other makers:
 * the body before the user, the switch before the breaker, the hold
 * before the model, a charge of what the call really cost.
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
  if (said.length > MAX_WATCH_SAID) return NextResponse.json({ ok: false, code: "too_long", limit: MAX_WATCH_SAID }, { status: 400 });
  const duration = typeof body.duration === "number" && Number.isFinite(body.duration) && body.duration > 0 && body.duration < 6 * 3600 ? body.duration : 0;
  const frames = duration ? readFrames(body.frames, duration) : null;
  if (!frames) return NextResponse.json({ ok: false, code: "invalid_frames" }, { status: 400 });
  const uiLocale = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("editing-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  const work = await workSignal(request, user);

  try {
    const breaker = await checkAiCallAllowed(user.id, "video_watch", fingerprintRequest(said, frames.map((f) => f.data.slice(-64)).join("")));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    }

    const system = watchSystemPrompt(resolveLanguage(said || "", uiLocale));
    // Each frame is labelled with its second, so a moment the model names can be checked against the video.
    const content = [
      ...frames.flatMap((f): ({ type: "text"; text: string } | AiImageBlock)[] => [
        { type: "text", text: `Frame at ${f.at.toFixed(1)} s (${formatAt(f.at)}):` },
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: f.data } },
      ]),
      { type: "text" as const, text: `The video is ${duration.toFixed(1)} seconds long.\nWhat the person asks:\n${said || "(nothing: describe it)"}` },
    ];
    // Each frame is some 450 tokens to the model; counted as characters for the estimate.
    const message = "x".repeat(frames.length * 1800 + said.length);
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "videoWatch",
      { model: WATCH_MODEL, inputChars: system.length + message.length, planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
    );

    let reservationId = "";
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!enough.ok) {
        return NextResponse.json({ ok: false, code: "insufficient_credits", detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) }, { status: 402 });
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "video_watch", { frames: frames.length });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    const outcome = await runCompletion(
      {
        purpose: "create",
        model: WATCH_MODEL,
        maxTokens: WATCH_MAX_TOKENS,
        system: [{ type: "text", text: system }],
        messages: [{ role: "user", content }],
        tools: [WATCH_TOOL],
        toolChoice: { type: "tool", name: WATCH_TOOL.name },
        requires: ["tool_calling", "vision"],
      },
      { userId: user.id, signal: work },
    );
    if (!outcome.ok) {
      await releaseReservation(user.id, reservationId);
      if (outcome.kind === "aborted") return NextResponse.json({ ok: false, code: "stopped" }, { status: 499 });
      logApiError("/api/editing/watch", new Error(`${outcome.kind}: ${outcome.detail}`));
      return NextResponse.json({ ok: false, code: "ai_unavailable" }, { status: 503 });
    }
    costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
    const watch = readWatch(outcome.toolCalls.find((c) => c.name === WATCH_TOOL.name)?.input, duration);
    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "video_watch",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { frames: frames.length, usable: Boolean(watch) },
    });
    if (!watch) return NextResponse.json({ ok: false, code: "unusable", creditsCharged: settlement.creditsCharged }, { status: 502 });
    return NextResponse.json({ ok: true, watch, creditsCharged: settlement.creditsCharged });
  } catch (err) {
    logApiError("/api/editing/watch", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
