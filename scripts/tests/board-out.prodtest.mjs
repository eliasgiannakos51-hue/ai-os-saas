/*
 * A BOARD GOES OUT, IN THE BUILT APP (docs/QUEUE.md WB50.4 and WB50.5; the switch "board-out").
 *
 * Run: node scripts/tests/board-out.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/board-out.prodtest.mjs
 *
 * On a computer and on a phone: a board opened at its own address, its PDF saved and opened, the presentation
 * it becomes, and on the phone two fingers that make it larger. Then My Stuff, where boards and dashboards are.
 */
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const W = JSON.parse(readFileSync("messages/el.json", "utf8")), T = W.boardOut, ME = MOCK_USER.id;
const id = (n) => `e1000000-0000-4000-8000-0000000000${n}`, BOARD = id(10), EMPTY = id(11), DASH = id(12);
const box = (key, text, x, y, kind = "rect") => ({ id: key, kind, x, y, w: 200, h: 84, text, tone: 1 }), arrow = (from, to, text = "") => ({ id: `${from}-${to}`, kind: "arrow", x: 0, y: 0, w: 20, h: 20, text, tone: 0, from, to });
const at = new Date().toISOString(), row = (key, kind, title, content) => ({ id: key, user_id: ME, kind, title, content, created_at: at, updated_at: at });
const fresh = () => ({
  user_canvases: [
    row(BOARD, "whiteboard", "Ροή παραγγελίας", { title: "Ροή παραγγελίας", items: [box("a", "Παραγγελία πελάτη", 0, 0), box("q", "Υπάρχει απόθεμα;", 0, 180, "diamond"), box("y", "Στείλε το σήμερα", -160, 380), box("n", "Παράγγειλε στον προμηθευτή", 160, 380), arrow("a", "q"), arrow("q", "y", "Ναι"), arrow("q", "n", "Όχι")] }),
    row(EMPTY, "whiteboard", "Κενός", { title: "Κενός", items: [box("a", "", 0, 0)] }),
    row(DASH, "dashboard", "Έξοδα μαγαζιού", { dashboard: { title: "Έξοδα μαγαζιού", tiles: [] }, table: null, tableCut: false }),
  ],
  ai_presentations: [],
});
const store = fresh();
const app = await startStage({ store, answer: () => ({ text: "NONE" }) });

