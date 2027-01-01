/*
 * A SCANNED PDF, READ, IN THE BUILT APP (docs/QUEUE.md 3.3; the switch "read-scan").
 *
 * Run: node scripts/tests/read-scan.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/read-scan.prodtest.mjs
 *
 * With a PDF made here of seven photographed pages and no word in it, which the app's own reader refuses. On a computer and on a
 * phone: counted and priced, read three pages at a time from pictures that hold what the pages hold, a line that is lost in
 * the middle, the rest after it, and a file that is asked about like any other. Then the switch closed.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { loadTs } from "./load-ts.mjs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).readScan, ME = MOCK_USER.id, FILE = "a0000000-0000-4000-8000-000000000051", PATH = `${ME}/scan.pdf`, at = new Date().toISOString(), TOTAL = 7;
/** Seven pages, each a photograph: its own shade, so that a picture that reaches the model can be told apart from another. */
const shade = (n) => 120 + n * 15;
const scan = await PDFDocument.create();
for (let n = 1; n <= TOTAL; n++) {
  const words = `<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="1754"><rect width="1240" height="1754" fill="rgb(${shade(n)},${shade(n)},${shade(n)})"/><text x="120" y="240" font-size="64" font-family="DejaVu Sans, sans-serif">ΤΙΜΟΛΟΓΙΟ ${n}</text><text x="120" y="360" font-size="40" font-family="DejaVu Sans, sans-serif">Σύνολο ${n}00,50 €</text></svg>`;
  const picture = await scan.embedJpg(await sharp(Buffer.from(words)).jpeg({ quality: 85 }).toBuffer());
  scan.addPage([595, 842]).drawImage(picture, { x: 0, y: 0, width: 595, height: 842 });
}
const PDF = Buffer.from(await scan.save());
const { extractText } = await loadTs("src/lib/files/extract.ts");
let why = "";
try { extractText(PDF, "pdf"); } catch (err) { why = err.message; }
check("the app's own reader finds no word in it", /no text layer/.test(why), why);

