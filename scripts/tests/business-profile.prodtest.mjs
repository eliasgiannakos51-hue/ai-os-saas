/*
 * «Η ΕΠΙΧΕΙΡΗΣΗ ΜΟΥ», IN THE BUILT APP
 * (docs/MASTER.md, Part 18 §5.1 to §5.3 and §5.8; the switch "business-profile").
 *
 * Run: node scripts/tests/business-profile.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/business-profile.prodtest.mjs
 *
 * On a computer and on a phone: a photograph of a menu is read and nothing of it is kept before the
 * person says so; a price changed by hand is shown where else it is written and corrected there; the
 * card has what was written, opens for a stranger at its own address, and stops when it is taken
 * back; and the Chat is told the prices. Then all of it with the switch closed.
 */
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { loadTs } from "./load-ts.mjs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const C = await loadTs("src/lib/business/calendar.ts"), P = await loadTs("src/lib/business/profile.ts");
const WORDS = JSON.parse(readFileSync("messages/el.json", "utf8")), T = WORDS.business, SOON = WORDS.dashboard.comingSoon.examples.business;
const MENU = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="700" height="500"><rect width="700" height="500" fill="#f4efe4"/><g font-family="serif" font-size="40" fill="#333"><text x="60" y="100">ΦΟΥΡΝΟΣ</text><text x="60" y="220">Καφές ...... 2,50</text><text x="60" y="300">Τυρόπιτα ... 2,00</text></g></svg>')).jpeg().toBuffer();
const LOGO = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><circle cx="150" cy="150" r="120" fill="#b5622b"/></svg>')).png().toBuffer();
const FOUND = { name: "Φούρνος της Γειτονιάς", kind: "Φούρνος", phone: "2310 555 123", currency: "EUR", products: [{ name: "Καφές", price: "2,50" }, { name: "Τυρόπιτα", price: "2,00", note: "με φέτα" }, { name: "Ουφ", price: null }] };
const asked = [];
const answer = (body) => {
  const last = body.messages?.at(-1)?.content;
  asked.push({ system: JSON.stringify(body.system ?? ""), tool: body.tool_choice?.name ?? null, images: Array.isArray(last) ? last.filter((b) => b.type === "image").length : 0, stream: body.stream === true });
  if (body.tool_choice?.name === "translations") { const m = JSON.parse(typeof last === "string" ? last : last.find((b) => b.type === "text").text); return { tool: "translations", input: { translations: m.pieces.map((s) => `${/nglish/.test(m.language) ? "EN" : "DE"} ${s}`) } }; }
  if (body.tool_choice?.name === "business") return { tool: "business", input: FOUND };
  return body.stream ? { text: "Ο καφές κάνει 2,80 €." } : { text: "[]" };
};
const SITE = "55555555-5555-4555-8555-555555555555", DOC = "66666666-6666-4666-8666-666666666666", OTHER = "77777777-7777-4777-8777-777777777777";
const PAGE = '<!DOCTYPE html><html><body><h1>Φούρνος</h1><ul><li><b>Καφές</b> <i>2,50 €</i></li><li>Τυρόπιτα 2,00 €</li></ul></body></html>';
const fresh = () => ({
  business_profiles: [], chat_memory: [], website_versions: [], work_versions: [], ai_presentations: [], generated_posts: [], chat_conversations: [], chat_messages: [],
  user_websites: [{ id: SITE, user_id: MOCK_USER.id, name: "Ο φούρνος μου", status: "completed", html_content: PAGE, pages: null, editing_started_at: null, created_at: "2026-12-20T10:00:00Z" }],
  user_documents: [
    { id: DOC, user_id: MOCK_USER.id, title: "Προσφορά στη Μαρία", content: { blocks: [{ type: "paragraph", text: "Καφές 2,50 € και ό,τι άλλο θέλετε" }] }, created_at: "2026-12-21T10:00:00Z", updated_at: "2026-12-21T10:00:00Z" },
    { id: OTHER, user_id: MOCK_USER.id, title: "Γράμμα", content: { blocks: [{ type: "paragraph", text: "Η Τυρόπιτα κάνει 2,00 €" }] }, created_at: "2026-12-22T10:00:00Z", updated_at: "2026-12-22T10:00:00Z" },
  ],
});
const store = fresh(), objects = new Map();
const app = await startStage({
  store, answer,
  defaults: { business_profiles: { card_slug: null, card_published: false }, chat_conversations: { title: null, pinned_at: null, project_id: null }, chat_messages: { attachments: null, provenance: null, rating: null } },
  handle: ({ req, res, url, raw, json }) => {
    const at = url.pathname.match(/^\/storage\/v1\/object\/(sign\/|authenticated\/|public\/)?(ai-images|create-attachments)\/(.+)$/);
    if (!at || req.method === "OPTIONS") return false;
    const key = `${at[2]}/${decodeURIComponent(at[3])}`;
    if (at[1] === "sign/" && req.method === "POST") return objects.has(key) ? (json(200, { signedURL: `/object/sign/${key}?token=t` }), true) : (json(400, { statusCode: "404", error: "not_found", message: "Object not found" }), true);
    if (req.method === "POST" || req.method === "PUT") { objects.set(key, /logo/.test(key) ? LOGO : MENU); return json(200, { Key: key, Id: key }), true; }
    if (!objects.has(key)) return json(404, { message: "not found" }), true;
    res.writeHead(200, { "Content-Type": /logo/.test(key) ? "image/png" : "image/jpeg" });
    res.end(objects.get(key));
    return true;
  },
});

