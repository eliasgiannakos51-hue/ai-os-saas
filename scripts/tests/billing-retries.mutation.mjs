#!/usr/bin/env node
/*
 * CAN THE GATE OF A FAILED PAYMENT SEE A CARD CHARGED TWICE, A PAUSE A DAY TOO SOON, OR A STRANGER TOLD WHY?
 *
 * Run: node scripts/tests/billing-retries.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const WHEN = "src/lib/billing/retries.ts";
const WHAT = "src/lib/billing/problems.ts";
const SAME = "src/lib/billing/compare.ts";
const HOOK = "src/app/api/webhooks/stripe/route.ts";
const CANCEL = "src/app/api/billing/cancel/route.ts";
const BUY = "src/app/api/checkout/route.ts";
const SITE = "src/app/s/[subdomain]/route.ts";
const GAME = "src/app/g/[slug]/page.tsx";
const TABLE = "supabase/migrations/20270107000000_billing_problems.sql";

const MUTANTS = [
  { name: "the last try is a day early", file: WHEN, from: "export const TRY_DAYS = [0, 1, 2, 4] as const;", to: "export const TRY_DAYS = [0, 1, 2, 3] as const;", expect: "after the first refusal, one day, two days and four days from it" },
  { name: "ten in London", file: WHEN, from: "return new Date(noon.getTime() - (hour - TRY_HOUR) * 3_600_000);", to: "return new Date(noon.getTime() - 2 * 3_600_000);", expect: "in winter it is eight by the clock that does not change" },
  { name: "the day is London's", file: WHEN, from: 'new Intl.DateTimeFormat("en-CA", { timeZone: ATHENS,', to: 'new Intl.DateTimeFormat("en-CA", { timeZone: "UTC",', expect: "half past midnight in Greece is the new day" },
  { name: "a day that was missed is skipped", file: WHEN, from: "now.getTime() < tenInAthens(now, 0).getTime() ? tenInAthens(now, 0) : tenInAthens(now, 1)", to: "tenInAthens(now, 1)", expect: "a day that was missed is the next ten o'clock" },
  { name: "the bank's question pauses an account", file: WHEN, from: "if (refusals >= TRY_DAYS.length)", to: "if (tries >= TRY_DAYS.length)", expect: "when the bank asks for its person that is no refusal" },
  { name: "a whole number of a card is kept", file: WHEN, from: '/^\\d{4}$/.test(v)', to: '/^\\d{4}/.test(v)', expect: "of a card, four digits or nothing" },
  { name: "a real card is charged without leave", file: WHEN, from: ' && env.BILLING_RETRIES_LIVE === "on"', to: "", expect: "a real card is charged only where the owner said so" },
  { name: "the card is said every day of the week", file: WHEN, from: "d === last - 7", to: "d >= last - 7", expect: "a card that stops this month is said a week before, once" },
  { name: "the same news is counted again", file: WHAT, from: "attempt < before.seen_attempt || ", to: "", expect: "the same news brought twice is counted once" },
  { name: "two at once both write", file: WHAT, from: '.eq("seen_attempt", before.seen_attempt)', to: "", expect: "the same news brought twice is counted once" },
  { name: "one that was paid is tried", file: WHAT, from: '      if (invoice.status === "paid") { await paymentSettled(p.stripe_invoice_id); out.paid++; continue; }\n', to: "", expect: "an invoice is asked about before it is tried" },
  { name: "every try has a new key", file: WHAT, from: "ionexa-retry:${p.stripe_invoice_id}:${invoice.attempt_count ?? 0}", to: "ionexa-retry:${p.stripe_invoice_id}:${Date.now()}", expect: "one try of one invoice has one key at Stripe" },
  { name: "the old card is asked again", file: WHAT, from: "return b.created > a.created ? theirs : undefined;", to: "return undefined;", expect: "a card that was changed is the one that is asked" },
  { name: "leave to charge is not asked for", file: WHAT, from: "    if (!mayCharge(process.env)) { out.skipped++; continue; }\n", to: "", expect: "no charge without leave" },
  { name: "a plan that was given is a debt", file: SAME, from: 'if (a.tier === "free" || a.given) continue;', to: 'if (a.tier === "free") continue;', expect: "a plan that was given is not a debt" },
  { name: "one that is tried again does not pay", file: SAME, from: 'new Set(["active", "trialing", "past_due"])', to: 'new Set(["active", "trialing"])', expect: "those that agree are counted" },
  { name: "the bank's question is a refusal", file: HOOK, from: "await paymentFailed(stripe, event.data.object as Stripe.Invoice, true)", to: "await paymentFailed(stripe, event.data.object as Stripe.Invoice, false)", expect: "the bank's question is not a refusal" },
  { name: "the plan goes with the first refusal", file: HOOK, from: "  if (await planWaits(stripe, subscription, userData.user)) return;\n", to: "", expect: "the plan stays until the last try" },
  { name: "the plan never goes", file: WHAT, from: '.is("resolved_at", null).is("paused_at", null)', to: '.is("resolved_at", null)', expect: "the plan stays until the last try" },
  { name: "a pause leaves the plan as it was", file: HOOK, from: "if (ref && unpaid.id && (await isPausedFor(unpaid.id))) await syncSubscriptionToUser(", to: "if (false) await syncSubscriptionToUser(", expect: "and goes when it is paused" },
  { name: "the card is asked after a cancel", file: WHAT, from: "      if (!subscription || askedToEnd(subscription)) { await paymentForgotten(p.stripe_invoice_id); out.skipped++; continue; }\n", to: "", expect: "never after it was cancelled" },
  { name: "the invoice of a cancelled month stays open", file: CANCEL, from: "if (unpaid && latest) await stripe.invoices.voidInvoice(", to: "if (false) await stripe.invoices.voidInvoice(", expect: "ends it now and cancels its invoice" },
  { name: "a second subscription beside one that is owed", file: BUY, from: "    if (owed?.pay_url) return NextResponse.json({ ok: true, url: owed.pay_url });\n", to: "", expect: "what is owed is paid before another plan is sold" },
  { name: "an add-on pauses everything", file: WHAT, from: "const over = after.pause && Boolean(about?.addon_slug), pause", to: "const over = false, pause", expect: "an add-on that is not paid does not pause a plan that is" },
  { name: "a site stays open when it is paused", file: SITE, from: "if (await isPaused(admin, String(site.user_id)))", to: "if (false)", expect: "paused, it is not there for now" },
  { name: "a game stays open when it is paused", file: GAME, from: "  if (game.paused) return <PausedPage />;\n", to: "", expect: "and so is an app or a game" },
  { name: "what runs by itself runs on", file: TABLE, from: "b.paused_at is not null and b.resolved_at is null", to: "false", expect: "an account that is paused is left out of everything that runs by itself" },
  { name: "the table takes any number of a card", file: TABLE, from: "last4 ~ '^[0-9]{4}$'", to: "length(last4) < 30", expect: "the card's number has no place to be written" },
];

runMutations({ name: "billing-retries", gate: "scripts/tests/billing-retries.test.mjs", targets: [WHEN, WHAT, SAME, HOOK, CANCEL, BUY, SITE, GAME, TABLE], mutants: MUTANTS });
