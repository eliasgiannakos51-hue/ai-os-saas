import "server-only";
import type Stripe from "stripe";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { suspendedIn, suspendedUserIds } from "@/lib/auth/suspended-accounts";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";
import { dispatchNotification } from "@/lib/notify/dispatch";
import { afterATry, declineKind, lastFour, mayCharge, type DeclineKind } from "@/lib/billing/retries";

/**
 * A PAYMENT THAT FAILED, FROM THE FIRST REFUSAL TO THE DAY IT IS PAID (the owner's «31», parts 4 to
 * 9; the switch "billing-retries"). Stripe says what happened (api/webhooks/stripe) and the same
 * news may come twice or out of order: every step here can be taken again and changes nothing the
 * second time. An invoice that is paid is never tried; one that is cancelled is forgotten.
 *
 * Nothing of an account is ever deleted here. What is paused is what it shows to others and what
 * runs by itself; its person signs in, works, and takes their things with them.
 */
export type BillingProblem = {
  id: string; user_id: string; stripe_invoice_id: string; amount_cents: number; currency: string; failures: number; tries: number; seen_attempt: number; needs_person: boolean;
  reason: DeclineKind; last4: string | null; pay_url: string | null; first_failed_at: string; next_try_at: string | null; paused_at: string | null; resolved_at: string | null;
};
const COLUMNS = "id, user_id, stripe_invoice_id, amount_cents, currency, failures, tries, seen_attempt, needs_person, reason, last4, pay_url, first_failed_at, next_try_at, paused_at, resolved_at";
const notThere = (e: { code?: string } | null) => e?.code === "42P01" || e?.code === "PGRST205";
const BILLING_PAGE = "/dashboard/settings#billing";

/** Whose subscription an invoice is of: written on it at the checkout, or on its customer. */
async function ownerOf(stripe: Stripe, invoice: Stripe.Invoice): Promise<string | null> {
  const own = invoice.parent?.subscription_details?.metadata?.supabase_user_id;
  if (own) return own;
  const id = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  if (!id) return null;
  const customer = await stripe.customers.retrieve(id);
  return customer.deleted ? null : (customer.metadata?.supabase_user_id ?? null);
}
/** What the bank said and about which card: the four digits, and never more of it. «asks» is its question to its person (3D Secure). */
async function refusalOf(stripe: Stripe, invoice: Stripe.Invoice): Promise<{ reason: DeclineKind; last4: string | null; asks: boolean }> {
  try {
    const paid = await stripe.invoicePayments.list({ invoice: invoice.id, limit: 1, expand: ["data.payment.payment_intent"] });
    const intent = paid.data[0]?.payment?.payment_intent, error = intent && typeof intent === "object" ? intent.last_payment_error : null;
    return { reason: declineKind(error?.decline_code ?? error?.code), last4: lastFour(error?.payment_method?.card?.last4), asks: Boolean(intent && typeof intent === "object" && intent.status === "requires_action") };
  } catch (err) {
    logApiError("billing:refusal", err, { invoice: invoice.id });
    return { reason: "bank", last4: null, asks: false };
  }
}

const money = (cents: number, currency: string, locale: string) => new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);
const dayOf = (iso: string, locale: string) => new Date(iso).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Athens" });
/** One message for every place a person may read it: the page, their email, Telegram. */
async function say(p: BillingProblem, what: "failed" | "needsPerson" | "paused" | "back"): Promise<void> {
  const locale = await emailLocaleFor(p.user_id), t = emailTranslator(locale), amount = money(p.amount_cents, p.currency, locale), card = p.last4 ? t("billingProblem.card", { last4: p.last4 }) : t("billingProblem.yourCard");
  const why = t(`billingProblem.reasons.${p.reason}`), day = p.next_try_at ? dayOf(p.next_try_at, locale) : "";
  const text = {
    failed: { title: t("billingProblem.failedTitle", { amount }), body: `${t("billingProblem.failedBody", { amount, card })} ${why} ${t("billingProblem.nextTry", { day })}` },
    needsPerson: { title: t("billingProblem.personTitle"), body: t("billingProblem.personBody", { amount, card }) },
    paused: { title: t("billingProblem.pausedTitle"), body: `${t("billingProblem.pausedBody", { amount })} ${t("billingProblem.nothingLost")}` },
    back: { title: t("billingProblem.backTitle"), body: t("billingProblem.backBody", { amount }) },
  }[what];
  await dispatchNotification({ userId: p.user_id, type: "payment_failed", title: text.title, body: text.body, url: BILLING_PAGE }).catch((err) => logApiError("billing:say", err, { what }));
}

