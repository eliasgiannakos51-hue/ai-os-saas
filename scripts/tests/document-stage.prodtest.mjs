/*
 * THE DOCUMENT PAGE THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/11-Document.png, the switch "document-stage").
 *
 * Run: node scripts/tests/document-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/document-stage.prodtest.mjs
 *
 * On a computer and on a phone: a document written from a description, with a
 * table; typed on where it stands and read back from the stored row; every
 * button of the bar; the missing facts listed and jumped to; one part changed
 * by words and the rest kept letter for letter; an earlier version brought back
 * and that undone too; a page pasted from the web; a picture; and the Word file
 * and the PDF carrying the table, the picture and the words.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { DESKTOP, PHONE, MOCK_USER, scorer, startStage, until } from "./lib/stage-app.mjs";
import { loadTs } from "./load-ts.mjs";

const JSZip = createRequire(import.meta.url)("jszip");
const { extractPdfText } = await loadTs("src/lib/files/pdf.ts");
const { check, done } = scorer();
const store = { user_documents: [], work_versions: [] };
const files = new Map();
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const OFFER = { title: "Προσφορά catering", blocks: [
  { kind: "paragraph", text: "Προς: κα Ελένη Κ." },
  { kind: "heading", level: 1, text: "1. Τι περιλαμβάνει" },
  { kind: "list", items: ["Μίνι τυροπιτάκια", "Κουλουράκια"] },
  { kind: "heading", level: 1, text: "2. Τιμή" },
  { kind: "table", rows: [["Περιγραφή", "Άτομα", "Ανά άτομο"], ["Μπουφές", "120", "[τιμή ανά άτομο]"], ["Παράδοση", "—", "Δωρεάν"]] },
  { kind: "heading", level: 1, text: "3. Όροι" },
  { kind: "paragraph", text: "Προκαταβολή 30% έως [ημερομηνία]." },
] };

const app = await startStage({
  store,
  handle: ({ req, res, url, raw, json }) => {
    // supabase-js removes by list: DELETE /object/<bucket> with { prefixes }.
    if (req.method === "DELETE" && url.pathname === "/storage/v1/object/create-attachments") {
      for (const path of JSON.parse(raw.toString() || "{}").prefixes ?? []) files.delete(path);
      return json(200, []), true;
    }
    const at = url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/)?create-attachments\/(.+)$/);
    if (!at) return false;
    const path = decodeURIComponent(at[1]);
    if (req.method === "POST") {
      // supabase-js sends a form; the picture is the part that starts with the PNG mark.
      const from = raw.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      files.set(path, from >= 0 ? PNG : raw);
      return json(200, { Key: path }), true;
    }
    if (!files.has(path)) return json(404, { message: "not found" }), true;
    res.writeHead(200, { "Content-Type": "image/png" });
    res.end(files.get(path));
    return true;
  },
  answer: (body) => {
    const words = JSON.stringify(body.messages);
    if (words.includes("Rewrite ONLY blocks")) return { tool: "write_document", input: { title: "x", blocks: [{ kind: "heading", level: 1, text: "2. Τιμή" }, { kind: "table", rows: [["Περιγραφή", "Σύνολο"], ["Μπουφές", "1.800 €"]] }, { kind: "paragraph", text: "Με ΦΠΑ." }] } };
    if (words.includes("Apply the change asked for")) return { tool: "write_document", input: { title: "Πιο επίσημη προσφορά", blocks: [{ kind: "heading", level: 1, text: "Επίσημο" }, { kind: "image", image: 1 }] } };
    return { tool: "write_document", input: OFFER };
  },
});
const row = () => store.user_documents[store.user_documents.length - 1];
const kept = () => String(row()?.content?.html ?? "");
/** Puts the caret at the end of the first element of the page with these words. */
const caret = (page, words) => page.evaluate((w) => {
  const el = [...document.querySelectorAll('[data-testid="doc-words"] :is(p, li, td, th, h1, h2)')].find((e) => e.textContent.includes(w));
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  document.querySelector('[data-testid="doc-words"]').focus();
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(range);
}, words);
const select = (page, words) => page.evaluate((w) => {
  const walk = document.createTreeWalker(document.querySelector('[data-testid="doc-words"]'), NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const at = n.textContent.indexOf(w);
    if (at < 0) continue;
    const r = document.createRange();
    r.setStart(n, at);
    r.setEnd(n, at + w.length);
    document.querySelector('[data-testid="doc-words"]').focus();
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    return true;
  }
  return false;
}, words);

