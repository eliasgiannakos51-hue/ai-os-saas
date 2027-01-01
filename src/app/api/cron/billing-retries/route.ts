import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { checkCronAuth } from "@/lib/cron-auth";
import { createStripeClient } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { retryDue, warnOfCard } from "@/lib/billing/problems";
import { endsInAWeek, lastFour, tenInAthens } from "@/lib/billing/retries";
import { compareWithStripe } from "@/lib/billing/reconcile";
import { sendOwnerAlert } from "@/lib/email/owner-alert";
import { escapeHtml } from "@/lib/html-escape";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 300; // @function-limit 300

/**
 * TEN IN THE MORNING IN GREECE (the owner's «31», parts 4, 10 and 11): the payments whose day it is
 * are tried again, the cards that stop in a week are said, and Stripe is compared with our accounts.
 *
 * It is woken at seven and at eight, by the clock that does not change (vercel.json), and only the
 * one that finds ten o'clock here goes on; what was due is due until it is done. A real card is
 * charged only where the owner has said so (lib/billing/retries.ts mayCharge).
 *
 * Auth: CRON_SECRET, fail-closed, same as every other cron route.
 */
export async function GET(request: Request) {
  const auth = checkCronAuth(request);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  const now = new Date(), ten = tenInAthens(now, 0).getTime();
  // «now=1», from whoever holds the secret, is for a morning that was missed. It tries nothing early: only what is due.
  if (Math.abs(now.getTime() - ten) > 50 * 60_000 && new URL(request.url).searchParams.get("now") !== "1") return NextResponse.json({ ok: true, note: "not ten in Athens" });
  if (!process.env.STRIPE_SECRET_KEY) return NextResponse.json({ ok: true, note: "no Stripe key" });
  const stripe = createStripeClient();
  try {
    const tried = await retryDue(stripe, now);
    const cards = await cardsThatStop(stripe, now).catch((err) => { logApiError("/api/cron/billing-retries", err, { stage: "cards" }); return 0; });
    const compared = await compareWithStripe(stripe).catch((err) => { logApiError("/api/cron/billing-retries", err, { stage: "compare" }); return null; });
    if (compared && compared.differences.length > 0) {
      await sendOwnerAlert("billing-compare", {
        subject: `Ionexa: ${compared.differences.length} διαφορές ανάμεσα στο Stripe και στους λογαριασμούς`,
        html: `<p>Συμφωνούν ${compared.same}. Διαφέρουν:</p><ul>${compared.differences.slice(0, 50).map((d) => `<li>${d.kind === "paysNoPlan" ? "Πληρώνει και δεν έχει πλάνο" : "Έχει πλάνο και δεν πληρώνει"}: ${escapeHtml(d.account)} (${escapeHtml(d.subscription ?? "—")}, ${escapeHtml(d.detail)})</li>`).join("")}</ul><p>Δεν άλλαξε τίποτα. Δες τις Πληρωμές στη Διαχείριση.</p>`,
      });
    }
    return NextResponse.json({ ok: true, ...tried, cards, differences: compared?.differences.length ?? null });
  } catch (err) {
    logApiError("/api/cron/billing-retries", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

/** Once, a week before the month ends: the cards of running subscriptions that stop with it. */
async function cardsThatStop(stripe: Stripe, now: Date): Promise<number> {
  if (!endsInAWeek(now.getUTCMonth() + 1, now.getUTCFullYear(), now)) return 0;
  const admin = createAdminClient();
  let said = 0;
  for await (const s of stripe.subscriptions.list({ status: "active", limit: 100, expand: ["data.default_payment_method", "data.customer.invoice_settings.default_payment_method"] })) {
    const userId = s.metadata?.supabase_user_id, customer = typeof s.customer === "object" && !s.customer.deleted ? s.customer : null;
    const method = (typeof s.default_payment_method === "object" && s.default_payment_method) || (typeof customer?.invoice_settings?.default_payment_method === "object" ? customer.invoice_settings.default_payment_method : null), card = method ? method.card : null, last4 = lastFour(card?.last4);
    if (!userId || !card || !last4 || s.cancel_at_period_end || !endsInAWeek(card.exp_month, card.exp_year, now)) continue;
    if (await warnOfCard(admin, userId, last4)) said++;
  }
  return said;
}