export async function paymentFailed(stripe: Stripe, invoice: Stripe.Invoice, askedFor: boolean): Promise<void> {
  const subscription = invoice.parent?.subscription_details?.subscription, about = invoice.parent?.subscription_details?.metadata;
  // What one of our people sells to theirs is theirs to ask for.
  if (about?.platform === "ionexa_payments") return;
  if (!invoice.id || !subscription || invoice.status === "paid" || invoice.status === "void" || invoice.status === "uncollectible") return;
  // The very first payment of a subscription that was never begun is the checkout's own page to say.
  if (invoice.billing_reason === "subscription_create") return;
  const userId = await ownerOf(stripe, invoice);
  if (!userId) { logApiError("billing:problems", new Error("a failed invoice without an account"), { invoice: invoice.id }); return; }
  const admin = createAdminClient(), { data: account } = await admin.auth.admin.getUserById(userId);
  if (!account?.user || !(await isFeatureOn("billing-retries", account.user))) return;

  const { data: known, error } = await admin.from("billing_problems").select(COLUMNS).eq("stripe_invoice_id", invoice.id).maybeSingle();
  if (error) { if (!notThere(error)) logApiError("billing:problems", error, { stage: "read" }); return; }
  const before = known as BillingProblem | null, attempt = invoice.attempt_count ?? 1;
  // The same news again, or older news after newer.
  if (before && (before.resolved_at || attempt < before.seen_attempt || (attempt === before.seen_attempt && !(askedFor && !before.needs_person)))) return;
  const { reason, last4, asks } = await refusalOf(stripe, invoice), needsPerson = askedFor || asks;
  const now = new Date(), first = before ? new Date(before.first_failed_at) : now, failures = (before?.failures ?? 0) + (needsPerson ? 0 : 1);
  const tries = (before?.tries ?? 0) + (before && attempt === before.seen_attempt ? 0 : 1), after = afterATry(first, failures, tries, now), { next } = after;
  // An add-on that is not paid ends by itself (syncAddonSubscription): a plan that is paid is not paused for it.
  const over = after.pause && Boolean(about?.addon_slug), pause = after.pause && !over;
  const row = {
    user_id: userId, stripe_invoice_id: invoice.id, amount_cents: invoice.amount_remaining ?? invoice.amount_due ?? 0, currency: (invoice.currency ?? "eur").slice(0, 3),
    failures, tries, seen_attempt: attempt, needs_person: needsPerson, reason, last4: last4 ?? before?.last4 ?? null, pay_url: invoice.hosted_invoice_url?.startsWith("https://") ? invoice.hosted_invoice_url : null,
    first_failed_at: first.toISOString(), next_try_at: next?.toISOString() ?? null, paused_at: before?.paused_at ?? (pause ? now.toISOString() : null),
    ...(over ? { resolved_at: now.toISOString() } : {}),
  };
  // Two deliveries at once: the one that finds the count as it read it writes, the other changes nothing.
  const write = before ? admin.from("billing_problems").update(row).eq("id", before.id).eq("seen_attempt", before.seen_attempt).eq("needs_person", before.needs_person).is("resolved_at", null).select(COLUMNS) : admin.from("billing_problems").insert(row).select(COLUMNS);
  const { data: saved, error: failed } = await write;
  if (failed) { if (failed.code !== "23505") logApiError("billing:problems", failed, { stage: "write" }); return; }
  const problem = ((saved ?? []) as BillingProblem[])[0];
  if (problem && !over) await say(problem, pause ? "paused" : needsPerson ? "needsPerson" : "failed");
}

