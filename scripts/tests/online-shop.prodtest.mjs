/*
 * AN ONLINE SHOP FROM WORDS, IN THE BUILT APP (docs/QUEUE.md PAR-19; the switches "online-shop" and "ionexa-payments").
 *
 * Run: node scripts/tests/online-shop.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/online-shop.prodtest.mjs
 *
 * A bakery sells two things. Its site is made by the app's own two routes, and the stand-in model writes what a model writes: a mark for each
 * product, and one for a product that is not there. Then its customer, who has no account, on a computer and on a phone: presses «Αγορά» on the
 * published card, sees what it is, how much and whose, pays (Stripe is answered on this machine), turns back, comes to something that is off sale.
 */
import http from "node:http";
import { resolve } from "node:path";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ME = MOCK_USER.id, PIE = "11111111-0000-4000-8000-000000000001", BOX = "22222222-0000-4000-8000-000000000002", OLD = "33333333-0000-4000-8000-000000000003";
const SITE = '<!DOCTYPE html><html lang="el"><head><meta charset="utf-8"><title>Φούρνος Παππάς</title></head><body><main><section><h1>Φούρνος Παππάς</h1><p>Τυρόπιτες κάθε πρωί.</p></section><section><h2>Τυρόπιτα</h2><p>2,50 €</p><a href="#buy-1">Αγορά</a></section><section><h2>Κουτί της εβδομάδας</h2><p>24 € τον μήνα</p><a href=\'#buy-2\' target="_self">Αγορά</a></section><section><h2>Τούρτα</h2><a href="#buy-7">Αγορά</a></section></main></body></html>';

const asked = [], stripe = [];
let stripeDown = false;
const outside = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    if (req.url.startsWith("/checkout-page")) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end("<h1>Stripe stand-in</h1>"); return; }
    // The browser asks that address for its little picture too.
    if (!req.url.startsWith("/stripe/")) { res.writeHead(404); res.end(); return; }
    stripe.push({ url: req.url, body: Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString())) });
    res.writeHead(stripeDown ? 400 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(stripeDown ? { error: { type: "invalid_request_error", message: "no" } } : { id: "cs_test_1", object: "checkout.session", url: `http://127.0.0.1:${outside.address().port}/checkout-page` }));
  });
});
await new Promise((r) => outside.listen(0, "127.0.0.1", r));