const fresh = () => ({ user_files: [{ id: FILE, user_id: ME, filename: "Τιμολόγια.pdf", file_type: "pdf", size_bytes: PDF.length, storage_path: PATH, extracted_text: null, page_count: null, char_count: 0, processing_status: "failed", error: why, uploaded_at: at }], file_collections: [], file_collection_items: [], data_analyses: [] });
const store = fresh(), asked = [];
let lost = false;
const pagesIn = (body) => body.messages[0].content.filter((b) => b.type === "text").map((b) => Number(b.text.match(/Page (\d+):/)?.[1]));
const app = await startStage({
  store,
  handle: ({ req, res, url, json }) => {
    if (/^\/storage\/v1\/object\/sign\/user-files\//.test(url.pathname) && req.method === "POST") return json(200, { signedURL: `/object/sign/user-files/${PATH}?token=t` }), true;
    if (!/^\/storage\/v1\/object\//.test(url.pathname) || req.method !== "GET") return false;
    res.writeHead(200, { "Content-Type": "application/pdf" }); res.end(PDF); return true;
  },
  answer: (body) => {
    if (!(body.tools ?? []).some((t) => t.name === "write_pages")) return { text: "NONE" };
    asked.push(body);
    // Every time while it lasts: one failure alone is asked again by the router, and nobody hears of it.
    if (lost && pagesIn(body).includes(4)) return { error: 529 };
    return { tool: "write_pages", input: { pages: pagesIn(body).map((page) => ({ page, text: `ΤΙΜΟΛΟΓΙΟ ${page}\n\nΣύνολο ${page === 2 ? "[…]" : `${page}00,50 €`}` })) } };
  },
});

try {
  app.setFlags({ "read-scan": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, row = () => store.user_files[0];
    Object.assign(store, fresh()); app.setFlags({ "read-scan": "staff" }); asked.length = 0; lost = true;
    console.log(`\n== ${tag}: counted, and priced ==`);
    await page.goto(`${origin}/dashboard/data-analysis?record=${FILE}`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    const reader = page.locator('[data-testid="scan-reader"]:visible').first();
    // The server remembers a switch for a while: it was closed at the end of the walk before this one.
    await until(async () => { if (await reader.isVisible().catch(() => false)) return true; await page.goto(`${origin}/dashboard/data-analysis?record=${FILE}`, { waitUntil: "networkidle" }); await page.waitForTimeout(600); return reader.isVisible(); }, 90_000);
    await p.shot(`read-scan-start-${tag}`);
    await reader.waitFor({ timeout: 15_000 });
    const settled = app.ledger.settled.length;
    await p.press("scan-open");
    await page.locator('[data-testid="scan-pages"]:visible').first().waitFor({ timeout: 40_000 });
    check("seven pages, a price, and nothing charged", /7 σελίδες/.test(await reader.innerText()) && /credits/.test(await reader.innerText()) && app.ledger.settled.length === settled && asked.length === 0, await reader.innerText());
    await p.shot(`read-scan-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: read ==`);
    await p.press("scan-read");
    await page.locator('[data-testid="scan-said"]:visible').first().waitFor({ timeout: 90_000 });
    check("a line that is lost stops it, keeps what was read, and says so", (await reader.getByTestId("scan-said").innerText()) === T.failed && /3 από 7/.test(await reader.innerText()) && (row().extracted_text.match(/\[\[PAGE /g) ?? []).length === 3 && row().processing_status === "ready" && /first 3 pages/.test(row().error), row());
    check("three pages were charged, and the ones that were lost were not", app.ledger.settled.length === settled + 1);
    const pictures = asked[0].messages[0].content.filter((b) => b.type === "image").map((b) => Buffer.from(b.source.data, "base64")), seen = await Promise.all(pictures.map(async (b) => ({ size: await sharp(b).metadata(), light: (await sharp(b).extract({ left: 20, top: 20, width: 40, height: 40 }).raw().toBuffer())[0] })));
    check("what the model was shown are the pages themselves, large enough to read", pictures.length === 3 && seen.every((s, i) => s.size.height === 1_600 && Math.abs(s.light - shade(i + 1)) < 8), seen.map((s) => [s.size.width, s.size.height, s.light]));
    if (process.env.SHOT_DIR) { mkdirSync(process.env.SHOT_DIR, { recursive: true }); writeFileSync(`${process.env.SHOT_DIR}/read-scan-page.jpg`, pictures[1]); }
    lost = false;
    await p.press("scan-read");
    await until(() => (row().extracted_text.match(/\[\[PAGE /g) ?? []).length === 7, 90_000);
    check("the rest from where it stopped, in order, and the file is whole", JSON.stringify([...row().extracted_text.matchAll(/\[\[PAGE (\d+)/g)].map((m) => Number(m[1]))) === "[1,2,3,4,5,6,7]" && row().error === null && row().page_count === 7 && app.ledger.settled.length === settled + 3, [row().error, app.ledger.settled.length - settled]);
    await until(async () => (await page.locator('[data-testid="scan-reader"]:visible').count()) === 0, 15_000);
    check("and it is a file like any other, chosen to be asked about", (await page.locator('[data-testid="scan-reader"]:visible').count()) === 0 && (await page.locator('[data-testid="files-shell-list"] input[type="checkbox"]:visible').first().isChecked()));
    await p.shot(`read-scan-done-${tag}`);

    Object.assign(store, fresh()); app.setFlags({ "read-scan": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/data-analysis?record=${FILE}`, { waitUntil: "networkidle" }); return (await page.getByTestId("scan-reader").count()) === 0; }, 90_000);
    const closed = await page.evaluate(async (f) => (await fetch(`/api/files/${f}/scan`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, FILE);
    check("with the switch closed it is a file that could not be read", (await page.getByTestId("scan-reader").count()) === 0 && closed === 404);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, String(err?.stack ?? err).slice(0, 1200));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
