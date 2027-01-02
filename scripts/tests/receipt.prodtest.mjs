/*
 * A RECEIPT BY PHOTOGRAPH, AND WHAT IS SAID BEFORE SOMETHING GOES OUT, IN THE BUILT APP (docs/MASTER.md,
 * Part 18 §5.3 and §5.8; the switches "receipt-photo" and "business-profile").
 *
 * Run: node scripts/tests/receipt.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/receipt.prodtest.mjs
 *
 * On a computer and on a phone: a photograph is read into fields and nothing is written; the person
 * puts one right and saves it, with the VAT and the tax number that it says; the same receipt again is asked about; one in dollars leaves the amount
 * to them; a photograph of something else says so. Then a post with other hours and another phone
 * than the profile's, and a site whose link cannot be asked about, which is not called dead.
 */
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const WORDS = JSON.parse(readFileSync("messages/el.json", "utf8")), T = WORDS.receipt, ME = MOCK_USER.id;
const PAPER = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="800"><rect width="500" height="800" fill="#fff"/><g font-family="monospace" font-size="34" fill="#222"><text x="60" y="100">ΔΕΗ Α.Ε.</text><text x="60" y="180">04/01/2026</text><text x="60" y="300">ΣΥΝΟΛΟ 84,30</text></g></svg>')).jpeg().toBuffer();
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), SET = "a0000000-0000-4000-8000-000000000021", SITE = "a0000000-0000-4000-8000-000000000022";
const day = (from, to) => [{ from, to }];
const fresh = () => ({
  finance_entries: [], work_versions: [], assistant_tasks: [], website_versions: [], user_documents: [], ai_presentations: [],
  business_profiles: [{ user_id: ME, card_slug: null, card_published: false, desk: {}, profile: { name: "Φούρνος", phone: "2310 555 123", timezone: "Europe/Athens", currency: "EUR", hours: [day("08:00", "16:00"), day("08:00", "16:00"), day("08:00", "16:00"), day("08:00", "16:00"), day("08:00", "16:00"), day("10:00", "14:00"), []], products: [] } }],
  generated_posts: [{ id: SET, user_id: ME, description: "Ωράριο", platforms: ["facebook"], status: "done", error: null, credits_charged: 3, created_at: `${yesterday}T10:00:00Z`, posts: { locale: "el", posts: [{ platform: "facebook", text: "Το Σάββατο 9:00 - 15:00 σας περιμένουμε. Τηλέφωνο 2310 999 888.", hashtags: [] }] } }],
  user_websites: [{ id: SITE, user_id: ME, name: "Ο φούρνος μου", status: "completed", html_content: '<!DOCTYPE html><html><body><p>Κυριακή 10:00 – 14:00</p><p>2310 555 123</p><a href="https://partner.invalid/page">Συνεργάτης</a></body></html>', pages: null, editing_started_at: null, created_at: `${yesterday}T10:00:00Z` }],
});
const store = fresh(), objects = new Map();
/** ΔΕΗ's own number, and two rates of VAT as a bill prints them. */
const BILL = { is_receipt: true, from: "ΔΕΗ Α.Ε.", day: yesterday, total: "84,30", currency: "EUR", what: "Ρεύμα", vat: ["3,20", "1,54"], tax_number: "EL 090000045" };
let reads = BILL;
const asked = [];
const app = await startStage({
  store,
  answer: (body) => { if (body.tool_choice?.name !== "receipt") return { text: "NONE" }; const last = body.messages.at(-1).content; asked.push(last.filter((b) => b.type === "image").length); return { tool: "receipt", input: reads }; },
  handle: ({ req, res, url, raw, json }) => {
    const at = url.pathname.match(/^\/storage\/v1\/object\/(sign\/|authenticated\/|public\/)?(ai-images|create-attachments)\/(.+)$/);
    if (!at || req.method === "OPTIONS") return false;
    const key = `${at[2]}/${decodeURIComponent(at[3])}`;
    if (at[1] === "sign/" && req.method === "POST") return json(200, { signedURL: `/object/sign/${key}?token=t` }), true;
    if (req.method === "POST" || req.method === "PUT") { objects.set(key, PAPER); return json(200, { Key: key, Id: key }), true; }
    if (!objects.has(key)) return json(404, { message: "not found" }), true;
    res.writeHead(200, { "Content-Type": "image/jpeg" });
    res.end(objects.get(key));
    return true;
  },
});