try {
  app.setFlags({ "business-profile": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    Object.assign(store, fresh()); objects.clear(); asked.length = 0;
    const row = () => store.business_profiles[0], card = page.getByTestId("business-preview"), state = async (s) => Boolean(await until(async () => (await page.getByTestId("business-state").getAttribute("data-state")) === s, 10_000));
    const seeCard = async () => { if (device === PHONE) await p.press("business-see-card"); }, seeWrite = async () => { if (device === PHONE) await p.press("business-see-write"); };

    console.log(`\n== ${tag}: read from a photograph ==`);
    await page.goto(`${origin}/dashboard/my-business`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    check("empty, it asks for a photograph and says what reading one costs", /\d+ credits/.test(await page.getByTestId("business-read-price").innerText()) && (await page.getByTestId("business-publish").isDisabled()));
    await p.shot(`business-${tag}-start`);
    await page.getByTestId("composer-attach-input").setInputFiles([{ name: "μενού.jpg", mimeType: "image/jpeg", buffer: MENU }]);
    await p.press("business-read-files");
    await page.getByTestId("business-found").waitFor({ timeout: 25_000 });
    const rows = page.getByTestId("business-found-row");
    check("the model saw the picture, once, and it was charged", asked.filter((a) => a.tool === "business").length === 1 && asked.at(-1).images === 1 && app.ledger.settled.length >= 1, asked);
    check("each thing it found is shown, and none is kept yet", (await rows.count()) === 6 && !row() && /2,50/.test(await page.getByTestId("business-found").innerText()), await rows.allInnerTexts());
    await p.shot(`business-${tag}-found`);
    await p.press(rows.filter({ hasText: "Ουφ" }).locator("input"));
    await p.press("business-found-keep");
    check("kept, without the one that was unticked", (await state("saved")) && row()?.profile.products.map((x) => x.name).join() === "Καφές,Τυρόπιτα" && row().profile.name === FOUND.name && row().profile.products[0].price === 2.5, row());
    check("nothing disagrees with it yet", (await page.getByTestId("business-places").count()) === 0);

    console.log(`\n== ${tag}: a price changes ==`);
    const price = page.getByTestId("business-price").first();
    await price.fill("2,8");
    await price.press("Enter");
    check("it is written the way prices are, and saved by itself", (await price.inputValue()) === "2,80" && Boolean(await until(() => row().profile.products[0].price === 2.8, 8_000)), await price.inputValue());
    await page.getByTestId("business-places").waitFor({ timeout: 10_000 });
    const places = page.getByTestId("business-place");
    check("the site and the document that say the old one are shown, and the letter is not", (await places.count()) === 2 && /Ο φούρνος μου/.test(await page.getByTestId("business-places").innerText()) && !/Γράμμα/.test(await page.getByTestId("business-places").innerText()), await places.allInnerTexts());
    // Before the site goes out, its own page says it too, and looks at that one alone.
    const alone = await page.request.get(`${origin}/api/business/prices?tool=site&id=${SITE}`).then((r) => r.json()), none = await page.request.get(`${origin}/api/business/prices?tool=document&id=${OTHER}`).then((r) => r.json());
    check("asked about one piece, it answers for that one", alone.places.length === 1 && alone.places[0].wrong[0].name === "Καφές" && alone.currency === "EUR" && none.places.length === 0, [alone, none]);
    await page.getByTestId("business-places").scrollIntoViewIfNeeded();
    await p.shot(`business-${tag}-places`);
    const before = app.ledger.settled.length;
    await p.press("business-places-all");
    check("one press corrects both", Boolean(await until(async () => (await page.getByTestId("business-places").count()) === 0, 15_000)));
    check("only the digits changed in them", store.user_websites[0].html_content === PAGE.replace("2,50", "2,80") && JSON.stringify(store.user_documents.find((d) => d.id === DOC).content).includes("Καφές 2,80 € και ό,τι άλλο θέλετε"), store.user_websites[0].html_content);
    check("what each was is in its history, and nothing was charged", store.website_versions.length === 1 && store.work_versions.length === 1 && JSON.stringify(store.work_versions[0].content).includes("2,50") && app.ledger.settled.length === before, [store.website_versions.length, store.work_versions]);

    console.log(`\n== ${tag}: hours, a question, the look ==`);
    await p.press("business-hours-start");
    check("seven days, the week open", (await page.getByTestId("business-day").count()) === 7);
    await p.press("business-faq-add");
    await page.getByRole("textbox", { name: T.faq.q, exact: true }).last().fill("Έχετε πάρκινγκ;");
    await page.getByRole("textbox", { name: T.faq.a, exact: true }).last().fill("Ναι, τρεις θέσεις.");
    await page.getByTestId("business-logo-file").setInputFiles([{ name: "logo.png", mimeType: "image/png", buffer: LOGO }]);
    await page.getByTestId("business-logo").waitFor({ timeout: 10_000 });
    await p.press("business-colour-add");
    await page.locator('input[type="color"]').first().fill("#b5622b");
    await page.getByTestId("business-tone").fill("Ζεστά, σαν γείτονας");
    check("saved as it is written", Boolean(await until(() => row().profile.faq.length === 1 && row().profile.hours?.length === 7 && row().profile.colours[0] === "#b5622b" && row().profile.tone === "Ζεστά, σαν γείτονας", 8_000)), row().profile);
    await p.shot(`business-${tag}-write`);
    check("the page is as wide as the screen", (await p.sideways()) <= 0);
    await seeCard();
    const shown = await card.innerText();
    check("the card beside it has all of it, and not how it speaks", ["Φούρνος της Γειτονιάς", "2,80", "με φέτα", "Έχετε πάρκινγκ;", "2310 555 123"].every((w) => shown.includes(w)) && !shown.includes("σαν γείτονας"), shown);
    await p.shot(`business-${tag}-card`);

    console.log(`\n== ${tag}: the card, for a stranger ==`);
    await p.press("business-publish");
    await p.press("public-address-on");
    const link = page.getByTestId("public-address-link");
    await link.waitFor({ timeout: 10_000 });
    const url = (await link.innerText()).trim();
    check("its address is its name", url === `${origin}/b/fournos-tis-geitonias`, url);
    await p.shot(`business-${tag}-address`);
    const guest = await page.context().browser().newContext({ viewport: device.viewport, hasTouch: device.touch, isMobile: device.touch, locale: "el-GR" });
    await guest.addCookies([{ name: "NEXT_LOCALE", value: "el", url: origin }]);
    const visitor = await guest.newPage();
    const said = await visitor.goto(url, { waitUntil: "networkidle" });
    const words = await visitor.getByTestId("business-card").innerText();
    check("a stranger opens it: the prices, the hours, a call", said.status() === 200 && /2,80/.test(words) && (await visitor.getByTestId("card-open").count()) === 1 && (await visitor.locator('a[href="tel:2310555123"]').count()) === 1, words);
    const source = await visitor.content(), leaks = ["σαν γείτονας", "user_id", "card_slug", MOCK_USER.id].filter((w) => source.includes(w));
    check("nothing that is the owner's is in the page, and the logo is inside it", leaks.length === 0 && (await visitor.locator('header img[src^="data:image/webp"]').count()) === 1, [leaks, ...leaks.map((w) => source.slice(Math.max(0, source.indexOf(w) - 200), source.indexOf(w) + 60))]);
    check("light, and as wide as the screen", (await visitor.evaluate(() => getComputedStyle(document.querySelector('[data-testid="business-card"]')).backgroundColor)) === "rgb(255, 255, 255)" && (await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
    if (process.env.SHOT_DIR) await visitor.screenshot({ path: `${process.env.SHOT_DIR}/business-${tag}-public.png`, fullPage: true });
    await p.press("public-address-off"); await p.press("public-address-off");
    await page.getByTestId("public-address-on").waitFor({ timeout: 10_000 });
    check("taken back, it answers nobody", (await visitor.goto(url)).status() === 404);
    await p.press("public-address-on");
    await link.waitFor({ timeout: 10_000 });
    check("published again, the code on the window still works", (await link.innerText()).trim() === url && (await visitor.goto(url)).status() === 200);
    await guest.close();
    await page.keyboard.press("Escape");
    await seeWrite();

    console.log(`\n== ${tag}: for a traveller ==`);
    const paidBefore = app.ledger.settled.length, calls = asked.length;
    await p.press("business-language-en"); await p.press("business-language-de");
    check("it says how many phrases have no translation, and what they cost", Boolean(await until(async () => /\d/.test(await page.getByTestId("business-languages-state").innerText()) && /credit/.test(await page.getByTestId("business-translate").innerText()), 8_000)), await page.getByTestId("business-languages-state").innerText());
    await p.press("business-translate");
    await until(() => row().profile.other?.en?.["Καφές"] && row().profile.other?.de?.["Καφές"], 20_000);
    check("both languages, one charge, and kept", row().profile.other.en["Καφές"] === "EN Καφές" && row().profile.other.de["Τυρόπιτα"] === "DE Τυρόπιτα" && app.ledger.settled.length === paidBefore + 1 && asked.length === calls + 2 && /allergen/.test(asked.at(-1).system), [app.ledger.settled.length - paidBefore, row().profile.other]);
    await p.press(page.getByTestId("business-words-en").locator("summary"));
    await page.getByTestId("business-words-en").locator("textarea").nth((await page.getByTestId("business-words-en").locator("li span").allInnerTexts()).indexOf("Καφές")).fill("GR-coffee");
    check("a word its owner corrects is theirs", Boolean(await until(() => row().profile.other.en["Καφές"] === "GR-coffee", 8_000)));
    await p.shot(`business-${tag}-languages`);
    const abroad = await page.context().browser().newContext({ viewport: device.viewport, hasTouch: device.touch, isMobile: device.touch, locale: "en-US" }), traveller = await abroad.newPage();
    await traveller.goto(`${origin}/b/fournos-tis-geitonias`, { waitUntil: "networkidle" });
    const read = await traveller.getByTestId("business-card").innerText();
    check("a traveller reads it in their own language, with the same price", /GR-coffee/.test(read) && /€2\.80/.test(read) && !/Καφές/.test(read) && (await traveller.locator("main").getAttribute("lang")) === "en" && (await traveller.getByTestId("card-translated").count()) === 1 && /Fournos Tis Geitonias/.test(read), read);
    check("the page carries none of the other languages", !(await traveller.content()).includes("DE Τυρόπιτα"));
    if (process.env.SHOT_DIR) await traveller.screenshot({ path: `${process.env.SHOT_DIR}/business-${tag}-abroad.png`, fullPage: true });
    await abroad.close();
    const papers = store.user_documents.length;
    await p.press("business-sign");
    await page.waitForURL(/\/dashboard\/documents\?record=/, { timeout: 20_000 });
    const sign = String(store.user_documents.at(-1)?.content?.html ?? "");
    check("the sign: a document with the prices in the three languages", store.user_documents.length === papers + 1 && /GR-coffee/.test(sign) && /DE Τυρόπιτα/.test(sign) && /<h2>English<\/h2>/.test(sign) && (sign.match(/<table>/g) ?? []).length === 3, sign.slice(0, 900));
    store.user_documents.pop();
    await page.goto(`${origin}/dashboard/my-business`, { waitUntil: "networkidle" });

    console.log(`\n== ${tag}: a day that is coming ==`);
    // Whatever today is, the answer is the calendar's: the line is there when a day is near, and gone once it is answered.
    const coming = C.nextDay(P.localNow(new Date(), "Europe/Athens").date, [], row().profile.closed);
    await page.goto(`${origin}/dashboard/my-business`, { waitUntil: "networkidle" });
    const line = page.getByTestId("coming-day");
    check("it is said only in the days before one", (await line.count()) === (coming ? 1 : 0), coming);
    if (coming) {
      check("by its name", (await line.innerText()).includes(WORDS.business.day.names[coming.key]), await line.innerText());
      await p.shot(`business-${tag}-day`);
      await page.goto(`${origin}/dashboard/posts`, { waitUntil: "networkidle" });
      check("and it is the first example of Posts", (await page.locator("main").innerText()).includes(WORDS.business.day.names[coming.key]));
      await page.goto(`${origin}/dashboard/my-business`, { waitUntil: "networkidle" });
      await p.press((await page.getByTestId("coming-day-closed").count()) ? "coming-day-closed" : "coming-day-no");
      check("answered, it is written down and not asked again", Boolean(await until(() => row().profile.answered.includes(`${coming.key}-${coming.date}`), 8_000)) && Boolean(await until(async () => (await line.count()) === 0, 5_000)), row().profile.answered);
    }

    console.log(`\n== ${tag}: the Chat knows ==`);
    const reply = page.getByTestId("business-make").nth(4);
    await p.press(reply);
    await page.waitForURL(/\/dashboard\/chat\?ask=/, { timeout: 20_000 });
    await page.waitForLoadState("networkidle");
    const field = page.locator("form textarea").last();
    check("«a customer asked» opens the Chat with the sentence waiting, and sends nothing", Boolean(await until(async () => (await field.inputValue()).startsWith(T.make.reply.ask.trim().slice(0, 30)), 8_000)) && asked.filter((a) => a.stream).length === 0, await field.inputValue());
    await p.say("Πόσο κάνει ο καφές;");
    await page.getByTestId("answer-copy").last().waitFor({ timeout: 20_000 });
    const told = asked.filter((a) => a.stream).at(-1).system;
    check("the model was told the price, the question and the tone", /Καφές — 2\.80 EUR/.test(told) && /Έχετε πάρκινγκ;/.test(told) && /σαν γείτονας/.test(told) && /Never change a price/.test(told), told.slice(-1500));
    check("no error on any page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== with the switch closed ==");
  app.setFlags({ "business-profile": "off" });
  const off = await app.start("staff"), p = await app.open(off, DESKTOP);
  // The dashboard has begun to answer before the page says that it is not there, so what is looked for is the page and not the number.
  await p.page.goto(`${off}/dashboard/my-business`, { waitUntil: "networkidle" });
  const there = await p.page.getByTestId("business-state").count(), card = (await p.page.goto(`${off}/b/fournos-tis-geitonias`)).status();
  await p.page.goto(`${off}/dashboard/my-business`, { waitUntil: "networkidle" });
  check("the card is not there, and the page says «soon» as any tile that is closed", there === 0 && card === 404 && (await p.page.locator("main").innerText()).includes(SOON.a), [there, card]);
  asked.length = 0;
  await p.page.goto(`${off}/dashboard/chat`, { waitUntil: "networkidle" });
  await p.say("Πόσο κάνει ο καφές;");
  await p.page.getByTestId("answer-copy").last().waitFor({ timeout: 20_000 });
  check("and no tool is told anything", !/Καφές — /.test(asked.filter((a) => a.stream).at(-1).system));
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