/** Paid, by us, by them or by Stripe: everything is as it was, at once (part 8, «λιγότερο από 5 λεπτά»). */
export async function paymentSettled(invoiceId: string): Promise<void> {
  const { data, error } = await createAdminClient().from("billing_problems").update({ resolved_at: new Date().toISOString(), next_try_at: null }).eq("stripe_invoice_id", invoiceId).is("resolved_at", null).select(COLUMNS);
  if (error) { if (!notThere(error)) logApiError("billing:problems", error, { stage: "settle" }); return; }
  for (const p of (data ?? []) as BillingProblem[]) await say(p, "back");
}
/** Cancelled or written off: there is nothing to try any more, and nothing stays paused for it. */
export async function paymentForgotten(invoiceId: string): Promise<void> {
  const { error } = await createAdminClient().from("billing_problems").update({ resolved_at: new Date().toISOString(), next_try_at: null }).eq("stripe_invoice_id", invoiceId).is("resolved_at", null);
  if (error && !notThere(error)) logApiError("billing:problems", error, { stage: "forget" });
}

/**
 * The subscription ended: what was owed for a month they do not take is not asked for, and nothing
 * stays paused. Or it is paid again, by the month after the one that was not: then only the pause goes.
 */
export async function nothingOwed(userId: string, pauseOnly: boolean): Promise<void> {
  const open = createAdminClient().from("billing_problems").update({ resolved_at: new Date().toISOString(), next_try_at: null }).eq("user_id", userId).is("resolved_at", null);
  const { error } = await (pauseOnly ? open.not("paused_at", "is", null) : open);
  if (error && !notThere(error)) logApiError("billing:problems", error, { stage: "ended" });
}
/** Whether the account is paused for this invoice: asked after every refusal, because then its plan goes too. */
export async function isPausedFor(invoiceId: string): Promise<boolean> {
  const { data, error } = await createAdminClient().from("billing_problems").select("id").eq("stripe_invoice_id", invoiceId).is("resolved_at", null).not("paused_at", "is", null).maybeSingle();
  if (error && !notThere(error)) logApiError("billing:problems", error, { stage: "paused_for" });
  return Boolean(data);
}
const askedToEnd = (s: Stripe.Subscription) => s.status === "canceled" || s.cancel_at_period_end || Boolean(s.cancel_at);
/**
 * THE PLAN STAYS WHILE ITS PAYMENT IS TRIED AGAIN (part 7, «μετά την 4η αποτυχία»): Stripe calls a
 * subscription «past_due» from the first refusal, and until this its plan, its team and its credits
 * went that same minute. It asks the invoice itself rather than wait for the news of it, so a
 * subscription whose refusal was never told is found here, tried, and paused in its time.
 */
export async function planWaits(stripe: Stripe, subscription: Stripe.Subscription, account: User): Promise<boolean> {
  if (subscription.status !== "past_due" || askedToEnd(subscription) || !(await isFeatureOn("billing-retries", account))) return false;
  const latest = subscription.latest_invoice, invoice = typeof latest === "string" ? await stripe.invoices.retrieve(latest) : latest;
  if (!invoice?.id || invoice.status !== "open") return false;
  await paymentFailed(stripe, invoice, false);
  const { data, error } = await createAdminClient().from("billing_problems").select("id").eq("stripe_invoice_id", invoice.id).is("resolved_at", null).is("paused_at", null).maybeSingle();
  if (error && !notThere(error)) logApiError("billing:problems", error, { stage: "waits" });
  return Boolean(data);
}

/**
 * The card to ask: the newest of the two that Stripe keeps, the subscription's own and the one of
 * its person. Whoever changed their card after a refusal changed only the second, and without this
 * the old one would be asked again («αν αλλάξεις κάρτα, δεν χρειάζεται τίποτα άλλο»).
 */
async function cardToAsk(stripe: Stripe, subscription: Stripe.Subscription): Promise<string | undefined> {
  const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : v?.id);
  const customer = await stripe.customers.retrieve(idOf(subscription.customer)!), own = idOf(subscription.default_payment_method), theirs = customer.deleted ? undefined : idOf(customer.invoice_settings?.default_payment_method);
  if (!own || !theirs || own === theirs) return theirs && !own ? theirs : undefined;
  const [a, b] = await Promise.all([stripe.paymentMethods.retrieve(own), stripe.paymentMethods.retrieve(theirs)]);
  return b.created > a.created ? theirs : undefined;
}