try {
  app.setFlags({ "receipt-photo": "staff", "finance-sales": "staff", "business-profile": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, said = page.getByTestId("receipt-said"), form = page.getByTestId("receipt-form");
    Object.assign(store, fresh()); asked.length = 0; reads = BILL;
    const take = () => page.getByTestId("receipt-file").setInputFiles({ name: "apodeixi.jpg", mimeType: "image/jpeg", buffer: PAPER }), value = (id) => page.getByTestId(id).inputValue();

    console.log(`\n== ${tag}: a receipt ==`);
    await page.goto(`${origin}/dashboard/finance`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    check("what one costs is said before it is taken, and the button is as big as a finger", /\d+ credits/.test(await page.getByTestId("receipt").innerText()) && (await page.getByTestId("receipt-take").boundingBox()).height >= 44);
    const settled = app.ledger.settled.length;
    await take();
    await form.waitFor({ timeout: 25_000 });
    check("read from one photograph, each thing in its own field, charged once", asked.join() === "1" && app.ledger.settled.length === settled + 1 && (await value("receipt-what")) === "Ρεύμα · ΔΕΗ Α.Ε." && (await value("receipt-amount")) === "84,30" && (await value("receipt-day")) === yesterday && (await page.getByTestId("receipt-expense").isChecked()), [asked, await value("receipt-what"), await value("receipt-amount")]);
    check("the VAT of both rates together, and the tax number with its first zero", (await value("receipt-vat")) === "4,74" && (await value("receipt-tax-number")) === "090000045" && (await page.getByTestId("receipt-tax-odd").count()) === 0);
    await page.getByTestId("receipt-tax-number").fill("090000046");
    check("one digit that is wrong is said, before it is written", (await page.getByTestId("receipt-tax-odd").innerText()) === T.taxNumberOdd);
    await page.getByTestId("receipt-tax-number").fill("090000045");
    check("nothing is in the books yet", store.finance_entries.length === 0);
    await page.getByTestId("receipt").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await p.shot(`receipt-${tag}`);
    await page.getByTestId("receipt-amount").fill("");
    await p.press("receipt-save");
    await said.waitFor({ timeout: 10_000 });
    check("with no amount it says so, and writes nothing", (await said.innerText()).includes(T.wrongAmount) && store.finance_entries.length === 0);
    await page.getByTestId("receipt-amount").fill("84,35");
    await page.getByTestId("receipt-vat").fill("84,35");
    await p.press("receipt-save");
    await until(async () => (await said.innerText().catch(() => "")).includes(T.wrongVat), 10_000);
    check("a VAT as large as the amount is said, and nothing is written", (await said.innerText()).includes(T.wrongVat) && store.finance_entries.length === 0);
    await page.getByTestId("receipt-vat").fill("4,74");
    await p.press("receipt-save");
    await until(() => store.finance_entries.length === 1, 10_000);
    const entry = store.finance_entries[0];
    check("saved as the person put it right, on the day of the receipt", entry?.amount === 84.35 && Number(entry.vat) === 4.74 && entry.tax_number === "090000045" && entry.type === "expense" && entry.description === "Ρεύμα · ΔΕΗ Α.Ε." && entry.occurred_at.startsWith(yesterday) && entry.user_id === ME && /84,35/.test(await said.innerText()), entry);
    reads = { ...reads, total: "84,35" };
    await take();
    await form.waitFor({ timeout: 25_000 });
    await p.press("receipt-save");
    await page.getByTestId("receipt-again").waitFor({ timeout: 10_000 });
    check("the same receipt again is asked about and not written", (await said.getAttribute("data-kind")) === "same" && store.finance_entries.length === 1);
    await p.press("receipt-again");
    check("and written when they say that it is another", Boolean(await until(() => store.finance_entries.length === 2, 10_000)));
    reads = { is_receipt: true, from: "Cloud Inc", day: "4/1", total: "20.00", currency: "USD", what: "Συνδρομή" };
    await take();
    await form.waitFor({ timeout: 25_000 });
    check("in dollars the amount is left to them, and what the paper says is shown; a day that was not clear is empty", (await value("receipt-amount")) === "" && /20/.test(await page.getByTestId("receipt-other").innerText()) && !/€/.test(await page.getByTestId("receipt-other").innerText().then((t) => t.split(".")[0])) && (await value("receipt-day")) === "", [await value("receipt-amount"), await value("receipt-day")]);
    await p.press("receipt-leave");
    reads = { is_receipt: false };
    await take();
    await until(async () => (await said.count()) > 0 && (await said.innerText()).includes(T.unread), 25_000);
    check("a photograph of something else says so", (await said.innerText()).includes(T.unread) && (await form.count()) === 0 && store.finance_entries.length === 2);

    console.log(`\n== ${tag}: before it goes out ==`);
    await page.goto(`${origin}/dashboard/posts?record=${SET}`, { waitUntil: "networkidle" });
    const apart = page.getByTestId("price-check-apart");
    await apart.first().waitFor({ timeout: 15_000 })
    const lines = (await apart.allInnerTexts()).join("\n");
    check("a post with other hours and another phone: both are said, beside the profile's", (await apart.count()) === 2 && /Σάββατο: εδώ 09:00–15:00, στο προφίλ σου 10:00–14:00/.test(lines) && /2310 999 888/.test(lines) && /2310 555 123/.test(lines), lines);
    check("there is no button for what it cannot correct", (await page.getByTestId("price-check-put").count()) === 0);
    await page.getByTestId("price-check").evaluate((e) => e.scrollIntoView({ block: "center" }));
    await p.shot(`before-${tag}`);
    const site = await page.evaluate((id) => fetch(`/api/business/prices?tool=site&id=${id}&all=1`).then((r) => r.json()), SITE);
    check("a site open on a day that the shop is closed; a link that cannot be asked about is not called dead", site.apart?.length === 1 && site.apart[0].what === "hours" && site.apart[0].day === 6 && site.apart[0].real.length === 0, site);
    check("nothing stands past the edge, and no error", (await p.sideways()) <= 1 && p.errors.length === 0, p.errors);

    app.setFlags({ "receipt-photo": "off", "finance-sales": "staff", "business-profile": "staff" });
    await page.goto(`${origin}/dashboard/finance`, { waitUntil: "networkidle" });
    check("with the switch closed Finances is as it was", (await page.getByTestId("receipt").count()) === 0 && (await page.getByTestId("finance-quick").count()) === 1 && (await page.evaluate(() => fetch("/api/finance/receipt", { method: "PUT", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.status))) === 404);
    app.setFlags({ "receipt-photo": "staff", "finance-sales": "staff", "business-profile": "staff" });
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
