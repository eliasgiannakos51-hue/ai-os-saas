import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";

/**
 * A SALE WRITES ITSELF IN FINANCES (docs/QUEUE.md FS47.3; the switch "finance-month"): a payment that went
 * through on Ionexa Payments becomes income, what was kept of it an expense, and a refund an expense too, so
 * that the month says what really came in.
 *
 * ONE OF EACH, whatever Stripe delivers twice: `source_ref` is the checkout's own number and the
 * table takes it once (20270116000000_finance_month.sql). Finances are in euro; a payment in another
 * currency is not turned into one here, and is seen in Payments.
 *
 * It never fails the payment it is told about: what goes wrong here is written in the log.
 */
type Sale = { userId: string; session: string; productId: string | null; amountCents: number; feeCents: number; currency: string };
const MISSING = new Set(["42703", "PGRST204", "42P01", "PGRST205"]);

async function write(rows: Record<string, unknown>[], where: string): Promise<void> {
  const admin = createAdminClient();
  for (const row of rows) {
    const { error } = await admin.from("finance_entries").insert(row);
    // There already, or the migration has not been run: neither is a fault.
    if (error && error.code !== "23505" && !MISSING.has(String(error.code))) logApiError(where, error, { userId: String(row.user_id) });
  }
}
async function open(userId: string): Promise<boolean> {
  const { data } = await createAdminClient().auth.admin.getUserById(userId);
  return Boolean(data?.user) && (await isFeatureOn("finance-month", data!.user as User));
}

export async function saleToFinances(s: Sale): Promise<void> {
  try {
    if (s.currency.toLowerCase() !== "eur" || s.amountCents <= 0 || !(await open(s.userId))) return;
    const t = emailTranslator(await emailLocaleFor(s.userId)), at = new Date().toISOString();
    const { data: product } = s.productId ? await createAdminClient().from("payments_products").select("name").eq("id", s.productId).eq("user_id", s.userId).maybeSingle() : { data: null };
    const what = String(product?.name ?? "").trim().slice(0, 120), base = { user_id: s.userId, occurred_at: at };
    await write([
      { ...base, type: "income", amount: s.amountCents / 100, category: "sales", source_ref: `payment:${s.session}`, description: what ? t("financeMonth.auto.sale", { what }) : t("financeMonth.auto.saleOnly") },
      ...(s.feeCents > 0 ? [{ ...base, type: "expense", amount: s.feeCents / 100, category: "services", source_ref: `payment:${s.session}:fee`, description: t("financeMonth.auto.fee") }] : []),
    ], "finance:sale");
  } catch (err) {
    logApiError("finance:sale", err, { userId: s.userId });
  }
}

export async function refundToFinances(s: Pick<Sale, "userId" | "session" | "amountCents" | "currency">): Promise<void> {
  try {
    if (s.currency.toLowerCase() !== "eur" || s.amountCents <= 0 || !(await open(s.userId))) return;
    const t = emailTranslator(await emailLocaleFor(s.userId));
    await write([{ user_id: s.userId, occurred_at: new Date().toISOString(), type: "expense", amount: s.amountCents / 100, category: "other", source_ref: `payment:${s.session}:refund`, description: t("financeMonth.auto.refund") }], "finance:refund");
  } catch (err) {
    logApiError("finance:refund", err, { userId: s.userId });
  }
}