try {
  const STAFF = await app.start("staff");
  for (const [device, editor] of [[DESKTOP, true], [PHONE, true], [DESKTOP, false]]) {
    console.log(`\n== ${device.label}, ${editor ? "the editor layout" : "the old layout"} ==`);
    store.user_documents.length = 0;
    store.work_versions.length = 0;
    app.setFlags({ "editor-shell": editor ? "staff" : "off" });
    const p = await app.open(STAFF, device);
    const { page, press } = p;
    const words = page.getByTestId("doc-words");
    await page.goto(`${STAFF}/dashboard/documents`, { waitUntil: "networkidle" });
    await p.say("Προσφορά για catering σε γάμο 120 ατόμων");
    await words.waitFor({ timeout: 30_000 });
    check("the model is offered tables, and told not to invent", JSON.stringify(app.model.at(-1)?.tools).includes('"table"') && /\bnot invent\b/.test(JSON.stringify(app.model.at(-1)?.system)));
    check("a document with a table is on the page and in the account", (await words.locator("table tr").count()) === 3 && (await words.locator("th").count()) === 3 && /<table>/.test(kept()));
    check("nothing stands past the side of the screen", (await p.sideways()) <= 0);
    check("the two missing facts are listed", (await page.getByTestId("doc-gap").allInnerTexts()).join("|") === "τιμή ανά άτομο|ημερομηνία", await page.getByTestId("doc-gap").allInnerTexts());
    await p.shot(`document-stage-${device.label}-${editor ? "editor" : "old"}`);

    // ---- typed on where it stands
    await press(page.getByTestId("doc-gap").first());
    await page.keyboard.type("15 €");
    check("a press on one selects it, and typing fills it", (await words.locator("table").innerText()).includes("15 €") && (await page.getByTestId("doc-gap").count()) === 1);
    check("...kept a moment later, the document's language and kind with it", Boolean(await until(() => kept().includes("<td>15 €</td>") && row().content.locale === "el" && row().content.source === "written")), row()?.content);
    check("...and the screen says so", Boolean(await until(async () => (await page.getByTestId("doc-saved").getAttribute("data-state")) === "saved")));
    check("what it was before is kept as a version", store.work_versions.length === 1 && store.work_versions[0].content.html.includes("[τιμή ανά άτομο]"));
    await page.getByTestId("doc-title").fill("Προσφορά γάμου");
    check("the title is typed over too", Boolean(await until(() => row().title === "Προσφορά γάμου")));

    // ---- the bar
    await select(page, "Προκαταβολή");
    await press("doc-bold");
    await press("doc-underline");
    check("bold and underline", Boolean(await until(() => /<(b|strong)><u>Προκαταβολή<\/u><\/\1>|<u><(b|strong)>Προκαταβολή<\/\2><\/u>/.test(kept()))), kept());
    check("the bar shows what the words are", (await page.getByTestId("doc-bold").getAttribute("aria-pressed")) === "true");
    await select(page, "ελένη".toUpperCase()).catch(() => false);
    await select(page, "Ελένη");
    await press("doc-link");
    await page.getByTestId("doc-link-address").fill("example.com/eleni");
    await press("doc-link-put");
    check("a link, made whole", Boolean(await until(() => kept().includes('<a href="https://example.com/eleni">Ελένη</a>'))), kept().slice(0, 200));
    await caret(page, "Προς:");
    await press("doc-h2");
    check("a paragraph becomes a heading", Boolean(await until(() => /<h2>Προς:/.test(kept()))));
    await press("doc-h2");
    check("...and a paragraph again", Boolean(await until(() => /<p>Προς:/.test(kept()))));
    await caret(page, "Προς:");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Ένα");
    await press("doc-list");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Δύο");
    check("a list, typed on", Boolean(await until(() => /<ul><li>Ένα<\/li><li>Δύο<\/li><\/ul>/.test(kept().replace(/<br>/g, "")))), kept().slice(0, 300));
    await press("doc-numbers");
    check("...and with numbers", Boolean(await until(() => /<ol>/.test(kept()))));
    await caret(page, "Παράδοση");
    await press("doc-row");
    await page.keyboard.type("Στήσιμο");
    await press("doc-column");
    check("a table grows a row and a column", Boolean(await until(() => /Στήσιμο/.test(kept()) && (kept().match(/<tr>/g) ?? []).length === 4 && (kept().match(/<th>/g) ?? []).length === 4)), kept());
    await press("doc-dropColumn");
    await press("doc-dropRow");
    check("...and loses them", Boolean(await until(() => (kept().match(/<tr>/g) ?? []).length === 3 && (kept().match(/<th>/g) ?? []).length === 3)), kept());
    await press("doc-undo");
    check("undo brings the row back", Boolean(await until(() => (kept().match(/<tr>/g) ?? []).length === 4)));
    await caret(page, "Προκαταβολή");
    await press("doc-table");
    check("a new table goes in after the paragraph", Boolean(await until(() => (kept().match(/<table>/g) ?? []).length === 2)));
    await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
    check("...and Ctrl+Z takes it out", Boolean(await until(() => (kept().match(/<table>/g) ?? []).length === 1)));

    // ---- a picture, and a page from the web
    await caret(page, "Προκαταβολή");
    await page.getByTestId("doc-picture-file").setInputFiles({ name: "φούρνος.png", mimeType: "image/png", buffer: PNG });
    check("a picture goes in, kept by its path and not by an address that expires", Boolean(await until(() => new RegExp(`<img[^>]*data-file="${MOCK_USER.id}/`).test(kept()))), kept().slice(-300));
    check("...and is drawn", Boolean(await until(() => words.locator("img").evaluate((i) => i.complete && i.naturalWidth > 0))));
    await caret(page, "Προκαταβολή");
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/html", '<style>.x{color:red}</style><h2 onclick="alert(1)" class="x">Από τον ιστό</h2><p style="color:red">Λέξεις <script>window.bad=1</script></p><ul><li>Σημείο</li></ul>');
      data.setData("text/plain", "Από τον ιστό");
      document.querySelector('[data-testid="doc-words"]').dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    check("a page pasted from the web brings its words and none of its code", Boolean(await until(() => /Από τον ιστό/.test(kept()) && /<li>Σημείο/.test(kept()))) && !/onclick|style=|script|class=/.test(kept()) && (await page.evaluate(() => window.bad)) === undefined, kept().slice(-500));

    // ---- one part, by words
    await press(words.locator("h1", { hasText: "Τιμή" }));
    await page.getByTestId("doc-part").waitFor();
    const heading = await words.locator("h1", { hasText: "Τιμή" }).boundingBox();
    const table = await words.locator("table").first().boundingBox();
    const outline = await page.getByTestId("doc-part").boundingBox();
    check("a press picks the heading and everything under it", outline.y < heading.y && outline.y + outline.height > table.y + table.height, { outline, heading, table });
    await p.shot(`document-part-${device.label}-${editor ? "editor" : "old"}`);
    const rest = (html) => html.replace(/<h1>2\. Τιμή<\/h1>.*?(?=<h1>3\.)/s, "");
    const before = rest(kept());
    const versions = store.work_versions.length;
    const paid = app.ledger.settled.length;
    await p.say("βάλε σύνολο με ΦΠΑ");
    await until(() => kept().includes("1.800 €"), 20_000);
    check("only that part changed; the rest is the same letter for letter", kept().includes("1.800 €") && kept().includes("Με ΦΠΑ.") && rest(kept()) === before, rest(kept()).slice(0, 200));
    check("it was paid for once, and nothing done by hand was", app.ledger.settled.length === paid + 1);
    check("the new words are on the page", (await words.innerText()).includes("1.800 €"));
    check("the version before it says what was asked", store.work_versions.length === versions + 1 && store.work_versions.at(-1).note === "βάλε σύνολο με ΦΠΑ");

    // ---- back, and back again
    if (device.touch) await press(page.getByTestId("editor-switch-result"));
    await press("versions");
    await page.getByTestId("version").first().waitFor();
    check("the versions are listed, newest first, with what was asked", (await page.getByTestId("version").first().innerText()).includes("βάλε σύνολο με ΦΠΑ"));
    await press(page.getByTestId("version").first());
    check("a press goes back to it", Boolean(await until(() => !kept().includes("1.800 €"))) && !(await words.innerText()).includes("1.800 €"));
    await press("versions");
    await press(page.getByTestId("version").first());
    check("...and what was there is itself a version to go back to", Boolean(await until(() => kept().includes("1.800 €"))) && Boolean(await until(async () => (await words.innerText()).includes("1.800 €"))));

    // ---- the files
    const word = await JSZip.loadAsync(readFileSync((await p.download(page.locator('[data-testid="document-docx"]:visible, button:visible:has-text("Word")').first())).path));
    const xml = await word.file("word/document.xml").async("string");
    check("Word has the table, the picture, the underline and the words", /<w:tbl>/.test(xml) && xml.includes("1.800 €") && /<w:u w:val="single"\/>/.test(xml) && /r:embed="rImage1"/.test(xml) && Boolean(word.file("word/media/image1.png")));
    await press(page.locator('button:visible:has-text("PDF")').first());
    const pdf = readFileSync((await p.download(page.getByRole("dialog").getByRole("button").last())).path);
    const text = extractPdfText(pdf).pages.map((x) => x.text).join("").replace(/\s+/g, "");
    check("the PDF has the table's cells and the words", pdf.subarray(0, 4).toString() === "%PDF" && text.includes("1.800€") && text.includes("Απότονιστό"), text.slice(0, 300));
    await page.keyboard.press("Escape");

    // ---- the whole of it, and a page of one's own
    if (await page.locator('[aria-label*="Ολόκληρο"], [data-testid="chosen-clear"]').count()) await page.locator('[aria-label*="Ολόκληρο"], [data-testid="chosen-clear"]').first().click().catch(() => {});
    check("no page threw", p.errors.length === 0, p.errors.slice(0, 3));
    await p.context.close();

    const q = await app.open(STAFF, device);
    await q.page.goto(`${STAFF}/dashboard/documents`, { waitUntil: "networkidle" });
    const docs = store.user_documents.length;
    await q.press("document-blank");
    await q.page.getByTestId("doc-words").waitFor();
    await q.page.getByTestId("doc-words").click();
    await q.page.keyboard.type("Πρώτη γραμμή");
    check("a blank page is made and typed on, with no credits", Boolean(await until(() => store.user_documents.length === docs + 1 && kept() === "<p>Πρώτη γραμμή</p>")) && app.ledger.settled.length === paid + 1, kept());
    // ---- deleted from the list, with what only it pointed at
    q.page.on("dialog", (d) => void d.accept());
    const old = store.user_documents.find((d) => String(d.content.html).includes("<img"));
    check("a document with a picture is in the list", Boolean(old) && files.size > 0 && store.work_versions.some((v) => v.item_id === old.id));
    if (!(await q.page.locator('[data-testid="tool-shell-history-toggle"]:visible').count())) await q.press("tool-shell-back");
    await q.press("tool-shell-history-toggle");
    await q.press(q.page.locator("[data-row]").filter({ hasText: old.title }).getByTestId("shell-history-delete").first());
    check("deleted, its versions and its picture go with it, and the others stay", Boolean(await until(() => !store.user_documents.includes(old) && !store.work_versions.some((v) => v.item_id === old.id) && files.size === 0)) && store.user_documents.length === docs, [store.user_documents.length, files.size]);
    check("no page threw there either", q.errors.length === 0, q.errors.slice(0, 3));
    await q.context.close();
  }

  console.log("\n== around it ==");
  {
    const { context, page } = await app.open(STAFF);
    const id = row().id;
    const edit = async (data) => { const r = await page.request.post(`${STAFF}/api/documents/${id}/edit`, { data: { instruction: "πιο σύντομα", ...data } }); return [r.status(), (await r.json()).code ?? null]; };
    const asked = app.model.length;
    check("a part past the end is refused before the model is asked", JSON.stringify(await edit({ from: 0, to: 99 })) === '[400,"bad_block"]' && app.model.length === asked);
    const picture = async (path) => (await page.request.get(`${STAFF}/api/documents/image?path=${encodeURIComponent(path)}`)).status();
    check("another person's picture is not there, nor a path that climbs", (await picture("00000000-0000-4000-8000-000000000002/x.png")) === 404 && (await picture(`${MOCK_USER.id}/../x.png`)) === 404);
    const versions = async (query) => { const r = await page.request.get(`${STAFF}/api/versions?${query}`); return [r.status(), await r.json()]; };
    check("versions of a tool there is not are refused", (await versions(`tool=secrets&id=${id}`))[0] === 400);
    app.setFlags({ "document-stage": "off", "editor-shell": "off" });
    await page.goto(`${STAFF}/dashboard/documents?record=${id}`, { waitUntil: "networkidle" });
    check("with the switch off the page is the one of before", (await page.getByTestId("doc-words").count()) === 0 && (await page.getByTestId("doc-box").count()) >= 1);
    await context.close();
  }
} catch (err) {
  check("the run completed", false, String(err?.stack ?? err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
