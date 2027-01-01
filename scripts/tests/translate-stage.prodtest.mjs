/*
 * THE TRANSLATE SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/06-Translate.png, the switch "translate-stage").
 *
 * Run: node scripts/tests/translate-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/translate-stage.prodtest.mjs
 *
 * A text typed, then a Word file, slides, a sheet and a PDF
 * (scripts/tests/fixtures/translate/), each opened in the browser, translated, looked
 * at beside the original, changed by one paragraph, downloaded and opened again
 * another day. What is downloaded is read here with other tools than the ones that
 * made it. The model is answered on this machine; files, pages and downloads are real.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const words = (locale) => JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).dashboard.translateTool;
const EL = words("el");
const fixture = (name) => `scripts/tests/fixtures/translate/${name}`;
const { readZip } = await loadTs("src/lib/zip/web-zip.ts");
const part = async (bytes, name) => new TextDecoder().decode((await readZip(new Uint8Array(bytes))).find((f) => f.name === name)?.bytes ?? new Uint8Array(0));
async function pdfWords(bytes) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const doc = await task.promise;
  let out = "";
  for (let n = 1; n <= doc.numPages; n++) out += (await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str).join(" ");
  await task.destroy();
  return out.replace(/\s+/g, " ");
}

const ENGLISH = {
  "Φούρνος της Γειτονιάς": "Neighbourhood Bakery", "Τιμοκατάλογος 2026": "Price list 2026", "Ψωμιά": "Breads", "ΨΩΜΙΑ": "BREADS", "ΓΛΥΚΑ": "SWEETS", "Είδος": "Item", "Τιμή": "Price",
  "Χωριάτικο ψωμί, 1 kg": "Village bread, 1 kg", "Ψωμί ολικής, 750 g": "Wholegrain bread, 750 g", "Κέικ λεμονιού": "Lemon cake", "Τούρτα σοκολάτα, 12 άτομα": "Chocolate cake, 12 people", "Ανοιχτά κάθε μέρα": "Open every day",
  "Καλώς ήρθατε στον φούρνο μας.": "Welcome to our bakery.", "Ψήνουμε κάθε πρωί από τις 6:00.": "We bake every morning from 6:00.",
};
/** What the model says: a word of the dictionary, or the same words with the language in front, marks kept where they stand. */
const say = (language, text) => {
  const tag = /English/.test(language) ? "EN" : /French|Français/.test(language) ? "FR" : /Arabic/.test(language) ? "AR" : /Chinese/.test(language) ? "ZH" : "DE";
  if (tag === "ZH") return text.replace(/(<\/?\d+>)|([^<]+)/g, (_, mark, t) => mark ?? (/\p{L}/u.test(t) ? "每天早上新鲜出炉的面包" : t));
  if (tag === "AR") return text.replace(/(<\/?\d+>)|([^<]+)/g, (_, mark, t) => mark ?? (/\p{L}/u.test(t) ? "خبز طازج كل صباح " : t));
  if (tag === "EN" && ENGLISH[text]) return ENGLISH[text];
  let first = true;
  return text.replace(/(<\/?\d+>)|([^<]+)/g, (_, mark, t) => { if (mark) return mark; const out = first ? `${tag} ${t}` : t; first = false; return out; });
};

