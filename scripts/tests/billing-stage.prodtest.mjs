/*
 * A PAYMENT THAT FAILED, FROM THE FIRST REFUSAL TO THE DAY IT IS PAID, IN THE BUILT APP
 * (docs/QUEUE.md XP1, parts 4 to 9 and 11; the switch "billing-retries").
 *
 * Run: node scripts/tests/billing-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/billing-stage.prodtest.mjs
 *
 * Stripe and the post are answered on this machine. What Stripe says arrives at the real webhook,
 * signed as Stripe signs it; the rows, the pages and the site a stranger opens are the real ones.
 */
import http from "node:http";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).billingProblem, WEBHOOK = "whsec_stand_in", CRON = "cron-secret-of-the-walk";
let newCard = false, bank = { ok: false, code: "insufficient_funds" }, invoice = null, plan = null;
const freshPlan = () => ({ id: "sub_1", object: "subscription", status: "active", customer: "cus_1", cancel_at_period_end: false, cancel_at: null, latest_invoice: null, default_payment_method: "pm_old", metadata: { supabase_user_id: MOCK_USER.id }, items: { object: "list", data: [{ id: "si_1", price: { id: "price_growth" }, quantity: 1, current_period_start: 1_798_700_000, current_period_end: 1_801_300_000 }] } });
const mail = [], asked = [], tries = [], cards = [];
const outside = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c)).on("end", () => {
    const say = (code, o) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); }, url = new URL(req.url, "http://x");
    if (url.pathname === "/resend/emails") { mail.push(JSON.parse(body)); return say(200, { id: "m1" }); }
    asked.push(`${req.method} ${url.pathname}`);
    if (url.pathname === "/stripe/v1/invoice_payments") return say(200, { object: "list", data: [{ id: "inpay_1", object: "invoice_payment", payment: { type: "payment_intent", payment_intent: { id: "pi_1", object: "payment_intent", last_payment_error: { code: "card_declined", decline_code: bank.code, payment_method: { id: "pm_1", type: "card", card: { last4: "4242", brand: "visa" } } } } } }], has_more: false });
    if (url.pathname === `/stripe/v1/invoices/${invoice.id}/pay`) {
      tries.push(req.headers["idempotency-key"]); cards.push(new URLSearchParams(body).get("payment_method"));
      invoice.attempt_count++;
      if (bank.ok) { invoice.status = "paid"; plan.status = "active"; return say(200, invoice); }
      return say(402, { error: { type: "card_error", code: "card_declined", decline_code: bank.code, message: "Your card was declined." } });
    }
    if (url.pathname === `/stripe/v1/invoices/${invoice.id}/void`) { invoice.status = "void"; return say(200, invoice); }
    if (url.pathname === `/stripe/v1/invoices/${invoice.id}`) return say(200, invoice);
    if (url.pathname === "/stripe/v1/customers/cus_1") return say(200, { id: "cus_1", object: "customer", metadata: { supabase_user_id: MOCK_USER.id }, invoice_settings: { default_payment_method: newCard ? "pm_new" : "pm_old" } });
    if (url.pathname.startsWith("/stripe/v1/payment_methods/")) return say(200, { id: url.pathname.split("/").pop(), object: "payment_method", created: url.pathname.endsWith("new") ? 200 : 100 });
    if (url.pathname === "/stripe/v1/subscriptions/sub_1") { if (req.method === "DELETE") plan.status = "canceled"; return say(200, plan); }
    if (url.pathname === "/stripe/v1/subscriptions") return say(200, { object: "list", data: [{ id: "sub_1", object: "subscription", status: "past_due", customer: "cus_1", metadata: { supabase_user_id: MOCK_USER.id } }, { id: "sub_lost", object: "subscription", status: "active", customer: "cus_lost", metadata: {} }], has_more: false });
    say(404, { error: { type: "invalid_request_error", message: `not stubbed: ${url.pathname}` } });
  });
});
await new Promise((r) => outside.listen(0, "127.0.0.1", r));
const OUT = `http://127.0.0.1:${outside.address().port}`;
const SITE = "50000000-0000-4000-8000-000000000001";
const cleared = [];
const store = { billing_problems: [], notifications: [], notification_channels: [], user_notification_settings: [], published_sites: [{ id: SITE, user_id: MOCK_USER.id, subdomain: "kafes", html_content: "<!doctype html><html><head><title>Καφές</title></head><body><h1>Το μαγαζί μου</h1></body></html>", status: "live", is_active: true, pages: null, updated_at: "2026-12-20T10:00:00Z" }] };
const app = await startStage({
  store,
  // The account's own line, as the database merges it in one statement.
  rpc: { merge_user_metadata: (a) => { Object.assign(MOCK_USER.user_metadata, a.p_patch); for (const k of a.p_remove ?? []) delete MOCK_USER.user_metadata[k]; return MOCK_USER.user_metadata; }, sync_plan_credits: (a) => { cleared.push(a); return null; } },
  // Everybody with an account, as the admin side of the database's sign-in lists them.
  handle: ({ req, res, url }) => {
    if (req.method !== "GET" || url.pathname !== "/auth/v1/admin/users") return false;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ users: [MOCK_USER], aud: "authenticated" }));
    return true;
  },
  metadata: { subscription_tier: "growth", stripe_subscription_id: "sub_1", stripe_customer_id: "cus_1", preferred_locale: "el" },
  env: {
    STRIPE_SECRET_KEY: "sk_test_stand_in", STRIPE_WEBHOOK_SECRET: WEBHOOK, STRIPE_PRICE_GROWTH: "price_growth", STRIPE_PRICE_ULTIMATE: "price_ultimate", CRON_SECRET: CRON, RESEND_API_KEY: "re_stand_in", RESEND_FROM_EMAIL: "Ionexa <news@ionexa.test>",
    OUTBOUND_STUB: JSON.stringify({ "https://api.stripe.com": `${OUT}/stripe`, "https://api.resend.com": `${OUT}/resend` }), NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${resolve("scripts/tests/lib/outbound-stub.mjs")}`.trim(),
  },
  defaults: { billing_problems: { failures: 0, tries: 0, seen_attempt: 0, needs_person: false, reason: "bank", last4: null, pay_url: null, next_try_at: null, paused_at: null, resolved_at: null, currency: "eur" } },
});

try {
  const origin = await app.start("owner");
  const flags = { "billing-retries": "staff", "admin-dashboard": "staff" };
  app.setFlags(flags);
  const fresh = (id) => ({ id, object: "invoice", status: "open", billing_reason: "subscription_cycle", amount_due: 2900, amount_remaining: 2900, currency: "eur", attempt_count: 1, customer: "cus_1", hosted_invoice_url: "https://invoice.stripe.com/i/acct_1/test", parent: { type: "subscription_details", subscription_details: { subscription: "sub_1", metadata: { supabase_user_id: MOCK_USER.id } } } });
  let event = 0;
  const stripe = (type, object = invoice) => { const payload = JSON.stringify({ id: `evt_${++event}`, object: "event", type, data: { object } }), t = Math.floor(Date.now() / 1000); return fetch(`${origin}/api/webhooks/stripe`, { method: "POST", headers: { "stripe-signature": `t=${t},v1=${createHmac("sha256", WEBHOOK).update(`${t}.${payload}`).digest("hex")}` }, body: payload }); };
  const row = () => store.billing_problems.find((p) => p.stripe_invoice_id === invoice.id);
  const tenOClock = async () => { if (row()?.next_try_at) row().next_try_at = new Date(Date.now() - 1_000).toISOString(); return fetch(`${origin}/api/cron/billing-retries?now=1`, { headers: { Authorization: `Bearer ${CRON}` } }).then((r) => r.json()); };
  const stranger = () => fetch(`${origin}/s/kafes`).then(async (r) => ({ status: r.status, again: r.headers.get("retry-after"), text: await r.text() }));

  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    store.billing_problems.length = 0; store.notifications.length = 0; mail.length = 0; tries.length = 0;
    invoice = fresh(`in_${tag}`); bank = { ok: false, code: "insufficient_funds" };
    plan = freshPlan(); const tier = () => MOCK_USER.user_metadata.subscription_tier, pastDue = () => { plan.status = "past_due"; plan.latest_invoice = invoice.id; return stripe("customer.subscription.updated", plan); };

    console.log(`\n== ${tag}: the bank says no ==`);
    await page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" });
    check("with nothing owed there is no line on the page", (await page.getByTestId("payment-bar").count()) === 0);
    await stripe("invoice.payment_failed");
    await until(row, 8_000);
    check("the refusal is kept: how much, why, and four digits of the card", row()?.amount_cents === 2900 && row().reason === "funds" && row().last4 === "4242" && row().failures === 1 && !row().paused_at, row());
    check("the next try is at ten in the morning in Greece", new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Athens", hour: "2-digit", minute: "2-digit" }).format(new Date(row().next_try_at)) === "10:00", row().next_try_at);
    await stripe("invoice.payment_failed");
    await pastDue();
    check("the plan stays while it is tried again", tier() === "growth" && MOCK_USER.user_metadata.stripe_subscription_id === "sub_1", MOCK_USER.user_metadata);
    check("the same news again is the same refusal", row().failures === 1 && store.billing_problems.length === 1);
    await until(() => mail.length > 0, 8_000);
    const letter = JSON.stringify(mail);
    check("one email, in Greek, with the four digits and no more of the card", mail.length === 1 && letter.includes("4242") && letter.includes("29,00") && !/\d{13,}/.test(letter.replace(/"idempotency[^"]*"/g, "")), mail.map((m) => m.subject));
    await page.reload({ waitUntil: "networkidle" });
    check("the same on top of every page", (await page.getByTestId("payment-bar").innerText()).includes("29,00"));
    const card = await page.getByTestId("payment-problem").innerText();
    check("and on Billing: why, when it is tried again, and the way to pay", card.includes(T.reasons.funds) && card.includes("4242") && (await page.getByTestId("payment-pay").getAttribute("href")) === invoice.hosted_invoice_url, card);
    await page.getByTestId("payment-problem").scrollIntoViewIfNeeded();
    await p.shot(`billing-${tag}-failed`);
    check("the page is as wide as the screen", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: tried again, and paused ==`);
    check("without the secret nobody starts a try", (await fetch(`${origin}/api/cron/billing-retries?now=1`)).status === 401 && tries.length === 0);
    await fetch(`${origin}/api/cron/billing-retries?now=1`, { headers: { Authorization: `Bearer ${CRON}` } });
    check("a day that has not come is not tried", tries.length === 0);
    await tenOClock(); await tenOClock();
    check("two more refusals, each told, and the site still opens", row().failures === 3 && !row().paused_at && (await stranger()).status === 200, row());
    await tenOClock();
    check("after the fourth it is paused, and no more is tried", Boolean(row().paused_at) && row().next_try_at === null && new Set(tries).size === 3, [row(), tries]);
    await stripe("invoice.payment_failed");
    check("...and the plan goes with it, not before", tier() === "free", tier());
    const closed = await stranger();
    check("a stranger finds the site closed for now, with no word of a payment", closed.status === 503 && closed.again === "3600" && !/pay|πληρ|invoice|subscription/i.test(closed.text), closed.text.slice(0, 300));
    await page.reload({ waitUntil: "networkidle" });
    check("its person still comes in, and is told that nothing was deleted", (await page.getByTestId("payment-problem").innerText()).includes(T.nothingLost) && store.published_sites.length === 1);
    await p.shot(`billing-${tag}-paused`);

    console.log(`\n== ${tag}: paid ==`);
    invoice.status = "paid"; plan.status = "active";
    const then = Date.now();
    await stripe("invoice.paid");
    check("at once the site opens again, and the line is gone", (await stranger()).status === 200 && Date.now() - then < 60_000 && Boolean(row().resolved_at));
    check("the plan is back too", tier() === "growth" && MOCK_USER.user_metadata.stripe_subscription_id === "sub_1", MOCK_USER.user_metadata);
    await page.reload({ waitUntil: "networkidle" });
    check("...from every page", (await page.getByTestId("payment-bar").count()) === 0 && (await page.getByTestId("payment-problem").count()) === 0);

    console.log(`\n== ${tag}: the bank asks for its person, and a try that goes through ==`);
    invoice = fresh(`in_${tag}_2`);
    await stripe("invoice.payment_action_required");
    await until(row, 8_000);
    check("that is not a refusal", row().failures === 0 && row().needs_person === true);
    await page.reload({ waitUntil: "networkidle" });
    check("and is asked as what it is", (await page.getByTestId("payment-problem").innerText()).includes(T.personTitle));
    bank = { ok: true }; newCard = true;
    const ran = await tenOClock();
    check("the next morning it goes through by itself, on the card that was changed", ran.paid === 1 && Boolean(row().resolved_at) && cards.at(-1) === "pm_new" && cards.slice(-4, -1).every((c) => c === null), [ran, cards]);
    newCard = false;

    console.log(`\n== ${tag}: another plan, and the end of it, while one month is owed ==`);
    invoice = fresh(`in_${tag}_5`); plan = freshPlan(); bank = { ok: false, code: "generic_decline" };
    const before = tries.length;
    await pastDue();
    check("a refusal that nobody told is found from the subscription itself", row()?.failures === 1 && tier() === "growth", row());
    const ask = (path, body) => page.evaluate(async ([u, b]) => { const r = await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => null) }; }, [path, body]);
    const bought = await ask("/api/checkout", { plan: "ultimate" });
    check("no second subscription beside it: what is owed is paid first", bought.body?.url === invoice.hosted_invoice_url && !asked.some((a) => a.includes("/checkout/sessions")), bought);
    plan.cancel_at_period_end = true;
    await tenOClock();
    check("after «cancel» in Stripe's own page the card is not asked again", tries.length === before && Boolean(row().resolved_at), [tries.length, before, row()]);
    invoice = fresh(`in_${tag}_6`); plan = freshPlan();
    await pastDue();
    const ended = await ask("/api/billing/cancel", {});
    await stripe("customer.subscription.deleted", plan); await stripe("invoice.voided");
    await tenOClock();
    check("after «cancel» here it ends now, its invoice is cancelled and the card is not asked", ended.body?.ok === true && plan.status === "canceled" && invoice.status === "void" && tier() === "free" && Boolean(row().resolved_at) && tries.length === before, [ended, plan.status, invoice.status, tier(), tries.length]);
    Object.assign(MOCK_USER.user_metadata, { subscription_tier: "growth", stripe_subscription_id: "sub_1" });

    invoice = fresh(`in_${tag}_3`); plan = freshPlan(); invoice.billing_reason = "subscription_create";
    await stripe("invoice.payment_failed");
    check("a subscription that never began owes nothing", !row());

    console.log(`\n== ${tag}: what the owner sees ==`);
    invoice = fresh(`in_${tag}_4`); bank = { ok: false, code: "expired_card" };
    await stripe("invoice.payment_failed");
    await until(row, 8_000);
    await page.goto(`${origin}/dashboard/admin`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: JSON.parse(readFileSync("messages/el.json", "utf8")).adminDashboard.tabs.payments }));
    check("who has not paid", Boolean(await until(async () => (await page.getByTestId("admin-unpaid").count()) === 1, 8_000)) && (await page.getByTestId("admin-unpaid").innerText()).includes("29,00"));
    await p.press("admin-compare");
    check("and who pays at Stripe and is nobody here", Boolean(await until(async () => (await page.getByTestId("admin-difference").count()) >= 1, 10_000)) && (await page.getByTestId("admin-difference").first().innerText()).includes("cus_lost"));
    await p.shot(`billing-${tag}-owner`);
    await stripe("invoice.voided");
    check("an invoice that is cancelled is forgotten", Boolean(await until(() => row().resolved_at, 8_000)));
    check("nothing went wrong on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== with the switch off ==");
  app.setFlags({ "billing-retries": "off" });
  store.billing_problems.length = 0;
  const plain = await app.start("customer");
  invoice = fresh("in_off");
  const payload = JSON.stringify({ id: "evt_off", object: "event", type: "invoice.payment_failed", data: { object: invoice } }), t = Math.floor(Date.now() / 1000);
  const res = await fetch(`${plain}/api/webhooks/stripe`, { method: "POST", headers: { "stripe-signature": `t=${t},v1=${createHmac("sha256", WEBHOOK).update(`${t}.${payload}`).digest("hex")}` }, body: payload });
  check("Stripe is answered and nothing is begun", res.status === 200 && store.billing_problems.length === 0);
  const forged = await fetch(`${plain}/api/webhooks/stripe`, { method: "POST", headers: { "stripe-signature": `t=${t},v1=${"0".repeat(64)}` }, body: payload });
  check("news that Stripe did not sign is not news", forged.status === 400);
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
  outside.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