/** The ones whose hour has come. What comes of each is told by Stripe's own news, as for the first try. */
export async function retryDue(stripe: Stripe, now: Date = new Date()): Promise<{ due: number; paid: number; refused: number; skipped: number }> {
  const out = { due: 0, paid: 0, refused: 0, skipped: 0 }, admin = createAdminClient();
  // A card is not charged for an account that is closed to its person; what is paused has no next try anyway.
  const suspended = await suspendedUserIds(admin, "/api/cron/billing-retries");
  const { data, error } = await admin.from("billing_problems").select(COLUMNS).not("user_id", "in", suspendedIn(suspended)).is("resolved_at", null).not("next_try_at", "is", null).lte("next_try_at", now.toISOString()).order("next_try_at").limit(200);
  if (error) { if (!notThere(error)) throw error; return out; }
  for (const p of (data ?? []) as BillingProblem[]) {
    out.due++;
    if (!mayCharge(process.env)) { out.skipped++; continue; }
    try {
      const invoice = await stripe.invoices.retrieve(p.stripe_invoice_id);
      if (invoice.status === "paid") { await paymentSettled(p.stripe_invoice_id); out.paid++; continue; }
      if (invoice.status !== "open") { await paymentForgotten(p.stripe_invoice_id); out.skipped++; continue; }
      // Never after it was cancelled (the owner's «ποτέ μετά από ακύρωση»), here or in Stripe's own page.
      const ref = invoice.parent?.subscription_details?.subscription, subscription = ref ? await stripe.subscriptions.retrieve(typeof ref === "string" ? ref : ref.id) : null;
      if (!subscription || askedToEnd(subscription)) { await paymentForgotten(p.stripe_invoice_id); out.skipped++; continue; }
      // The key is this try of this invoice: a cron that runs twice asks the bank once.
      const card = await cardToAsk(stripe, subscription);
      const paid = await stripe.invoices.pay(p.stripe_invoice_id, { off_session: true, ...(card ? { payment_method: card } : {}) }, { idempotencyKey: `ionexa-retry:${p.stripe_invoice_id}:${invoice.attempt_count ?? 0}` });
      if (paid.status === "paid") { await paymentSettled(p.stripe_invoice_id); out.paid++; } else out.refused++;
    } catch (err) {
      const e = err as { type?: string; code?: string };
      out.refused++;
      if (e.type !== "StripeCardError") { logApiError("billing:retry", err, { invoice: p.stripe_invoice_id }); continue; }
      const after = await stripe.invoices.retrieve(p.stripe_invoice_id).catch(() => null);
      if (after) await paymentFailed(stripe, after, e.code === "invoice_payment_intent_requires_action" || e.code === "authentication_required");
    }
  }
  return out;
}

/** A card that pays and stops in a week (part 10). Said to the accounts the switch is open to. */
export async function warnOfCard(admin: SupabaseClient, userId: string, last4: string): Promise<boolean> {
  const { data } = await admin.auth.admin.getUserById(userId);
  if (!data?.user || !(await isFeatureOn("billing-retries", data.user))) return false;
  const t = emailTranslator(await emailLocaleFor(userId));
  await dispatchNotification({ userId, type: "payment_failed", title: t("billingProblem.cardEndsTitle"), body: t("billingProblem.cardEndsBody", { last4 }), url: BILLING_PAGE }).catch((err) => logApiError("billing:say", err, { what: "card" }));
  return true;
}

/** The problem a person has now, for the line on top of their pages. Null when there is none, or nowhere to keep one yet. */
export async function openProblem(supabase: SupabaseClient, userId: string): Promise<BillingProblem | null> {
  const { data, error } = await supabase.from("billing_problems").select(COLUMNS).eq("user_id", userId).is("resolved_at", null).order("first_failed_at", { ascending: false }).limit(1).maybeSingle();
  if (error && !notThere(error)) logApiError("billing:problems", error, { stage: "open" });
  return (data as BillingProblem | null) ?? null;
}
/** Whether what this account shows to others is paused. A question that could not be asked pauses nothing. */
export async function isPaused(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await admin.from("billing_problems").select("id").eq("user_id", userId).is("resolved_at", null).not("paused_at", "is", null).limit(1);
  if (error && !notThere(error)) logApiError("billing:problems", error, { stage: "paused" });
  return (data ?? []).length > 0;
}
