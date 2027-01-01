import "server-only";
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { logApiError } from "@/lib/log-error";
import { fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { creditsForRealCostOnAccount, usdToEur } from "@/lib/billing/credit-formula";
import { resolveMarginFor } from "@/lib/billing/margin-policy";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { hasEnoughCredits } from "@/lib/billing/credits";
import { releaseReservation, reserveCredits, settleReservation } from "@/lib/billing/reservations";
import { refuse, spendingAllowed, type ImageGate } from "@/lib/images/image-access";
import { IMAGE_FEATURE, imageCreditsOnAccount } from "@/lib/images/image-pricing";

/**
 * PICTURES, PAID FOR: for the routes of the approved Image screen. The hold is what the
 * button said (lib/images/picture-models.ts gives both their number); what is taken is
 * what was made; and nothing is taken when nothing came out of it, whether it failed,
 * was declined or was stopped.
 */
export type PaidOutcome<T> = { ok: true; value: T } | { ok: false; kind: "aborted" | "provider" | "refused" | "save"; detail: string };

/** What something made by a provider comes to on this account: the formula of every charge, under its own name. */
export function mediaCredits(feature: string, usd: number, gate: Pick<ImageGate, "plan" | "packPriceEur">): number {
  const config = resolvePricingConfig();
  return creditsForRealCostOnAccount(usdToEur(usd, config), gate.plan, gate.packPriceEur, config, resolveMarginFor(feature, gate.plan?.slug ?? null, config).margin);
}

export async function paidPicture<T>(p: {
  user: User;
  gate: ImageGate;
  /** The name the breaker counts it under. */
  endpoint: string;
  fingerprint: string;
  /** The list price of what is asked for. */
  usd: number;
  /** What it is filed and priced under, when it is no picture (lib/footage/speak.ts: speech is paid in this same way). */
  feature?: string;
  route: string;
  metadata: Record<string, unknown>;
  run: (costs: CostAccumulator) => Promise<PaidOutcome<T>>;
}): Promise<{ ok: true; value: T; creditsCharged: number } | { ok: false; response: NextResponse }> {
  const { user, gate } = p;
  const no = (code: string, status: number) => ({ ok: false as const, response: refuse(code, status) });
  const spend = await spendingAllowed(user, gate, p.endpoint, fingerprintRequest(p.fingerprint, p.endpoint));
  if (spend instanceof NextResponse) return { ok: false, response: spend };
  const { bypass } = spend;
  const feature = p.feature ?? IMAGE_FEATURE;
  const price = feature === IMAGE_FEATURE ? imageCreditsOnAccount(p.usd, gate.plan, gate.packPriceEur) : mediaCredits(feature, p.usd, gate);
  let reservationId = "";
  if (!bypass && gate.plan) {
    if (!(await hasEnoughCredits(user.id, price, gate.plan)).ok) return no("insufficient_credits", 402);
    const reservation = await reserveCredits(user.id, price, feature, p.metadata);
    if (!reservation.ok) return no("insufficient_credits", 402);
    reservationId = reservation.reservationId;
  }
  void recordAiCallForDailySpend(price);
  const costs = new CostAccumulator();
  const outcome = await p.run(costs).catch((err): PaidOutcome<T> => ({ ok: false, kind: "save", detail: err instanceof Error ? err.message : String(err) }));
  if (!outcome.ok) {
    await releaseReservation(user.id, reservationId);
    if (outcome.kind === "aborted") return no("stopped", 499);
    if (outcome.kind === "refused") return no("refused", 422);
    logApiError(p.route, new Error(outcome.detail), { kind: outcome.kind });
    return outcome.kind === "provider" ? no("ai_unavailable", 503) : no("save_failed", 500);
  }
  const settlement = await settleReservation({ userId: user.id, reservationId, feature, costs, plan: gate.plan, bypassCharge: bypass, metadata: p.metadata });
  return { ok: true, value: outcome.value, creditsCharged: settlement.creditsCharged };
}