try {
  const on = { "whiteboard-tool": "staff", "dashboards-tool": "staff", "board-out": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, canvas = page.getByTestId("whiteboard-canvas"), sent = page.getByTestId("whiteboard-sent");
    Object.assign(store, fresh()); app.setFlags(on);
    console.log(`\n== ${tag}: the page to print ==`);
    await page.goto(`${origin}/dashboard/whiteboard?record=${BOARD}`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await canvas.waitFor({ timeout: 15_000 });
    check("a board opens at its own address", (await canvas.innerHTML()).includes("Παραγγελία πελάτη"));
    await p.shot(`board-out-${tag}`);
    check("everything in the bar is as wide as the screen and as big as a finger", (await p.sideways()) <= 0 && (await page.getByTestId("whiteboard-pdf").boundingBox()).height >= 40 && (await page.getByTestId("whiteboard-slides").boundingBox()).x + (await page.getByTestId("whiteboard-slides").boundingBox()).width <= device.viewport.width, await page.getByTestId("whiteboard-slides").boundingBox());
    const [file] = await Promise.all([page.waitForEvent("download", { timeout: 15_000 }), p.press("whiteboard-pdf")]), bytes = readFileSync(await file.path()), pdf = await PDFDocument.load(bytes);
    check("a PDF named after the board, one page that opens", file.suggestedFilename() === "Ροή παραγγελίας.pdf" && pdf.getPageCount() === 1 && pdf.getTitle() === "Ροή παραγγελίας", [file.suggestedFilename(), pdf.getPageCount()]);
    const text = bytes.toString("latin1"), from = text.indexOf("stream\n", text.indexOf("/DCTDecode")) + 7, length = Number(/\/DCTDecode \/Length (\d+)/.exec(text)[1]), drawn = await sharp(bytes.subarray(from, from + length)).raw().toBuffer({ resolveWithObject: true });
    let light = 0, dark = 0;
    for (let i = 0; i < drawn.data.length; i += drawn.info.channels) { const v = (drawn.data[i] + drawn.data[i + 1] + drawn.data[i + 2]) / 3; if (v > 240) light++; else if (v < 90) dark++; }
    const all = drawn.info.width * drawn.info.height;
    check("dark on white, with something on it", light / all > 0.7 && dark / all > 0.0015 && dark / all < 0.2, { light: light / all, dark: dark / all });
    await sharp(bytes.subarray(from, from + length)).png().toFile(`${process.env.SHOT_DIR ?? "/tmp"}/board-out-paper-${tag}.png`);

    console.log(`\n== ${tag}: to slides ==`);
    await p.press("whiteboard-slides");
    await sent.waitFor({ timeout: 15_000 });
    check("a presentation, and how many slides, with nothing charged", store.ai_presentations.length === 1 && store.ai_presentations[0].slides.slides[1].bullets.includes("2. Υπάρχει απόθεμα; Ναι: Στείλε το σήμερα · Όχι: Παράγγειλε στον προμηθευτή") && /2 διαφάνειες/.test(await sent.innerText()) && app.ledger.settled.length === 0, store.ai_presentations[0]?.slides?.slides);
    await p.shot(`board-out-sent-${tag}`);
    await p.press(sent.getByRole("link"));
    await page.waitForURL(/\/dashboard\/presentations\?record=/, { timeout: 15_000 });
    check("and it opens in Slides", Boolean(await until(async () => (await page.locator("body").innerText()).includes("Παραγγελία πελάτη"), 15_000)));
    await p.shot(`board-out-slides-${tag}`);
    await page.goto(`${origin}/dashboard/whiteboard?record=${EMPTY}`, { waitUntil: "networkidle" });
    await canvas.waitFor({ timeout: 15_000 });
    await p.press("whiteboard-slides");
    await sent.waitFor({ timeout: 15_000 });
    check("a board with no words makes none, and says why", (await sent.innerText()) === T.empty && store.ai_presentations.length === 1, await sent.innerText());

    if (device === PHONE) {
      console.log(`\n== ${tag}: two fingers ==`);
      await page.goto(`${origin}/dashboard/whiteboard?record=${BOARD}`, { waitUntil: "networkidle" });
      await canvas.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(600);
      const where = await canvas.boundingBox(), wide = async () => Number((await canvas.getAttribute("viewBox")).split(" ")[2]), before = await wide(), cdp = await page.context().newCDPSession(page), cx = where.x + where.width / 2, cy = where.y + where.height / 2;
      const touch = (type, apart) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: apart === null ? [] : [{ x: cx - apart, y: cy, id: 1 }, { x: cx + apart, y: cy, id: 2 }] });
      const places = JSON.stringify(store.user_canvases[0].content.items.map((i) => [i.x, i.y]));
      await touch("touchStart", 30); for (const a of [40, 50, 60]) await touch("touchMove", a); await touch("touchEnd", null);
      await page.waitForTimeout(1800);
      const after = await wide();
      check("apart, and the board is twice as large", Math.abs(before / after - 2) < 0.15, [before, after]);
      check("and no box moved", JSON.stringify(store.user_canvases[0].content.items.map((i) => [i.x, i.y])) === places);
    }

    console.log(`\n== ${tag}: in My Stuff ==`);
    await page.goto(`${origin}/dashboard/my-stuff`, { waitUntil: "networkidle" });
    const body = async () => page.locator("body").innerText();
    check("boards and dashboards are there, each as what it is", Boolean(await until(async () => { const b = await body(); return b.includes("Ροή παραγγελίας") && b.includes("Έξοδα μαγαζιού"); }, 15_000)));
    await p.shot(`board-out-stuff-${tag}`);

    app.setFlags({ ...on, "board-out": "off" });
    await page.goto(`${origin}/dashboard/whiteboard?record=${BOARD}`, { waitUntil: "networkidle" });
    await canvas.waitFor({ timeout: 15_000 });
    check("closed, the board is as it was", (await page.getByTestId("whiteboard-pdf").count()) === 0 && (await page.getByTestId("whiteboard-png").count()) === 1 && (await page.request.post(`${origin}/api/whiteboard/slides`, { data: { id: BOARD } })).status() === 404);
    const noise = p.errors.filter((e) => !/404|422/.test(String(e)));
    check("no error on the page", noise.length === 0, noise);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
