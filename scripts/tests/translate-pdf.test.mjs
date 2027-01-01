// A PDF WITH OTHER WORDS IN THE SAME PLACES (src/lib/translate/pdf.ts), on PDFs that two
// different writers made (scripts/tests/fixtures/translate/): one drawn by hand, one
// printed by a browser. What is written is read again with pdf.js, as any reader would.
//
// Run: node scripts/tests/translate-pdf.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { inflateSync } from "node:zlib";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const require = createRequire(import.meta.url);
const { ok, end } = tally();
const P = await loadTs("src/lib/translate/pdf.ts");
const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const lib = require("pdf-lib");
const kit = require("@pdf-lib/fontkit");
const fontkit = kit.default ?? kit;
const file = (name) => new Uint8Array(readFileSync(`scripts/tests/fixtures/translate/${name}`));
const face = (name) => new Uint8Array(readFileSync(`src/lib/pdf/fonts/${name}.ttf`));
const fonts = (language) => ({ regular: face("Inter"), bold: face("Inter-Bold"), italic: face("Inter-Italic"), boldItalic: face("Inter-BoldItalic"), more: language === "ar" ? face("NotoSansArabic") : language === "zh" ? face("NotoSansSC") : null, rtl: language === "ar" });
const write = (plan, words, language = "en") => P.writePdf(lib, fontkit, plan, words, fonts(language));
const tidy = (s) => s.replace(/\s+/g, " ").trim();
async function seen(bytes) {
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  const items = [];
  const counts = {};
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    for (const i of (await page.getTextContent()).items) if (i.str.trim()) items.push({ page: n, text: i.str, x: i.transform[4], x1: i.transform[4] + i.width, y: i.transform[5], size: Math.hypot(i.transform[2], i.transform[3]) });
    for (const fn of (await page.getOperatorList()).fnArray) counts[fn] = (counts[fn] ?? 0) + 1;
  }
  const all = tidy(items.map((i) => i.text).join(" "));
  await task.destroy();
  return { items, all, counts };
}
const block = (plan, start) => plan.blocks.find((b) => b.text.replace(/<\/?\d+>/g, "").startsWith(start));

console.log("\nReading: a page drawn by hand");
const list = await P.readPdf(pdfjs, file("price-list.pdf"));
{
  const texts = list.pieces.map((p) => p.text);
  ok("headings, rows and the foot of the page are found", ["Τιμοκατάλογος 2026", "ΨΩΜΙΑ", "Κέικ λεμονιού", "Ανοιχτά κάθε μέρα"].every((t) => texts.includes(t)), texts);
  ok("three lines of one paragraph are one piece", block(list, "Ψήνουμε")?.lines === 3 && /Ό,τι μείνει το βράδυ πηγαίνει στο κοινωνικό παντοπωλείο της γειτονιάς\.$/.test(block(list, "Ψήνουμε").text), block(list, "Ψήνουμε"));
  ok("a price is not sent, and is held by its right edge", !texts.includes("2,40 €") && block(list, "2,40 €")?.align === "right" && block(list, "2,40 €").piece === null);
  ok("the colour of the words is read: white on the dark band, grey headings", block(list, "Τιμοκατάλογος")?.looks[0].color === "#ffffff" && block(list, "ΨΩΜΙΑ")?.looks[0].color !== "#000000", [block(list, "Τιμοκατάλογος")?.looks, block(list, "ΨΩΜΙΑ")?.looks]);
  ok("a sentence with bold in it goes whole, with marks", texts.some((t) => /^<1>Παραγγελίες για τούρτες: ?<\/1><2>δύο μέρες πριν\.<\/2>$/.test(t)), texts);
  ok("words that stand upright are put aside, not sent", list.sideways.length === 1 && list.sideways[0].text === "Έκδοση 3");
  ok("the title stops before the picture beside it", block(list, "Τιμοκατάλογος").x + block(list, "Τιμοκατάλογος").w + block(list, "Τιμοκατάλογος").room.right < 420, block(list, "Τιμοκατάλογος"));
}