const account = { id: "acc", user_id: ME, stripe_account_id: "acct_test", business_name: "Φούρνος Παππάς", charges_enabled: true, payouts_enabled: true };
const product = (id, name, cents, more = {}) => ({ id, user_id: ME, account_id: "acc", name, description: null, price_cents: cents, currency: "eur", stripe_price_id: `price_${id.slice(0, 4)}`, is_active: true, is_recurring: false, recurring_interval: null, created_at: `2027-01-01T10:00:0${id[0]}Z`, payments_accounts: account, ...more });
const store = {
  payments_accounts: [account], payments_products: [product(PIE, "Τυρόπιτα", 250, { description: "Χειροποίητη, με φέτα" }), product(BOX, "Κουτί της εβδομάδας", 2400, { is_recurring: true, recurring_interval: "month" }), product(OLD, "Παλιό προϊόν", 900, { is_active: false })],
  business_profiles: [{ user_id: ME, profile: { name: "Φούρνος Παππάς", kind: "Φούρνος", phone: "2310 555 123", email: "", address: "", timezone: "Europe/Athens", currency: "EUR", hours: Array.from({ length: 7 }, () => []), products: [], faq: [], colours: ["#b5622b"], tone: "", languages: ["el"] }, card_slug: "fournos-pappas", card_published: true, desk: {} }],
  user_websites: [], website_versions: [], billing_problems: [], user_notifications: [], chat_memory: [],
};
const app = await startStage({
  store,
  answer: (body) => { const system = JSON.stringify(body.system ?? ""); if (!system.includes("single-file websites")) return { text: "ok" }; asked.push(JSON.stringify(body)); return { text: SITE }; },
  handle: ({ url, json }) => (url.pathname.startsWith("/auth/v1/admin/users/") ? (json(200, { ...MOCK_USER, user_metadata: { ...MOCK_USER.user_metadata } }), true) : false),
  env: { STRIPE_SECRET_KEY: "sk_test_standin", OUTBOUND_STUB: JSON.stringify({ "https://api.stripe.com": `http://127.0.0.1:${outside.address().port}/stripe` }), NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${resolve("scripts/tests/lib/outbound-stub.mjs")}`.trim() },
  defaults: { user_websites: { html_content: "", status: "pending", error_message: null, generation_notes: null, pages: null, attempt_count: 0 } },
});

try {
  app.setFlags({ "online-shop": "staff", "ionexa-payments": "staff", "business-profile": "staff" });
  const origin = await app.start("staff");

  console.log("\n== the site that is made ==");
  const owner = await app.open(origin, DESKTOP);
  await owner.page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" });
  const post = (path, body) => owner.page.evaluate(([p, b]) => fetch(p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })), [path, body]);
  const description = "Φτιάξε μου ένα ηλεκτρονικό κατάστημα για τον φούρνο μου, με τα προϊόντα μου και κουμπιά για αγορά.";
  const row = await post("/api/websites/generate", { name: "Φούρνος", description, referenceImagePaths: [], skipClarification: true });
  const made = row.body?.record?.id;
  check("the site is asked for", Boolean(made), JSON.stringify(row).slice(0, 400));
  await post("/api/websites/generate/process", { websiteId: made, description, referenceImagePaths: [] });
  const site = await until(() => store.user_websites.find((w) => w.id === made && w.status === "completed"), 60_000);
  const html = String(site?.html_content ?? "");
  check("the model was told of what is on sale, and not of what is not", asked.length > 0 && asked[0].includes("Τυρόπιτα") && asked[0].includes("#buy-2") && !asked[0].includes("Παλιό προϊόν") && !asked[0].includes(PIE));
  check("each button of the site opens its own product's page", html.includes(`href="${origin}/pay/${PIE}"`) && html.includes(`href="${origin}/pay/${BOX}"`) && !/target="_self"/.test(html), html.slice(0, 900));
  check("...and the one for something that is not sold opens nothing", !/#buy-/.test(html) && (html.match(/\/pay\//g) ?? []).length === 2);
  check("its prices are still there: they were given, and not made up", html.includes("2,50 €") && html.includes("24 €"));
  await owner.context.close();

  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    await p.context.clearCookies();
    await p.context.addCookies([{ name: "NEXT_LOCALE", value: "el", url: origin }]);
    stripe.length = 0;
    console.log(`\n== ${tag}: a customer ==`);
    await page.goto(`${origin}/b/fournos-pappas`, { waitUntil: "networkidle" });
    check(`${tag}: the card lists what is on sale, with its price`, (await page.getByTestId("card-sold").count()) === 2 && /2,50\s€/.test(await page.getByTestId("card-sold").first().innerText()) && /24\s€ τον μήνα/.test(await page.getByTestId("card-sold").nth(1).innerText()), await page.getByTestId("card-shop").innerText());
    await page.getByTestId("card-shop").evaluate((e) => e.scrollIntoView({ block: "center" }));
    await p.shot(`shop-${tag}-card`);
    await p.press(page.getByRole("link", { name: "Αγορά: Τυρόπιτα" }));
    await page.waitForURL(`**/pay/${PIE}`, { timeout: 15_000 });
    await page.getByTestId("pay-go").waitFor({ timeout: 15_000 });
    check(`${tag}: what it is, how much and whose, in Greek`, /Φούρνος Παππάς/.test(await page.getByTestId("pay-from").innerText()) && /Τυρόπιτα/.test(await page.locator("h1").innerText()) && /2,50\s€/.test(await page.getByTestId("pay-price").innerText()) && /Πλήρωσε 2,50\s€/.test(await page.getByTestId("pay-go").innerText()));
    check(`${tag}: no field for a card on our page, and nothing off the screen`, (await page.locator("input").count()) === 0 && (await p.sideways()) <= 0);
    await p.shot(`shop-${tag}-pay`);
    await p.press("pay-go");
    await page.waitForURL("**/checkout-page", { timeout: 15_000 });
    const sent = stripe.at(-1)?.body ?? {};
    check(`${tag}: Stripe is asked for that product, for that business, and to bring who turns back here`, sent["line_items[0][price]"] === `price_${PIE.slice(0, 4)}` && sent["payment_intent_data[transfer_data][destination]"] === "acct_test" && sent.cancel_url === `${origin}/pay/${PIE}?cancelled=1`, JSON.stringify(sent));
    await page.goto(sent.cancel_url, { waitUntil: "networkidle" });
    check(`${tag}: whoever turned back reads that nothing was paid, and can pay`, /Δεν πληρώθηκε τίποτα/.test(await page.getByTestId("pay-note").innerText()) && (await page.getByTestId("pay-go").isVisible()));
    stripeDown = true;
    await p.press("pay-go");
    await page.waitForURL("**problem=1", { timeout: 15_000 });
    check(`${tag}: a page of Stripe that does not open is a sentence, and not a line of code`, /δεν άνοιξε/.test(await page.getByTestId("pay-note").innerText()));
    stripeDown = false;
    await page.goto(`${origin}/pay/success`, { waitUntil: "networkidle" });
    check(`${tag}: after it is paid`, /Η πληρωμή έγινε/.test(await page.locator("h1").innerText()));
    for (const gone of [OLD, "cancel"]) {
      await page.goto(`${origin}/pay/${gone}`, { waitUntil: "networkidle" });
      check(`${tag}: what is not sold says so (${gone === OLD ? "off sale" : "no product at all"})`, /δεν πωλείται πια/.test(await page.locator("h1").innerText()) && (await page.getByTestId("pay-go").count()) === 0);
    }
    await p.shot(`shop-${tag}-gone`);
    check(`${tag}: nothing broke on the pages`, p.errors.length === 0, p.errors.join(" | "));
    await p.context.close();
  }

  console.log("\n== the switch is closed ==");
  app.setFlags({ "ionexa-payments": "staff", "business-profile": "staff" });
  // The server keeps the answer about a switch for a while: a new one asks.
  const closed = await app.start("staff"), q = await app.open(closed, DESKTOP);
  await q.page.goto(`${closed}/b/fournos-pappas`, { waitUntil: "networkidle" });
  check("the card is the card that it was", (await q.page.getByTestId("business-card").count()) === 1 && (await q.page.getByTestId("card-shop").count()) === 0);
} finally {
  await app.close();
  outside.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
