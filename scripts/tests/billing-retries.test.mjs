/*
 * A PAYMENT THAT FAILED (docs/QUEUE.md XP1, the owner's «31», parts 4 to 11; the switch
 * "billing-retries"): the days and the hour, what counts, what is paused, and what is never done.
 * The rows on a real database are billing-problems.dbtest.mjs; the walk is
 * billing-stage.prodtest.mjs.
 *
 * Run: node scripts/tests/billing-retries.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const bare = (p) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const R = await loadTs("src/lib/billing/retries.ts"), C = await loadTs("src/lib/billing/compare.ts");
const iso = (d) => d?.toISOString() ?? null, at = (s) => new Date(s);

console.log("== 1. ten in the morning, in Greece ==");
check("in winter it is eight by the clock that does not change, in summer seven", iso(R.tenInAthens(at("2027-01-10T20:00:00Z"), 0)) === "2027-01-10T08:00:00.000Z" && iso(R.tenInAthens(at("2027-07-10T20:00:00Z"), 0)) === "2027-07-10T07:00:00.000Z");
check("across the night the clocks change it is still ten", iso(R.tenInAthens(at("2027-03-27T10:00:00Z"), 1)) === "2027-03-28T07:00:00.000Z" && iso(R.tenInAthens(at("2027-10-30T10:00:00Z"), 1)) === "2027-10-31T08:00:00.000Z", [iso(R.tenInAthens(at("2027-03-27T10:00:00Z"), 1)), iso(R.tenInAthens(at("2027-10-30T10:00:00Z"), 1))]);
check("half past midnight in Greece is the new day, whatever London says", iso(R.tenInAthens(at("2027-01-31T22:30:00Z"), 0)) === "2027-02-01T08:00:00.000Z");

console.log("\n== 2. how many times, and when ==");
const first = at("2027-01-05T14:00:00Z");
const steps = [1, 2, 3, 4].map((n) => R.afterATry(first, n, n, at(["2027-01-05T14:00:00Z", "2027-01-06T08:00:05Z", "2027-01-07T08:00:05Z", "2027-01-09T08:00:05Z"][n - 1])));
check("after the first refusal, one day, two days and four days from it, and then it is paused", JSON.stringify(steps.map((s) => [iso(s.next), s.pause])) === JSON.stringify([["2027-01-06T08:00:00.000Z", false], ["2027-01-07T08:00:00.000Z", false], ["2027-01-09T08:00:00.000Z", false], [null, true]]), steps);
check("a day that was missed is the next ten o'clock, not a day less", iso(R.afterATry(first, 1, 1, at("2027-01-08T06:00:00Z")).next) === "2027-01-08T08:00:00.000Z" && iso(R.afterATry(first, 1, 1, at("2027-01-08T12:00:00Z")).next) === "2027-01-09T08:00:00.000Z");
const person = [1, 2, 3, 4, 5].map((n) => R.afterATry(first, 0, n, at(["2027-01-05T14:00:00Z", "2027-01-06T08:00:05Z", "2027-01-07T08:00:05Z", "2027-01-09T08:00:05Z", "2027-01-12T08:00:05Z"][n - 1])));
check("when the bank asks for its person that is no refusal: they have a week, and then it is an unpaid month", person.slice(0, 4).every((s) => !s.pause) && iso(person[3].next) === "2027-01-12T08:00:00.000Z" && person[4].pause, person);
check("three refusals and a question are not four refusals", R.afterATry(first, 3, 4, at("2027-01-09T08:00:05Z")).pause === false);

console.log("\n== 3. what is said and what is kept ==");
check("the bank's words, in the four ways that change what a person does", R.declineKind("insufficient_funds") === "funds" && R.declineKind("expired_card") === "expired" && R.declineKind("incorrect_cvc") === "card" && R.declineKind("lost_card") === "card" && R.declineKind("generic_decline") === "bank" && R.declineKind(undefined) === "bank");
check("of a card, four digits or nothing", R.lastFour("4242") === "4242" && ["4242424242424242", "424", "abcd", 4242, null].every((v) => R.lastFour(v) === null));
check("a card that stops this month is said a week before, once", R.endsInAWeek(1, 2027, at("2027-01-24T08:00:00Z")) && !R.endsInAWeek(1, 2027, at("2027-01-25T08:00:00Z")) && !R.endsInAWeek(2, 2027, at("2027-01-24T08:00:00Z")) && R.endsInAWeek(2, 2027, at("2027-02-21T08:00:00Z")));
check("a real card is charged only where the owner said so", R.mayCharge({ STRIPE_SECRET_KEY: "sk_test_x" }) && !R.mayCharge({ STRIPE_SECRET_KEY: "sk_live_x" }) && R.mayCharge({ STRIPE_SECRET_KEY: "sk_live_x", BILLING_RETRIES_LIVE: "on" }) && !R.mayCharge({ STRIPE_SECRET_KEY: "sk_live_x", BILLING_RETRIES_LIVE: "1" }) && !R.mayCharge({}));

console.log("\n== 4. Stripe and the accounts ==");
const sub = (id, status, userId = null) => ({ id, status, customer: `cus_${id}`, userId }), account = (id, tier, subscriptionId, given = false) => ({ id, email: `${id}@x.gr`, tier, subscriptionId, given });
const same = C.differences([sub("s1", "active", "a"), sub("s2", "past_due", "b"), sub("s3", "canceled", "c")], [account("a", "growth", "s1"), account("b", "starter", "s2"), account("c", "free", null), account("owner", "ultimate", null, true)]);
check("those that agree are counted, and a plan that was given is not a debt", same.same === 2 && same.differences.length === 0, same);
const off = C.differences([sub("s1", "active", "a"), sub("s9", "active", null), sub("s4", "canceled", "d")], [account("a", "free", null), account("d", "growth", "s4"), account("e", "growth", "s_gone")]);
check("who pays and has nothing, who has and does not pay, and one nobody knows", JSON.stringify(off.differences.map((d) => [d.kind, d.account])) === JSON.stringify([["paysNoPlan", "a@x.gr"], ["paysNoPlan", "cus_s9"], ["planNoPay", "d@x.gr"], ["planNoPay", "e@x.gr"]]), off.differences);

console.log("\n== 5. what the code does with it ==");
const P = bare("src/lib/billing/problems.ts"), hook = bare("src/app/api/webhooks/stripe/route.ts"), cron = bare("src/app/api/cron/billing-retries/route.ts"), migration = readFileSync("supabase/migrations/20270107000000_billing_problems.sql", "utf8");
check("the same news brought twice is counted once", /attempt < before\.seen_attempt/.test(P) && /\.eq\("seen_attempt", before\.seen_attempt\)/.test(P) && /stripe_invoice_id text not null unique/.test(migration));
check("an invoice is asked about before it is tried, and one that was paid is not tried", P.indexOf("stripe.invoices.retrieve(p.stripe_invoice_id)") < P.indexOf("stripe.invoices.pay(") && /if \(invoice\.status === "paid"\) \{ await paymentSettled/.test(P));
check("one try of one invoice has one key at Stripe", /idempotencyKey: `ionexa-retry:\$\{p\.stripe_invoice_id\}:\$\{invoice\.attempt_count \?\? 0\}`/.test(P));
check("a card that was changed is the one that is asked", /b\.created > a\.created \? theirs : undefined/.test(P) && /const card = await cardToAsk\(stripe, subscription\);\s*const paid = await stripe\.invoices\.pay\(/.test(P));
check("no charge without leave", P.indexOf("if (!mayCharge(process.env))") > 0 && P.indexOf("if (!mayCharge(process.env))") < P.indexOf("stripe.invoices.pay("));
const paid = hook.slice(hook.indexOf('case "invoice.paid"'));
check("paid by anybody, it is over at once, before the month's credits are looked at", paid.indexOf("await paymentSettled(invoice.id)") > 0 && paid.indexOf("await paymentSettled(invoice.id)") < paid.indexOf("await syncSubscriptionToUser("));
check("the bank's question is not a refusal", /invoice\.payment_action_required":\s*await paymentFailed\(stripe, event\.data\.object as Stripe\.Invoice, true\)/.test(hook));
const sync = hook.slice(hook.indexOf("async function syncSubscriptionToUser")), waits = P.slice(P.indexOf("export async function planWaits"));
check("the plan stays until the last try, and is asked before anything of it moves", sync.indexOf("if (await planWaits(stripe, subscription, userData.user)) return;") > 0 && sync.indexOf("planWaits(") < sync.indexOf("mergeUserMetadata(") && /subscription\.status !== "past_due" \|\| askedToEnd\(subscription\)/.test(waits) && /\.is\("resolved_at", null\)\.is\("paused_at", null\)/.test(waits));
check("...and goes when it is paused", /if \(ref && unpaid\.id && \(await isPausedFor\(unpaid\.id\)\)\) await syncSubscriptionToUser\(/.test(hook));
check("never after it was cancelled", /s\.status === "canceled" \|\| s\.cancel_at_period_end \|\| Boolean\(s\.cancel_at\)/.test(P) && P.indexOf("if (!subscription || askedToEnd(subscription))") > 0 && P.indexOf("if (!subscription || askedToEnd(subscription))") < P.indexOf("stripe.invoices.pay("));
const cancel = bare("src/app/api/billing/cancel/route.ts"), buy = bare("src/app/api/checkout/route.ts");
check("«cancel» on a month that was not paid ends it now and cancels its invoice", /unpaid \? await stripe\.subscriptions\.cancel\(subscriptionId/.test(cancel) && /if \(unpaid && latest\) await stripe\.invoices\.voidInvoice\(/.test(cancel));
check("what is owed is paid before another plan is sold", buy.indexOf("if (owed?.pay_url)") > 0 && buy.indexOf("if (owed?.pay_url)") < buy.indexOf("stripe.checkout.sessions.create("));
check("an add-on that is not paid does not pause a plan that is", /const over = after\.pause && Boolean\(about\?\.addon_slug\), pause = after\.pause && !over;/.test(P));
check("nothing of an account is deleted, and nobody is refunded from here", !/\.delete\(|deleteUser|refunds\.create/.test(P + cron));
check("the card's number has no place to be written", /last4 ~ '\^\[0-9\]\{4\}\$'/.test(migration) && !/card_number|pan\b|cvc/.test(migration));
check("an account that is paused is left out of everything that runs by itself", /b\.paused_at is not null and b\.resolved_at is null/.test(migration));
for (const f of ["src/app/s/[subdomain]/route.ts", "src/app/s/[subdomain]/[page]/route.ts", "src/app/a/[subdomain]/route.ts"]) check(`${f}: paused, it is not there for now, and a search engine keeps it`, /if \(await isPaused\(admin, String\(\w+\.user_id\)\)\) return new Response\(SERVICE_UNAVAILABLE_HTML, \{ status: 503/.test(bare(f)));
for (const f of ["src/app/app/[slug]/page.tsx", "src/app/g/[slug]/page.tsx"]) check(`${f}: and so is an app or a game`, /\.paused\) return <PausedPage \/>/.test(bare(f)));
const said = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"].filter((l) => { const m = JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).billingProblem; return !/pay|pag|zahl|πληρ|دفع|支払|付款|credit|euro|€/i.test(`${m.closedTitle} ${m.closedBody}`) && m.nothingLost.length > 20; });
check("a stranger is told nothing of a payment, in any language", said.length === 10, said);
process.exit(end() > 0 ? 1 : 0);
