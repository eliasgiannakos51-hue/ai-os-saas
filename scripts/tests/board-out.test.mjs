/*
 * A BOARD GOES OUT (docs/QUEUE.md WB50.4 and WB50.5; the switch "board-out").
 *
 * Run: node scripts/tests/board-out.test.mjs
 *
 * What a board says as slides, and that the page to print is a PDF that opens. On the screen, with the files
 * themselves and two fingers: scripts/tests/board-out.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const O = await loadTs("src/lib/whiteboard/out.ts"), D = await loadTs("src/lib/presentations/deck.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/whiteboard/slides/route.ts"), shell = code("src/components/whiteboard/whiteboard-shell.tsx"), page = code("src/app/dashboard/whiteboard/page.tsx");
const box = (id, text, x = 0, y = 0, kind = "rect") => ({ id, kind, x, y, w: 100, h: 50, text, tone: 0 }), arrow = (from, to, text = "") => ({ id: `${from}-${to}`, kind: "arrow", x: 0, y: 0, w: 20, h: 20, text, tone: 0, from, to });
const made = (title, items) => O.boardToDeck({ title, items }, "Χωρίς τίτλο", "el"), lines = (r) => r.deck.slides.map((s) => [s.title, ...s.bullets]);

console.log("\n== 1. what is joined to what ==");
const row = made("Παραγγελία", [box("c", "Παράδοση", 0, 300), box("a", "Παραγγελία πελάτη", 0, 0), box("b", "Πληρωμή", 0, 150), arrow("a", "b"), arrow("b", "c")]);
check("boxes in a row are numbered steps, in the order of the arrows, under the board's own title", JSON.stringify(lines(row)) === JSON.stringify([["Παραγγελία"], ["Παραγγελία", "1. Παραγγελία πελάτη", "2. Πληρωμή", "3. Παράδοση"]]), lines(row));
const asks = made("Ροή", [box("a", "Αρχή", 0, 0), box("q", "Υπάρχει απόθεμα;", 0, 100, "diamond"), box("y", "Στείλε", 0, 200), box("n", "Παράγγειλε", 200, 200), arrow("a", "q"), arrow("q", "y", "Ναι"), arrow("q", "n", "Όχι")]);
check("a question among the steps says where each answer goes", lines(asks)[1].includes("2. Υπάρχει απόθεμα; Ναι: Στείλε · Όχι: Παράγγειλε") && asks.deck.slides.length === 2, lines(asks));
const tree = made("Εταιρεία", [box("r", "Διεύθυνση", 100, 0), box("s", "Πωλήσεις", 0, 100), box("p", "Παραγωγή", 200, 100), box("k", "Κατάστημα", 0, 200), arrow("r", "s"), arrow("r", "p"), arrow("s", "k")]);
check("a box with boxes under it is a slide with them as its lines", JSON.stringify(lines(tree)) === JSON.stringify([["Εταιρεία"], ["Διεύθυνση", "Πωλήσεις", "Παραγωγή"], ["Πωλήσεις", "Κατάστημα"]]), lines(tree));
const loose = made("Ιδέες", Array.from({ length: 8 }, (_, i) => box(`n${i}`, `Ιδέα ${i + 1}`, (i % 4) * 150, Math.floor(i / 4) * 150, "note")));
check("what is joined to nothing is a list, read by rows, six to a slide", JSON.stringify(lines(loose)) === JSON.stringify([["Ιδέες"], ["Ιδέες (1/2)", "Ιδέα 1", "Ιδέα 2", "Ιδέα 3", "Ιδέα 4", "Ιδέα 5", "Ιδέα 6"], ["Ιδέες (2/2)", "Ιδέα 7", "Ιδέα 8"]]), lines(loose));
const round = made("Κύκλος", [box("a", "Ένα", 0, 0), box("b", "Δύο", 0, 100), arrow("a", "b"), arrow("b", "a"), box("x", "", 0, 300), arrow("b", "x")]);
check("boxes that go round end, and an empty one is not a line", JSON.stringify(lines(round)[1]) === JSON.stringify(["Κύκλος", "1. Ένα", "2. Δύο"]) && round.deck.slides.length === 2, lines(round));
const all = [asks, tree, loose, round, row].flatMap((r) => r.deck.slides.flatMap((s) => s.bullets));
check("nothing is said that is not written on the board", all.every((l) => /^(\d+\. )?(Παραγγελία πελάτη|Πληρωμή|Παράδοση|Αρχή|Στείλε|Παράγγειλε|Υπάρχει απόθεμα; Ναι: Στείλε · Όχι: Παράγγειλε|Πωλήσεις|Παραγωγή|Κατάστημα|Ιδέα \d|Ένα|Δύο)$/.test(l)), all);
const many = made("", Array.from({ length: 119 }, (_, i) => box(`n${i}`, `α${i}`, 0, i * 100)));
check("a board without a title is called so, and what does not fit is counted", many.deck.title === "Χωρίς τίτλο" && many.deck.slides.length === D.MAX_SLIDES && many.left === 1, [many.deck.slides.length, many.left]);
check("an empty board is no presentation", made("Χ", []) === null && made("Χ", [box("a", "  ")]) === null);
const kept = D.parseStoredDeck(JSON.parse(JSON.stringify(tree.deck)));
check("what is stored is read back by Slides as it was made", kept !== null && JSON.stringify(kept.slides.map((s) => [s.layout, s.title, s.bullets])) === JSON.stringify(tree.deck.slides.map((s) => [s.layout, s.title, s.bullets])));

console.log("\n== 2. the page to print ==");
// A real JPEG of 3 by 2, the smallest that says its size.
const sharp = (await import("sharp")).default, jpeg = new Uint8Array(await sharp({ create: { width: 300, height: 200, channels: 3, background: "#ffffff" } }).jpeg().toBuffer());
const pdf = O.pdfOfPicture(jpeg, 300, 200, "Ροή παραγγελίας 日本 かな مخطط ＡＢ"), doc = await PDFDocument.load(pdf), tall = await PDFDocument.load(O.pdfOfPicture(jpeg, 200, 300, "x"));
const sizeOf = (d) => { const { width, height } = d.getPage(0).getSize(); return [Math.round(width), Math.round(height)].join(); };
check("a PDF of one A4 page that opens, lying or standing as the board does", doc.getPageCount() === 1 && sizeOf(doc) === "842,595" && sizeOf(tall) === "595,842");
check("its title is the board's, in any writing", doc.getTitle() === "Ροή παραγγελίας 日本 かな مخطط ＡＢ", doc.getTitle());
const text = Buffer.from(pdf).toString("latin1"), cm = /q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm/.exec(text).slice(1).map(Number);
check("the picture is as large as the page lets it, not stretched, and in the middle", Math.abs(cm[0] / cm[1] - 1.5) < 0.01 && cm[2] >= 27.9 && cm[3] >= 27.9 && Math.abs(cm[0] + 2 * cm[2] - 841.89) < 0.1 && Math.abs(cm[1] + 2 * cm[3] - 595.28) < 0.1, cm);
const at = Number(/startxref\n(\d+)/.exec(text)[1]);
check("every part is where the file says it is", text.slice(at, at + 4) === "xref" && [...text.slice(at).matchAll(/^(\d{10}) 00000 n/gm)].every((m, i) => text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
check("dark on white, whatever the screen is", /"--background": "255 255 255", "--foreground": "17 17 17"/.test(shell) && /picture\(true\), jpeg/.test(shell) && /ctx\.fillStyle = paper \? "white"/.test(shell));

console.log("\n== 3. whose it is, and two fingers ==");
check("the person's own board and no other, by rule and with no charge", /from\("user_canvases"\)[^;]*\.eq\("id", body\.id\)\.eq\("user_id", user\.id\)\.eq\("kind", "whiteboard"\)/.test(route) && /credits_charged: 0/.test(route) && !/runCompletion|chargedStep|reserveCredits/.test(route));
check("what is on the screen is stored before it is sent", /const id = await saveNow\(\);\s*const d = id \? await fetch\("\/api\/whiteboard\/slides"/.test(shell));
check("two fingers make it larger or smaller, and leave no box moved", /if \(out && fingers\.current\.size === 2\)/.test(shell) && /two\.zoom \* \(Math\.hypot\(a\.clientX - b\.clientX, a\.clientY - b\.clientY\) \/ two\.apart\)/.test(shell) && /if \(drag\.current\?\.kind === "move" && drag\.current\.from\) \{ setBoard\(team \? team\.now\(\) : drag\.current\.from\); \}/.test(shell) && /fingers\.current\.delete\(e\.pointerId\)/.test(shell));
check("the words typed on a thing are one step back, and so is a thing that was moved; one that was only pressed is none", /writing\.current \?\?= board;/.test(shell) && /if \(from && board && from !== board\) change\(board, from\);/.test(shell) && (shell.match(/onBlur=\{endText\}/g) ?? []).length === 2 && /function onPointerDown\([^)]*\) \{\s*endText\(\);/.test(shell) && /if \(d\?\.kind === "move" && d\.moved && board && d\.from\) change\(board, d\.from\);/.test(shell));
check("a board opens at its own address, as My Stuff sends one there", /openId=\{readRequestedId\(\(await props\.searchParams\)\.record\)\}/.test(page) && /if \(openId && !asked\.current\)/.test(shell));
check("behind its switch, on the page and on the route", /out=\{await isFeatureOn\("board-out", user\)\}/.test(page) && /if \(!\(await isFeatureOn\("board-out", user\)\)/.test(route));
process.exit(end() > 0 ? 1 : 0);
