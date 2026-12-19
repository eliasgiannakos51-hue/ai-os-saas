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
import { MAX_3D_SAID, MODEL_3D, MODEL_3D_MAX_TOKENS, MODEL_TOOL, modelMessage, modelSystemPrompt, readModel } from "@/lib/three-d/parts";

export const dynamic = "force-dynamic";
export const maxDuration = 180; // @function-limit 180

/**
 * A 3D MODEL FROM WORDS, OR A CHANGE TO ONE (2026-12-19, the owner's list
 * of 510, «δρόμος χωρίς κλειδί»), behind "3d-tool".
 *
 * The same pipeline as api/audio/compose. The answer is PARTS
 * (lib/three-d/parts.ts readModel); the page builds, shows and exports
 * the model itself (components/three-d/model-viewer.tsx).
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
  if (said.length > MAX_3D_SAID) return NextResponse.json({ ok: false, code: "too_long", limit: MAX_3D_SAID }, { status: 400 });
  const previous = body.model === undefined || body.model === null ? null : readModel(body.model);
  const uiLocale = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("3d-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  const work = await workSignal(request, user);

  try {
    const breaker = await checkAiCallAllowed(user.id, "model_3d", fingerprintRequest(said, previous ? previous.title : ""));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    }

    const system = modelSystemPrompt(resolveLanguage(said, uiLocale));
    const message = modelMessage(said, previous);
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "model3d",
      { model: MODEL_3D, inputChars: system.length + message.length, planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
    );

    let reservationId = "";
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!enough.ok) {
        return NextResponse.json({ ok: false, code: "insufficient_credits", detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) }, { status: 402 });
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "model_3d", { revise: Boolean(previous) });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    const outcome = await runCompletion(
      {
        purpose: "create",
        model: MODEL_3D,
        maxTokens: MODEL_3D_MAX_TOKENS,
        system: [{ type: "text", text: system }],
        messages: [{ role: "user", content: message }],
        tools: [MODEL_TOOL],
        toolChoice: { type: "tool", name: MODEL_TOOL.name },
        requires: ["tool_calling"],
      },
      { userId: user.id, signal: work },
    );
    if (!outcome.ok) {
      await releaseReservation(user.id, reservationId);
      if (outcome.kind === "aborted") return NextResponse.json({ ok: false, code: "stopped" }, { status: 499 });
      logApiError("/api/3d/compose", new Error(`${outcome.kind}: ${outcome.detail}`));
      return NextResponse.json({ ok: false, code: "ai_unavailable" }, { status: 503 });
    }
    costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
    const model = readModel(outcome.toolCalls.find((c) => c.name === MODEL_TOOL.name)?.input);
    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "model_3d",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { parts: model?.parts.length ?? 0, revise: Boolean(previous) },
    });
    if (!model) return NextResponse.json({ ok: false, code: "unusable", creditsCharged: settlement.creditsCharged }, { status: 502 });
    return NextResponse.json({ ok: true, model, creditsCharged: settlement.creditsCharged });
  } catch (err) {
    logApiError("/api/3d/compose", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