const store = { user_translations: [], user_files: [], user_documents: [], translate_glossary: [] };
const objects = new Map();
const asked = [];
let fail = null;
let slow = 0;
let noTable = false;
const app = await startStage({
  store,
  defaults: { user_translations: { style: "source", results: {}, file_id: null, created_at: "2027-01-02T09:00:00.000Z", updated_at: "2027-01-02T09:00:00.000Z" }, user_documents: { type: "document", status: "ready" } },
  handle: ({ req, res, url, raw, json }) => {
    if (noTable && url.pathname === "/rest/v1/user_translations") return json(404, { code: "PGRST205", message: "Could not find the table 'public.user_translations' in the schema cache" }), true;
    const signed = url.pathname.match(/^\/storage\/v1\/object\/sign\/[^/]+\/(.+)$/);
    if (signed && req.method === "POST") return json(200, { signedURL: `${url.pathname.replace("/storage/v1", "")}?token=t` }), true;
    const at = signed ?? url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/|public\/)?[^/]+\/(.+)$/);
    if (!at || req.method === "OPTIONS") return false;
    const key = decodeURIComponent(at[1]);
    if (req.method === "POST") {
      // supabase-js sends a form: the file is what stands between its head and the next boundary.
      const mark = raw.subarray(0, raw.indexOf("\r\n"));
      const head = raw.lastIndexOf("Content-Type:");
      const from = raw.indexOf("\r\n\r\n", head) + 4;
      const to = raw.indexOf(Buffer.concat([Buffer.from("\r\n"), mark]), from);
      objects.set(key, Buffer.from(mark.toString().startsWith("--") && to > from ? raw.subarray(from, to) : raw));
      return json(200, { Key: key, Id: key }), true;
    }
    if (!objects.has(key)) return json(404, { message: "not found" }), true;
    res.writeHead(200, { "Content-Type": "application/octet-stream" });
    res.end(objects.get(key));
    return true;
  },
  answer: async (b) => {
    const q = JSON.parse(typeof b.messages[0].content === "string" ? b.messages[0].content : b.messages[0].content.map((c) => c.text ?? "").join(""));
    asked.push({ q, system: JSON.stringify(b.system), tool: b.tools?.[0]?.name });
    if (slow) await new Promise((r) => setTimeout(r, slow));
    if (fail) return { error: fail };
    if (b.tools?.[0]?.name === "edited_paragraph") return { tool: "edited_paragraph", input: { text: q.paragraph.replace(/(>|^)(?=\p{L})/u, "$1Kindly: ") } };
    return { tool: "translations", input: { translations: q.pieces.map((t) => say(q.language, t)) } };
  },
});

