import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { MOST_SOLD, type Sold } from "@/lib/payments/shop";

/**
 * What somebody sells online now, or nothing: with both switches open to them, an account at Stripe that may take money, and products that are on
 * sale. What goes wrong here is no reason for a site or a card not to be made, so it is written down and the answer is «nothing».
 */
export async function soldBy(user: User): Promise<Sold[]> {
  try {
    if (!(await isFeatureOn("online-shop", user)) || !(await isFeatureOn("ionexa-payments", user))) return [];
    const admin = createAdminClient(), { data: account } = await admin.from("payments_accounts").select("charges_enabled").eq("user_id", user.id).maybeSingle();
    if (!account?.charges_enabled) return [];
    const { data, error } = await admin.from("payments_products").select("id, name, description, price_cents, currency, is_recurring, recurring_interval").eq("user_id", user.id).eq("is_active", true).order("created_at", { ascending: true }).limit(MOST_SOLD);
    if (error) throw error;
    return (data ?? []) as Sold[];
  } catch (err) {
    logApiError("payments:shop", err, { userId: user.id });
    return [];
  }
}