console.log("\nReading: two columns and a table, as a browser prints them");
const leaflet = await P.readPdf(pdfjs, file("leaflet.pdf"));
{
  const texts = leaflet.pieces.map((p) => p.text.replace(/<\/?\d+>/g, ""));
  ok("a column is read down, not across", texts.some((t) => /^Το προζύμι θέλει .* σε σκιερό μέρος\.$/.test(t)) && texts.some((t) => /^Ανάβουμε στις 4:30\..* από τα μεγάλα στα μικρά\.$/.test(t)), texts);
  ok("a line stretched to both edges is one line and not words apart", !texts.includes("ακόμα") && block(leaflet, "Το προζύμι θέλει")?.lines === 5, block(leaflet, "Το προζύμι θέλει"));
  ok("…and a paragraph ends where the next one begins", texts.includes("Αν μυρίζει έντονα ξινό, χρειάζεται φρέσκο αλεύρι και λίγη υπομονή."), texts);
  ok("each line of a list is a piece of its own", ["Καθαρό δοχείο κάθε εβδομάδα", "Νερό στους 26 βαθμούς", "Ποτέ κοντά στη φωτιά"].every((t) => texts.includes(t)), texts);
  const cell = block(leaflet, "Χωριάτικο");
  ok("a cell's words stay inside its lines", cell.room.right < 45 && cell.room.below < 10, cell);
  ok("…the last row's too, with nothing written under it", block(leaflet, "48 λεπτά").room.below < 8, block(leaflet, "48 λεπτά"));
  ok("a heading in the middle of its cell is known to be", block(leaflet, "Βάρος").align === "center" && cell.align === "left");
}

console.log("\nA photographed page");
{
  const scan = await P.readPdf(pdfjs, file("scan.pdf"));
  ok("says so and gives no words", scan.pieces.length === 0 && scan.scanned.join() === "1", scan.scanned);
}

console.log("\nTaking the old words out");
{
  const stream = "q 1 0 0 rg 10 10 50 50 re f BT /F1 12 Tf 0 g (a \\) b) Tj [(c) -20 <64>] TJ (e) ' 1 2 (f) \" ET Q";
  const out = P.withoutText(stream);
  ok("only what shows words goes: boxes, colours and states stay", /10 10 50 50 re f/.test(out) && /\/F1 12 Tf/.test(out) && !/Tj|TJ|\(/.test(out) && out.includes("ET"), out);
  const picture = "q BI /W 1 /H 1 /BPC 8 /CS /G ID (Tj) EI Q BT (x) Tj ET";
  ok("bytes of a picture inside the page are not read as words", P.withoutText(picture).includes("ID (Tj) EI") && !P.withoutText(picture).includes("(x)"), P.withoutText(picture));
}

console.log("\nWriting");
const EN = { "Τιμοκατάλογος 2026": "Price list 2026", "Κέικ λεμονιού": "Lemon cake" };
const english = list.pieces.map((p) => (p.text.startsWith("Ψήνουμε") ? "We bake every morning from 6:00, with Greek flour and a sourdough that we make ourselves. Whatever is left in the evening goes to the community grocery." : p.marked ? "<1>Cake orders: </1><2>two days ahead.</2>" : (EN[p.text] ?? `${p.text}!`)));
{
  const before = await seen(file("price-list.pdf"));
  const made = await write(list, english);
  const after = await seen(made.bytes);
  ok("the new words are there and the old ones are gone", after.all.includes("Price list 2026") && after.all.includes("Whatever is left in the evening") && !/Τιμοκατάλογος|Ψήνουμε/.test(after.all), after.all);
  const at = (s, text) => s.items.find((i) => i.text.startsWith(text));
  const title = [at(before, "Τιμοκατάλογος"), at(after, "Price")];
  ok("…where the old ones were, as large", Math.abs(title[0].x - title[1].x) < 0.5 && Math.abs(title[0].y - title[1].y) < 0.5 && Math.abs(title[0].size - title[1].size) < 0.1, title);
  const price = (s) => { const row = s.items.filter((i) => Math.abs(i.y - s.items.find((o) => o.text.includes("2,40")).y) < 1); return Math.max(...row.map((i) => i.x1)); };
  ok("a price stands at the same right edge", Math.abs(price(before) - price(after)) < 1.5, [price(before), price(after)]);
  ok("words that stood upright still do", after.all.includes("Έκδοση 3"));
  const OPS = pdfjs.OPS;
  ok("every box, line and picture is where it was", [OPS.constructPath, OPS.paintImageXObject].every((o) => before.counts[o] === after.counts[o]), [before.counts, after.counts]);
  ok("nothing was kept as it came", made.kept === 0);
  ok("each piece has a place to press", list.pieces.every((_, i) => made.places.some((p) => p.piece === i && p.w > 0 && p.h > 0)));
  const some = await write(list, english.map((t, i) => (i === 1 ? null : t)));
  ok("a piece with no answer keeps its own words, and is counted", some.kept === 1 && (await seen(some.bytes)).all.includes("Τιμοκατάλογος 2026"));
}
{
  // Every letter that is drawn: the cut-down fonts inside the file are opened, and each letter's drawing is looked for where the font says it is.
  const { bytes } = await write(list, english);
  const doc = await lib.PDFDocument.load(bytes);
  let fontsSeen = 0;
  const wrong = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof lib.PDFRawStream)) continue;
    let data;
    try { data = inflateSync(Buffer.from(object.contents)); } catch { continue; }
    if (data.length < 200) continue;
    if (data.readUInt32BE(0) !== 0x00010000 && data.toString("latin1", 0, 4) !== "true") continue;
    const tables = {};
    for (let i = 0; i < data.readUInt16BE(4); i++) { const o = 12 + i * 16; tables[data.toString("latin1", o, o + 4)] = { at: data.readUInt32BE(o + 8), long: data.readUInt32BE(o + 12) }; }
    if (!tables.glyf || !tables.loca) continue;
    const wide = data.readInt16BE(tables.head.at + 50) === 1;
    const count = tables.loca.long / (wide ? 4 : 2);
    const place = (i) => (wide ? data.readUInt32BE(tables.loca.at + i * 4) : data.readUInt16BE(tables.loca.at + i * 2) * 2);
    fontsSeen++;
    if (place(count - 1) !== tables.glyf.long) wrong.push(`the last letter ends at ${place(count - 1)} of ${tables.glyf.long}`);
    for (let i = 0; i < count - 1; i++) {
      if (place(i + 1) === place(i)) continue;
      const o = tables.glyf.at + place(i);
      const [contours, x0, y0, x1, y1] = [0, 2, 4, 6, 8].map((k) => data.readInt16BE(o + k));
      if (contours < -1 || contours > 200 || x0 > x1 || y0 > y1) wrong.push(`letter ${i}: ${[contours, x0, y0, x1, y1]}`);
    }
  }
  ok("no letter is lost in the fonts the file carries", fontsSeen >= 2 && wrong.length === 0, [fontsSeen, wrong.slice(0, 4)]);
}
{
  const long = leaflet.pieces.map((p) => (p.marked ? p.text : p.text === "Χωριάτικο" ? "Traditional village loaf" : p.text.startsWith("Ανάβουμε") ? `${p.text} ${p.text}` : p.text));
  const made = await write(leaflet, long);
  const after = await seen(made.bytes);
  const i = leaflet.pieces.findIndex((p) => p.text === "Χωριάτικο");
  const cell = block(leaflet, "Χωριάτικο");
  const placed = made.places.find((p) => p.piece === i);
  ok("longer words stay in their cell", after.all.includes("village loaf") && placed.x + placed.w <= cell.x + cell.w + cell.room.right + 0.5, [placed, cell]);
  const words = after.items.filter((w) => w.text.includes("loaf") || w.text.includes("Traditional"));
  ok("…smaller if they have to be, and never under six tenths", words.every((w) => w.size <= cell.size + 0.01 && w.size >= cell.size * 0.6 - 0.01), words);
}