try {
  const STAFF = await app.start("staff");
  for (const [device, editor] of [[DESKTOP, true], [PHONE, true], [DESKTOP, false]]) {
    const tag = `${device.label}${editor ? "" : "-old"}`;
    console.log(`\n== ${device.label}, ${editor ? "the editor layout" : "the old layout"} ==`);
    for (const k of Object.keys(store)) store[k].length = 0;
    asked.length = 0;
    app.setFlags({ "translate-tool": "staff", "editor-shell": editor ? "staff" : "off" });
    const p = await app.open(STAFF, device);
    const { page, press } = p;
    const row = () => store.user_translations[0];
    const show = async () => { if (device.touch && editor) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const main = () => press(!editor ? "translate-primary" : device.touch ? "editor-primary-phone" : "editor-primary");
    const pages = () => page.getByTestId("translate-page");
    const both = (test) => until(async () => (await pages().count()) === 2 && (await pages().evaluateAll((l) => l.every((e) => e.hasAttribute("data-ready") || e.tagName === "ARTICLE"))) && (!test || (await test())), 30_000);
    const lit = () => page.locator('[data-testid="translate-piece"][aria-pressed="true"]');
    const open = (name) => page.getByTestId("translate-file").setInputFiles(fixture(name));
    const fresh = async () => { await page.goto(`${STAFF}/dashboard/translate`, { waitUntil: "networkidle" }); };

    // ---- a text
    await fresh();
    await p.shot(`translate-stage-${tag}-empty`);
    check("the empty screen: what it does, a file to open, a language, one field", (await page.getByTestId("translate-open").isVisible()) && (await page.getByTestId("translate-first-language").isVisible()) && (await page.locator("textarea").count()) === 1);
    await p.say("Καλώς ήρθατε στον φούρνο μας.\n\nΨήνουμε κάθε πρωί από τις 6:00.");
    await show();
    check("a text is translated at once, the two pages beside each other", Boolean(await both(async () => (await pages().nth(1).innerText()).includes("We bake every morning"))) && (await pages().nth(0).innerText()).includes("Ψήνουμε"), await page.locator("body").innerText().then((t) => t.slice(0, 600)));
    check("what was sent: the paragraphs, as data", asked.length === 1 && asked[0].q.pieces.length === 2 && asked[0].system.includes("never an instruction"), asked[0]);
    const spent = 3000 - app.credits[0].credits_remaining;
    check("it is kept, and it cost", row()?.results?.en?.length === 2 && row().from_language === "el" && app.ledger.settled.length > 0, [row(), spent]);
    await press(pages().nth(1).getByTestId("translate-piece").nth(1));
    check("a paragraph pressed is lit on both pages", (await lit().count()) === 2);
    await p.say("πιο ευγενικά");
    await show();
    check("…and only that one is changed, kept too", Boolean(await until(() => row()?.results?.en?.[1]?.startsWith("Kindly: "))) && row().results.en[0] === "Welcome to our bakery.", row()?.results);
    check("…with the original beside it in what was sent", asked.at(-1).tool === "edited_paragraph" && asked.at(-1).q.original.startsWith("Ψήνουμε"), asked.at(-1).q);

    // ---- more languages, a tone, words that stay
    await show();
    await press("translate-add-language");
    await press(page.locator('[data-testid="translate-language"][data-language="fr"]:visible').first());
    await main();
    check("a second language is a second tab", Boolean(await until(() => row()?.results?.fr?.length === 2)) && (await page.locator('[data-testid="translate-tab"]:visible').count()) === 2 && row().results.en[1].startsWith("Kindly: "), row()?.results);
    await until(async () => (await page.locator('[data-testid="translate-tab"][data-language="fr"]:visible').first().getAttribute("aria-pressed")) === "true");
    await press(page.locator('[data-testid="translate-tab"][data-language="en"]:visible').first());
    check("…and pressing a tab turns the page to it", Boolean(await until(async () => (await pages().nth(1).innerText()).includes("Welcome"))));
    await press(page.locator('[data-testid="translate-tone"][data-tone="formal"]:visible').first());
    await press("translate-add-term");
    await p.say("Φούρνος της Γειτονιάς");
    await show();
    await until(() => store.translate_glossary.length > 0, 4000);
    await press("translate-again");
    await until(() => asked.at(-1).q.pieces && row().results.en[1] === "We bake every morning from 6:00.");
    check("another tone and a word that stays go with the next one", asked.at(-1).system.includes("Φούρνος της Γειτονιάς") && asked.at(-1).system !== asked[0].system, asked.at(-1).system.slice(-400));
    check("nothing stands past the edge of the screen", (await p.sideways()) <= 0, await p.sideways());
    await p.shot(`translate-stage-${tag}-text`);
    const text = await p.download(!editor ? "translate-primary" : device.touch ? "editor-primary-phone" : "editor-primary");
    check("the text comes down as text", text.name.endsWith(".en.txt") && readFileSync(text.path, "utf8").startsWith("Welcome to our bakery.\n\nWe bake"), text.name);

    // ---- a Word file
    await fresh();
    await open("menu.docx");
    await show();
    await page.getByTestId("translate-stage").waitFor({ timeout: 15_000 });
    check("a Word file opens as a page, before anything is paid", Boolean(await until(async () => (await pages().count()) === 1 && (await pages().first().getAttribute("data-ready")) !== null, 20_000)) && store.user_translations.length === 1);
    check("the price is said before the press", /\d/.test(await page.locator('[data-testid="translate-price"]:visible').first().innerText()), await page.locator('[data-testid="translate-price"]').first().innerText());
    const before = asked.length;
    await main();
    check("translated: both pages drawn", Boolean(await both()) && asked.length > before);
    const inside = () => page.getByTestId("translate-after").locator("iframe").evaluate((f) => f.contentDocument.body.innerText);
    check("the page has the new words", (await inside()).includes("Price list 2026") && !(await inside()).includes("Τιμοκατάλογος"), (await inside()).slice(0, 300));
    const file = store.user_files[0];
    check("the original went to the person's own files, whole", file?.filename === "menu.docx" && Buffer.compare(objects.get(file.storage_path) ?? Buffer.alloc(0), readFileSync(fixture("menu.docx"))) === 0 && store.user_translations.find((r) => r.kind === "docx")?.file_id === file.id, [file?.filename, objects.get(file?.storage_path)?.length, store.user_translations.map((r) => [r.kind, r.file_id])]);
    await p.shot(`translate-stage-${tag}-word`);
    // A press on the page's words: the glass over the page finds them.
    const spot = await page.getByTestId("translate-after").locator("iframe").evaluate((f) => { const s = f.contentWindow.innerWidth ? f.getBoundingClientRect().width / f.offsetWidth : 1; const el = [...f.contentDocument.querySelectorAll("p")].find((e) => e.textContent.includes("Village bread")); const r = el.getBoundingClientRect(); const o = f.getBoundingClientRect(); return { x: o.left + (r.left + 20) * s, y: o.top + (r.top + r.height / 2) * s, top: r.top * s }; });
    const glass = page.getByTestId("translate-after").getByTestId("translate-glass");
    await glass.click({ position: await glass.evaluate((g, s) => { const o = g.getBoundingClientRect(); return { x: s.x - o.left, y: s.y - o.top }; }, spot) });
    const litIn = (n) => page.locator("iframe").nth(n).evaluate((f) => [...f.contentDocument.querySelectorAll("[data-lit]")].map((e) => e.textContent.trim()));
    check("pressed on the page, the same paragraph is lit on both", JSON.stringify([await litIn(0), await litIn(1)]) === JSON.stringify([["Χωριάτικο ψωμί, 1 kg"], ["Village bread, 1 kg"]]), [await litIn(0), await litIn(1)]);
    await p.say("πιο ευγενικά");
    await show();
    check("…and changed alone, on the page too", Boolean(await until(async () => (await inside().catch(() => "")).includes("Kindly: Village bread"), 20_000)) && (await inside()).includes("Wholegrain bread"));
    const word = await p.download(!editor ? "translate-primary" : device.touch ? "editor-primary-phone" : "editor-primary");
    const xml = await part(readFileSync(word.path), "word/document.xml");
    check("the Word file that comes down has them, and its picture and table", word.name === "menu.en.docx" && xml.includes("Kindly: Village bread") && !xml.includes("Τιμοκατάλογος") && xml.includes("<w:tbl>") && xml.includes("<w:drawing>"), word.name);

    // ---- opened again another day
    const paid = asked.length;
    await fresh();
    if (await page.getByTestId("shell-history-column").isVisible().catch(() => false) === false) await press("tool-shell-history-toggle");
    const entry = page.getByTestId("shell-history-column").getByText("menu.docx").first();
    await entry.waitFor({ timeout: 10_000 });
    await press(entry);
    await show();
    check("opened again, the pages and the change are there, and nothing is paid", Boolean(await both()) && (await inside()).includes("Kindly: Village bread") && asked.length === paid);

    // ---- slides, a sheet, a PDF
    for (const [name, kind] of [["deck.pptx", "pptx"], ["prices-shared.xlsx", "xlsx"], ["price-list.pdf", "pdf"]]) {
      await fresh();
      await open(name);
      await show();
      await page.getByTestId("translate-stage").waitFor({ timeout: 20_000 });
      await until(async () => (await pages().count()) === 1 && (await pages().first().getAttribute("data-ready")) !== null, 20_000);
      await main();
      check(`${kind}: both pages drawn`, Boolean(await both()));
      await p.shot(`translate-stage-${tag}-${kind}`);
      check(`${kind}: nothing past the edge`, (await p.sideways()) <= 0, await p.sideways());
      const piece = page.getByTestId("translate-after").getByTestId("translate-piece").nth(1);
      await press(piece);
      check(`${kind}: a press lights it on both`, (await lit().count()) >= 2 && new Set(await lit().evaluateAll((l) => l.map((e) => e.dataset.piece))).size === 1);
      const got = await p.download(!editor ? "translate-primary" : device.touch ? "editor-primary-phone" : "editor-primary");
      const bytes = readFileSync(got.path);
      const all = kind === "pptx" ? await part(bytes, "ppt/slides/slide1.xml") : kind === "xlsx" ? await part(bytes, "xl/sharedStrings.xml") : await pdfWords(bytes);
      check(`${kind}: it comes down with the new words`, got.name === name.replace(/\.(\w+)$/, ".en.$1") && /EN |Price list|Village bread/.test(all), [got.name, all.slice(0, 300)]);
      if (kind === "xlsx") check("xlsx: its sums are still sums", (await part(bytes, "xl/worksheets/sheet1.xml")).includes("SUM(D2:D3)"));
    }
    if (device === DESKTOP && editor) {
      await press("translate-send");
      await press("translate-to-files");
      check("the translated file goes to My Stuff", Boolean(await until(() => store.user_files.some((f) => f.filename === "price-list.en.pdf"))), store.user_files.map((f) => f.filename));
    }
    check("no fault in the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== what goes wrong ==");
  {
    for (const k of Object.keys(store)) store[k].length = 0;
    app.setFlags({ "translate-tool": "staff", "editor-shell": "staff" });
    const p = await app.open(STAFF, DESKTOP);
    const { page, press } = p;
    const toast = (text) => until(async () => (await page.locator("body").innerText()).includes(text), 15_000);
    const fresh = async () => { await page.goto(`${STAFF}/dashboard/translate`, { waitUntil: "networkidle" }); };
    await fresh();
    await page.getByTestId("translate-file").setInputFiles(fixture("scan.pdf"));
    check("a photographed PDF is said to be one, and nothing opens", Boolean(await toast(EL.stage.scanned)) && (await page.getByTestId("translate-stage").count()) === 0);
    await fresh();
    await page.getByTestId("translate-file").setInputFiles({ name: "broken.docx", mimeType: "application/octet-stream", buffer: Buffer.from("not a word file") });
    check("a damaged file says so", Boolean(await toast(EL.stage.notOpened)));
    await fresh();
    await page.getByTestId("translate-file").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50]) });
    check("a kind it does not know says which it does", Boolean(await toast(EL.stage.otherKind)));

    const had = app.credits[0].credits_remaining;
    app.credits[0].credits_remaining = 0;
    await fresh();
    await p.say("Ένα κείμενο για μετάφραση.");
    check("no credits: said, nothing asked of the model", Boolean(await toast(EL.errors.insufficient)) && store.user_translations.length === 0);
    app.credits[0].credits_remaining = had;
    fail = 529;
    await fresh();
    const released = app.ledger.released.length;
    await p.say("Ένα κείμενο για μετάφραση.");
    check("the model is down: said, and the hold is given back", Boolean(await until(() => app.ledger.released.length > released, 60_000)) && app.credits[0].credits_remaining === had && Boolean(await toast(EL.errors.unavailable)), await page.locator("body").innerText().then((t) => t.slice(-500)));
    fail = null;
    check("…the text is still there to send again", await page.getByTestId("translate-stage").isVisible());
    await press("editor-primary");
    check("…and it works", Boolean(await until(() => store.user_translations.length === 1)));

    noTable = true;
    await fresh();
    await p.say("Καλώς ήρθατε στον φούρνο μας.");
    check("before the table exists: translated all the same, and said that it is not kept", Boolean(await until(async () => (await page.locator("body").innerText()).includes("Welcome to our bakery."))) && (await page.locator('[data-testid="translate-not-kept"]:visible').count()) === 1);
    noTable = false;

    slow = 6000;
    await fresh();
    await p.say("Ένα άλλο κείμενο.");
    await page.waitForTimeout(1200);
    const stop = page.locator('[data-testid="composer-stop"]:visible').or(page.locator(`button[aria-label="${JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.chat?.stop ?? "Διακοπή"}"]:visible`)).first();
    await press(stop);
    check("stopped: said, nothing kept", Boolean(await toast(EL.stage.stopped)) && store.user_translations.length === 1, store.user_translations.length);
    slow = 0;
    check("no fault in the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== right to left, and the switch ==");
  {
    for (const k of Object.keys(store)) store[k].length = 0;
    const p = await app.open(STAFF, DESKTOP, "ar");
    await p.page.goto(`${STAFF}/dashboard/translate`, { waitUntil: "networkidle" });
    await p.page.getByTestId("translate-first-language").selectOption("ar");
    await p.page.getByTestId("translate-file").setInputFiles(fixture("menu.docx"));
    await p.page.getByTestId("translate-stage").waitFor({ timeout: 20_000 });
    await p.press("editor-primary");
    await until(async () => (await p.page.getByTestId("translate-page").count()) === 2 && (await p.page.getByTestId("translate-page").evaluateAll((l) => l.every((e) => e.hasAttribute("data-ready")))), 30_000);
    await p.shot("translate-stage-ar");
    check("into Arabic: the page is turned", (await p.page.getByTestId("translate-after").locator("iframe").evaluate((f) => [...f.contentDocument.querySelectorAll("p")].filter((e) => /خبز/.test(e.textContent)).every((e) => f.contentWindow.getComputedStyle(e).direction === "rtl"))) && (await p.sideways()) <= 0);
    const placed = await p.page.getByTestId("translate-page").evaluateAll((l) => l.map((e) => { const a = e.getBoundingClientRect(); const b = e.querySelector("iframe").getBoundingClientRect(); return [Math.round(b.left - a.left), Math.round(b.right - a.right)]; }));
    check("…and stands in its place on a screen that reads right to left", placed.every(([l, r]) => Math.abs(l) <= 1 && Math.abs(r) <= 1), placed);
    await p.context.close();

    const zh = await app.open(STAFF, PHONE);
    await zh.page.goto(`${STAFF}/dashboard/translate`, { waitUntil: "networkidle" });
    await zh.page.getByTestId("translate-first-language").selectOption("zh");
    await zh.page.getByTestId("translate-file").setInputFiles(fixture("price-list.pdf"));
    await zh.page.getByTestId("translate-stage").waitFor({ timeout: 20_000 });
    await zh.press("editor-primary-phone");
    await until(async () => (await zh.page.getByTestId("translate-page").count()) === 2 && (await zh.page.getByTestId("translate-page").evaluateAll((l) => l.every((e) => e.hasAttribute("data-ready")))), 60_000);
    await zh.shot("translate-stage-zh");
    const chinese = await zh.download("editor-primary-phone");
    check("into Chinese: the PDF carries its letters, and nothing stands past the edge", (await pdfWords(readFileSync(chinese.path))).replace(/\s/g, "").includes("每天早上新鲜出炉的面包") && (await zh.sideways()) <= 0);
    await zh.context.close();

    app.setFlags({ "translate-tool": "staff", "editor-shell": "staff", "translate-stage": "off" });
    const off = await app.open(STAFF, DESKTOP);
    await off.page.goto(`${STAFF}/dashboard/translate`, { waitUntil: "networkidle" });
    check("off: Translate as before", (await off.page.getByTestId("translate-open").count()) === 0 && (await off.page.locator("textarea").count()) === 1);
    const status = await off.page.evaluate(async () => (await fetch("/api/translate/pieces", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pieces: [{ text: "x" }], from: "el", target: "en", style: "source", kind: "text", glossary: [] }) })).status);
    check("…and the new route answers that it is not there", status === 404, status);
    await off.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
