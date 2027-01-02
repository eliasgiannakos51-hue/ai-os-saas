import "server-only";
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { logApiError } from "@/lib/log-error";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { hasActiveBetaBypass } from "@/lib/beta";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, insufficientCreditsMessage, resolveEffectivePlan } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction, type ActionProfileKey } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { releaseReservation, reserveCredits, settleReservation } from "@/lib/billing/reservations";

/**
 * ONE PAID CHANGE TO A PIECE OF WORK, in the order every paid route here
 * keeps: the breaker, the bypass ceiling, the estimate on what is sent, the
 * hold, the model, and the charge as spent — released on a stop or a provider
 * failure, settled when the model answered at all, usable or not.
 *
 * lib/apps/charge.ts and lib/games/charge.ts are this for their own tools;
 * this one is for a change to part of what is already there (one post, one
 * section of a report), so each of those routes says only what it asks.
 */
export type StepOutcome<T> = { ok: true; value: T } | { ok: false; kind: "aborted" | "provider" | "unusable"; detail: string };
export type ChargedStep<T> = { ok: true; value: T; creditsCharged: number } | { ok: false; response: NextResponse };

export async function chargedStep<T>(p: {
  user: User;
  /** The price the screen showed: the same profile and the same count of characters. */
  action: ActionProfileKey;
  /** What the charge is filed under. */
  feature: string;
  model: string;
  inputChars: number;
  fingerprint: string;
  route: string;
  metadata: Record<string, unknown>;
  /** Instead of a person's twenty calls an hour: what a program may (lib/api/limits.ts). Everything after it is the same. */
  limit?: () => Promise<{ allowed: boolean }>;
  run: (costs: CostAccumulator) => Promise<StepOutcome<T>>;
}): Promise<ChargedStep<T>> {
  const refuse = (code: string, status: number, more: Record<string, unknown> = {}): ChargedStep<T> => ({ ok: false, response: NextResponse.json({ ok: false, code, ...more }, { status }) });
  const { user, feature } = p;
  const breaker = p.limit ? await p.limit() : await checkAiCallAllowed(user.id, feature, fingerprintRequest(p.fingerprint, p.action));
  if (!breaker.allowed) return refuse("rate_limited", 429);
  const isAdmin = isAdminEmail(user.email);
  const isBeta = await hasActiveBetaBypass(user);
  const bypass = isAdmin || isBeta;
  if (bypass && !(await checkBypassCeiling(user.id, isAdmin, isBeta)).allowed) return refuse("rate_limited", 429);

  const plan = await resolveEffectivePlan(user);
  const pricing = resolvePricingConfig();
  const estimate = estimateForAction(
    p.action,
    { model: p.model, inputChars: p.inputChars, planSlug: plan?.slug ?? null },
    pricing,
    plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricing) : undefined
  );
  let reservationId = "";
  if (!bypass && plan) {
    const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
    if (!enough.ok) return refuse("insufficient_credits", 402, { detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) });
    const reservation = await reserveCredits(user.id, estimate.reserveCredits, feature, p.metadata);
    if (!reservation.ok) return refuse("insufficient_credits", 402);
    reservationId = reservation.reservationId;
  }

  const costs = new CostAccumulator();
  void recordAiCallForDailySpend(estimate.estimatedCredits);
  // A throw would leave the hold standing with nothing made: it is a failure like the provider's.
  const outcome = await p.run(costs).catch((err): StepOutcome<T> => ({ ok: false, kind: "provider", detail: err instanceof Error ? err.message : String(err) }));
  if (!outcome.ok && outcome.kind !== "unusable") {
    await releaseReservation(user.id, reservationId);
    if (outcome.kind === "aborted") return refuse("stopped", 499);
    logApiError(p.route, new Error(outcome.detail), { action: p.action });
    return refuse("ai_unavailable", 503);
  }
  const settlement = await settleReservation({ userId: user.id, reservationId, feature, costs, plan, bypassCharge: bypass, metadata: { ...p.metadata, outcome: outcome.ok ? "changed" : "unusable" } });
  if (!outcome.ok) {
    logApiError(p.route, new Error(outcome.detail), { action: p.action });
    return refuse("unusable", 502, { creditsCharged: settlement.creditsCharged });
  }
  return { ok: true, value: outcome.value, creditsCharged: settlement.creditsCharged };
}
