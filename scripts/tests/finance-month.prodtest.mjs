/*
 * THE MONTH IN FINANCES, IN THE BUILT APP (docs/QUEUE.md FS47.2, FS47.3 and FS47.5; the switch "finance-month").
 *
 * Run: node scripts/tests/finance-month.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/finance-month.prodtest.mjs
 *
 * On a computer and on a phone: what came in, what went out and for what, what changed; a category put right,
 * which the same words follow; the month before; the Excel file, opened. Then payments as Stripe delivers
 * them, signed: one that was paid, the same again, one not paid yet, one in dollars and a renewal.
 */
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).financeMonth, ME = MOCK_USER.id, WEBHOOK = "whsec_stand_in";
const id = (n) => `f0000000-0000-4000-8000-0000000000${n}`;
const noon = (back, day) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() - back, day, 12).toISOString(); };
// The first of the month, so that the walk is the same on any day of it.
const line = (n, description, type, amount, back = 0) => ({ id: id(n), user_id: ME, description, type, amount, occurred_at: noon(back, 1), created_at: noon(back, 1), updated_at: noon(back, 1), counterparty: null, import_id: null, category: null, source_ref: null });
const fresh = () => ({
  finance_entries: [line(11, "Πώληση τούρτας", "income", 1250.5), line(12, "Ενοίκιο μαγαζιού", "expense", 600), { ...line(13, "ΔΕΗ", "expense", 142.3), vat: 8.05, tax_number: "090000045" }, line(14, "Αγορά από Νίκο", "expense", 80), line(15, "αγορά από νίκο", "expense", 20), line(21, "Ενοίκιο μαγαζιού", "expense", 600, 1), line(22, "ΔΕΗ", "expense", 90, 1), line(23, "Πώληση", "income", 900, 1)],
  payments_products: [{ id: id(90), user_id: ME, name: "Σεμινάριο ζαχαροπλαστικής", price_cents: 4000, currency: "eur" }], payments_transactions: [],
});
const store = fresh();
const app = await startStage({ store, answer: () => ({ text: "NONE" }), env: { STRIPE_SECRET_KEY: "sk_test_stand_in", STRIPE_WEBHOOK_SECRET: WEBHOOK } });
const euro = (s) => s.replace(/\s/g, " ");

