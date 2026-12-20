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
import { CONTRACT_MAX_TOKENS, CONTRACT_MODEL, CONTRACT_MODES, MAX_CONTRACT_CHARS, MAX_CONTRACT_SAID, REVIEW_TOOL, checkQuotes, readReview, reviewMessage, reviewSystemPrompt, type ContractMode } from "@/lib/contracts/review";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

/**
 * A CONTRACT READ, TWO VERSIONS COMPARED, OR A CHECKLIST (2026-12-20, the
 * owner's list of 510: 301-310), behind "contracts-tool".
 *
 * The same pipeline as the other forced-tool makers (api/sheets/build):
 * the body before the user, the switch before the breaker, the hold
 * before the model, a charge of what the call really cost. The texts come
 * from api/contracts/read, through the page; nothing is stored. Every
 * quote in the answer is checked against the text before it leaves
 * (lib/contracts/review.ts checkQuotes).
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
  if (said.length > MAX_CONTRACT_SAID) return NextResponse.json({ ok: false, code: "too_long", limit: MAX_CONTRACT_SAID }, { status: 400 });
  const texts = (Array.isArray(body.texts) ? body.texts : []).filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.slice(0, MAX_CONTRACT_CHARS));
  const mode: ContractMode = (CONTRACT_MODES as readonly string[]).includes(body.mode as string) ? (body.mode as ContractMode) : "review";
  if (texts.length === 0 || texts.length > 2) return NextResponse.json({ ok: false, code: "empty" }, { status: 400 });
  if (mode === "compare" && texts.length !== 2) return NextResponse.json({ ok: false, code: "needs_two" }, { status: 400 });
  const uiLocale = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("contracts-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  const work = await workSignal(request, user);

  try {
    const breaker = await checkAiCallAllowed(user.id, "contract_review", fingerprintRequest(said, `${mode}:${texts.map((x) => x.slice(0, 200)).join("|")}`));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    }

    const system = reviewSystemPrompt(resolveLanguage(said || texts[0].slice(0, 2000), uiLocale), mode);
    const message = reviewMessage(said, texts);
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "contractReview",
      { model: CONTRACT_MODEL, inputChars: system.length + message.length, planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
    );

    let reservationId = "";
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!enough.ok) {
        return NextResponse.json({ ok: false, code: "insufficient_credits", detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) }, { status: 402 });
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "contract_review", { mode, documents: texts.length });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    const outcome = await runCompletion(
      {
        purpose: "create",
        model: CONTRACT_MODEL,
        maxTokens: CONTRACT_MAX_TOKENS,
        system: [{ type: "text", text: system }],
        messages: [{ role: "user", content: message }],
        tools: [REVIEW_TOOL],
        toolChoice: { type: "tool", name: REVIEW_TOOL.name },
        requires: ["tool_calling"],
      },
      { userId: user.id, signal: work },
    );
    if (!outcome.ok) {
      await releaseReservation(user.id, reservationId);
      if (outcome.kind === "aborted") return NextResponse.json({ ok: false, code: "stopped" }, { status: 499 });
      logApiError("/api/contracts/review", new Error(`${outcome.kind}: ${outcome.detail}`));
      return NextResponse.json({ ok: false, code: "ai_unavailable" }, { status: 503 });
    }
    costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
    const read = readReview(outcome.toolCalls.find((c) => c.name === REVIEW_TOOL.name)?.input, texts.length);
    // Every quote checked against the text it claims to come from (lib/contracts/review.ts).
    const review = read ? checkQuotes(read, texts) : null;
    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "contract_review",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { mode: review?.mode ?? "unusable", asked: mode, documents: texts.length },
    });
    if (!review) return NextResponse.json({ ok: false, code: "unusable", creditsCharged: settlement.creditsCharged }, { status: 502 });
    return NextResponse.json({ ok: true, review, creditsCharged: settlement.creditsCharged });
  } catch (err) {
    logApiError("/api/contracts/review", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