console.log("\nRight to left, and letters the first font does not have");
{
  const words = (line) => P.visual(line.split(" ").map((text) => ({ text }))).map((w) => w.text).join(" ");
  ok("a turned line: its words from the right, a number and its sign as they are read", words("خبز طازج 6:00 pm كل") === "كل 6:00 pm طازج خبز", words("خبز طازج 6:00 pm كل"));
  ok("a price alone is not turned", words("2,40 €") === "2,40 €");
  const made = await write(list, list.pieces.map((p) => (p.marked ? "<1>طلبات الكعك: </1><2>قبل يومين.</2>" : "خبز طازج كل صباح")), "ar");
  const edges = ["ΨΩΜΙΑ", "Κέικ λεμονιού", "Ψωμί ολικής"].map((t) => { const place = made.places.find((p) => p.piece === block(list, t).piece); return Math.round(place.x + place.w); });
  ok("rows that began together end together", new Set(edges).size === 1, edges);
  ok("nothing leaves the page", made.places.every((p) => p.x >= 0 && p.x + p.w <= list.pages[p.page - 1].width), made.places.find((p) => p.x < 0));
  const title = made.places.find((p) => p.piece === block(list, "Τιμοκατάλογος").piece);
  ok("the title does not run over the picture", title.x + title.w < 420, title);
}
{
  const made = await write(list, list.pieces.map((p) => (p.marked ? "<1>蛋糕订单：</1><2>提前两天。</2>" : "每天早上烘焙 Χωριάτικο")), "zh");
  const after = await seen(made.bytes);
  ok("Chinese words, and a Greek name among them keeps its letters", after.all.replace(/\s/g, "").includes("每天早上烘焙Χωριάτικο"), after.all.slice(0, 200));
}
process.exit(end() > 0 ? 1 : 0);