try {
  app.setFlags({ "finance-month": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, card = page.getByTestId("finance-month"), text = async (k) => euro(await page.getByTestId(k).innerText());
    Object.assign(store, fresh()); app.setFlags({ "finance-month": "staff" });
    console.log(`\n== ${tag}: the month ==`);
    await page.goto(`${origin}/dashboard/finance`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await page.getByTestId("month-income").waitFor({ timeout: 15_000 });
    check("in, out and what is left, in euro as they are written here", (await text("month-income")) === "1.250,50 €" && (await text("month-expense")) === "842,30 €" && (await text("month-left")) === "408,20 €", [await text("month-income"), await text("month-expense"), await text("month-left")]);
    const shares = () => page.getByTestId("month-share").evaluateAll((all) => all.map((e) => e.dataset.category));
    check("for what, the largest first", JSON.stringify(await shares()) === JSON.stringify(["sales", "rent", "utilities", "other"]), await shares());
    const changes = euro(await page.getByTestId("month-changes").innerText());
    check("what changed since the month before, in words", changes.includes(`${T.names.sales}: 350,50 € περισσότερα`) && changes.includes(`${T.names.utilities}: 52,30 € περισσότερα`) && !changes.includes(T.names.rent), changes);
    check("taxes are the accountant's", (await card.innerText()).includes(T.tax));
    check("the VAT that the receipts say, added, and no word on what is owed", euro(await text("month-vat-expense")).replace(/\s+/g, " ").trim() === `${T.vatExpense} 8,05 €` && (await page.getByTestId("month-vat-income").count()) === 0, await text("month-vat-expense"));
    await card.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await p.shot(`finance-month-${tag}`);
    check("as wide as the screen, and as big as a finger", (await p.sideways()) <= 0 && (await page.getByTestId("month-previous").boundingBox()).height >= 44 && (await page.getByTestId("month-excel").boundingBox()).height >= 44);

    console.log(`\n== ${tag}: a category put right ==`);
    await p.press(page.getByTestId("month-entries").locator("summary"));
    const nikos = page.getByLabel(T.categoryOf.replace("{what}", "Αγορά από Νίκο"), { exact: true });
    await nikos.selectOption("goods");
    await until(() => store.finance_entries[3].category === "goods", 8_000);
    check("written on that entry, and the same words follow it with nothing written on them", store.finance_entries[3].category === "goods" && Boolean(await until(async () => (await shares()).includes("goods") && !(await shares()).includes("other"), 8_000)) && store.finance_entries[4].category === null, await shares());
    check("a receipt's entry says its VAT and who issued it", euro((await page.getByTestId("month-entry").allInnerTexts()).join("\n")).includes("ΦΠΑ 8,05 € · ΑΦΜ 090000045"));
    await nikos.scrollIntoViewIfNeeded();
    await p.shot(`finance-month-entries-${tag}`);
    check("still as wide as the screen", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: the file ==`);
    const href = await page.getByTestId("month-excel").getAttribute("href"), got = await page.context().request.get(`${origin}${href}`), at = join(mkdtempSync(join(tmpdir(), "month-")), "m.xlsx");
    writeFileSync(at, await got.body());
    const read = JSON.parse(execFileSync("python3", ["-I", "-c", "import json,sys,zipfile,re\nz=zipfile.ZipFile(sys.argv[1])\nx=lambda n:z.read(n).decode()\nprint(json.dumps([x('xl/workbook.xml'),x('xl/worksheets/sheet1.xml'),x('xl/worksheets/sheet2.xml'),''.join(x(n) for n in z.namelist() if 'sharedStrings' in n)]))", at], { encoding: "utf8" }));
    check("an Excel file of this month: a summary of formulas, already worked out, and every entry", got.status() === 200 && /\.xlsx/.test(got.headers()["content-disposition"]) && read[0].includes(T.file.summary) && read[0].includes(T.file.entries) && read[1].includes("SUMIFS(") && read[1].includes("1250.5") && read[1].includes("408.2") && (read[2] + read[3]).includes("Ενοίκιο μαγαζιού") && (read[2] + read[3]).includes("090000045") && read[2].includes("8.05"), [got.status(), read[1].slice(900, 1900)]);

    console.log(`\n== ${tag}: another month ==`);
    check("no month after this one", await page.getByTestId("month-next").isDisabled());
    await p.press("month-previous");
    check("the month before it", Boolean(await until(async () => (await text("month-income").catch(() => "")) === "900,00 €", 8_000)) && (await text("month-expense")) === "690,00 €");
    await p.press("month-previous");
    check("one with nothing says so", Boolean(await until(async () => (await page.getByTestId("month-empty").count()) === 1, 8_000)) && (await page.getByTestId("month-empty").innerText()) === T.empty);

    console.log(`\n== ${tag}: a sale ==`);
    const sign = (type, object) => { const payload = JSON.stringify({ id: `evt_${Math.random()}`, object: "event", type, data: { object } }), t = Math.floor(Date.now() / 1000); return fetch(`${origin}/api/webhooks/stripe`, { method: "POST", headers: { "stripe-signature": `t=${t},v1=${createHmac("sha256", WEBHOOK).update(`${t}.${payload}`).digest("hex")}` }, body: payload }); };
    const ours = { platform: "ionexa_payments", ionexa_user_id: ME, ionexa_account_id: id(91), ionexa_product_id: id(90) }, session = (over = {}) => ({ id: `cs_${tag}`, object: "checkout.session", mode: "payment", payment_status: "paid", payment_intent: "pi_1", amount_total: 4000, currency: "eur", metadata: ours, customer_details: { email: "a@example.com", name: "Άννα" }, ...over });
    const auto = () => store.finance_entries.filter((e) => e.source_ref).map((e) => [e.type, e.amount, e.category, e.source_ref.split(":").slice(2).join()]);
    const waiting = await sign("checkout.session.completed", session({ payment_status: "unpaid" }));
    check("a payment still on its way is no sale", waiting.status === 200 && store.payments_transactions.length === 0 && auto().length === 0, [waiting.status, await waiting.text()]);
    await sign("checkout.session.completed", session());
    await until(() => auto().length === 2, 8_000);
    check("a payment that was paid writes itself: what came in, and what was kept of it", JSON.stringify(auto()) === JSON.stringify([["income", 40, "sales", ""], ["expense", 1, "services", "fee"]]) && store.finance_entries.some((e) => e.source_ref && /: Σεμινάριο ζαχαροπλαστικής$/.test(e.description)), store.finance_entries.slice(-2));
    await sign("checkout.session.completed", session());
    check("the same one again is not a second sale", store.payments_transactions.length === 1 && auto().length === 2);
    await sign("checkout.session.completed", session({ id: `cs_usd_${tag}`, currency: "usd" }));
    check("one in dollars stays in Payments and is not called euro", store.payments_transactions.length === 2 && auto().length === 2);
    const renewal = { id: `in_${tag}`, object: "invoice", billing_reason: "subscription_cycle", amount_paid: 1900, currency: "eur", parent: { type: "subscription_details", subscription_details: { subscription: "sub_c", metadata: ours } } };
    await sign("invoice.paid", renewal); await sign("invoice.paid", { ...renewal, id: `in_first_${tag}`, billing_reason: "subscription_create" });
    await until(() => auto().length === 4, 8_000);
    check("a subscription's next month is a sale, and its first is the checkout's", store.payments_transactions.length === 3 && auto().length === 4 && auto()[2][1] === 19, auto());
    await page.reload({ waitUntil: "networkidle" });
    check("and the month knows them", Boolean(await until(async () => (await text("month-income").catch(() => "")) === "1.309,50 €", 10_000)), await text("month-income").catch(() => ""));

    app.setFlags({ "finance-month": "off" });
    await page.goto(`${origin}/dashboard/finance`, { waitUntil: "networkidle" });
    await sign("checkout.session.completed", session({ id: `cs_off_${tag}` }));
    await page.waitForTimeout(600);
    check("closed, it is not there, and nothing writes itself", (await card.count()) === 0 && auto().length === 4 && store.payments_transactions.length === 4);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
