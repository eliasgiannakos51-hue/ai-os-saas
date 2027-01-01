import "server-only";
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { footageGate } from "@/lib/footage/make";
import { voicesReady } from "@/lib/footage/voices";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { resolveMarginFor } from "@/lib/billing/margin-policy";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";

/** The account's own rate for subtitles, so that the price on the screen is the sum the server does; null where nothing can listen. */
export type ListenRate = { margin: number; creditPriceEur: number; usdToEurRate: number };
/** What the page of Editing starts with. Null is «not for this person»: a plan below the tool's. */
export async function editStart(user: User): Promise<{ listen: ListenRate | null } | null> {
  const gate = await footageGate(user);
  if (gate instanceof NextResponse) return null;
  const config = resolvePricingConfig();
  return { listen: voicesReady() ? { margin: resolveMarginFor("subtitles", gate.plan?.slug ?? null, config).margin, creditPriceEur: effectiveCreditPriceEurForAccount(gate.plan, gate.packPriceEur, config), usdToEurRate: config.usdToEurRate } : null };
}
