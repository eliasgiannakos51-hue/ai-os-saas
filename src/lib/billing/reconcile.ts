import "server-only";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { hasActiveBetaBypass } from "@/lib/beta";
import { differences, type PaidSubscription, type PlannedAccount } from "@/lib/billing/compare";

/** Every subscription at Stripe and every account here, read and compared (lib/billing/compare.ts). Nothing is written. */
const MOST = 20_000;
export async function compareWithStripe(stripe: Stripe) {
  const subscriptions: PaidSubscription[] = [], accounts: PlannedAccount[] = [], admin = createAdminClient();
  for await (const s of stripe.subscriptions.list({ status: "all", limit: 100 })) {
    // A subscription to something one of our users sells is theirs and not ours.
    if (s.metadata?.platform === "ionexa_payments") continue;
    subscriptions.push({ id: s.id, status: s.status, customer: typeof s.customer === "string" ? s.customer : s.customer.id, userId: s.metadata?.supabase_user_id ?? null });
    if (subscriptions.length >= MOST) break;
  }
  for (let page = 1; accounts.length < MOST; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const u of data.users) {
      const meta = u.user_metadata ?? {}, tier = typeof meta.subscription_tier === "string" ? meta.subscription_tier : "free", subscriptionId = typeof meta.stripe_subscription_id === "string" && meta.stripe_subscription_id ? meta.stripe_subscription_id : null;
      accounts.push({ id: u.id, email: u.email ?? u.id, tier, subscriptionId, given: isAdminEmail(u.email) || (tier !== "free" && !subscriptionId && (await hasActiveBetaBypass(u))) });
    }
    if (data.users.length < 1000) break;
  }
  return differences(subscriptions, accounts);
}
