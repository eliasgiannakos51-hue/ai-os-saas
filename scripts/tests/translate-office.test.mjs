// A WORD, POWERPOINT AND EXCEL FILE WITH OTHER WORDS AND NOTHING ELSE CHANGED (src/lib/translate/office.ts),
// on files those programs' own formats were written in (scripts/tests/fixtures/translate/).
//
// Run: node scripts/tests/translate-office.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const O = await loadTs("src/lib/translate/office.ts");
const { readZip } = await loadTs("src/lib/zip/web-zip.ts");
const file = (name) => new Uint8Array(readFileSync(`scripts/tests/fixtures/translate/${name}`));
const text = async (bytes, name) => new TextDecoder().decode((await readZip(bytes)).find((f) => f.name === name)?.bytes ?? new Uint8Array(0));
/** Every letter turned to capitals inside « »: a translation that is easy to see and keeps marks. */
const say = (p) => p.text.replace(/(<\/?\d+>)|([^<]+)/g, (_, mark, words) => mark ?? `«${words.toUpperCase().replace(/&AMP;/g, "&amp;").replace(/&LT;/g, "&lt;")}»`);
const wellFormed = (xml) => { const stack = []; for (const m of xml.matchAll(/<(\/?)([^\s/>!?]+)[^>]*?(\/?)>/g)) { if (m[3]) continue; if (!m[1]) stack.push(m[2]); else if (stack.pop() !== m[2]) return false; } return stack.length === 0; };
const noWords = (xml) => xml.replace(/<((?:w|a):)?t(?:\s[^>]*)?>[^<]*<\/(?:(?:w|a):)?t>/g, "<t/>");

console.log("\nWord");
{
  const bytes = file("menu.docx");
  const plan = await O.openOffice(bytes, "docx");
  const texts = plan.pieces.map((p) => p.text);
  ok("headings, paragraphs, cells, the page's head and foot are all found", ["Τιμοκατάλογος 2026", "Ψωμιά", "Χωριάτικο ψωμί, 1 kg", "Φούρνος της Γειτονιάς", "Ανοιχτά κάθε μέρα"].every((t) => texts.includes(t)), texts);
  ok("a price alone, an address alone: not sent", !texts.some((t) => t === "2,40 €" || t.includes("9,50") || /^orders@/.test(t)));
  ok("a sentence with bold in it goes whole, with marks", texts.includes("<1>Ψήνουμε κάθε πρωί από τις </1><2>6:00 ακριβώς</2><3>, με ελληνικό αλεύρι και δικό μας προζύμι.</3>"), texts);
  ok("what a tab parts is two things", texts.includes("Κέικ λεμονιού"));
  const same = await O.writeOffice(plan, [], { from: "el", to: "en" });
  ok("with no translation at all, every part is the one that came in", (await text(same.bytes, "word/document.xml")) === (await text(bytes, "word/document.xml")) && same.kept === plan.pieces.length);
  const out = await O.writeOffice(plan, plan.pieces.map(say), { from: "el", to: "en" });
  const before = await text(bytes, "word/document.xml");
  const after = await text(out.bytes, "word/document.xml");
  ok("nothing but the words changed: every tag, style, picture and table is there", noWords(before) === noWords(after) && out.kept === 0);
  ok("…it is still XML", wellFormed(after));
  ok("the bold part has the bold part's words", /<w:b\/>[\s\S]{0,60}<w:t[^>]*>«6:00 ΑΚΡΙΒΏΣ»<\/w:t>/.test(after));
  ok("an & in the words stays one", /ΤΗΛΕΦΩΝΙΚΆ &amp; ΤΟΥΛΆΧΙΣΤΟΝ/.test(after) && !/&amp;amp;/.test(after), after.match(/ΤΗΛΕΦΩΝΙΚ[^<]{0,40}/)?.[0]);
  ok("the head of the page too", (await text(out.bytes, "word/header1.xml")).includes("«ΦΟΎΡΝΟΣ ΤΗΣ ΓΕΙΤΟΝΙΆΣ»"));
  ok("the pictures and the styles are the same bytes", (await text(bytes, "word/styles.xml")) === (await text(out.bytes, "word/styles.xml")) && (await readZip(bytes)).length === (await readZip(out.bytes)).length);
  const i = plan.pieces.findIndex((p) => p.marked);
  const broken = await text((await O.writeOffice(plan, plan.pieces.map((p, k) => (k === i ? "<2>We bake</2> <1>every day</1>" : null)), { from: "el", to: "en" })).bytes, "word/document.xml");
  ok("marks that came back out of order lose the bold and never a word", broken.includes(">We bake every day<") && !/<\/?[12]>/.test(broken));
  const spaces = await text((await O.writeOffice(plan, plan.pieces.map((p, k) => (k === i ? "<1>We open at </1><2>6:00</2><3> sharp.</3>" : null)), { from: "el", to: "en" })).bytes, "word/document.xml");
  ok("a space at the edge of bold is kept", /<w:t xml:space="preserve">We open at <\/w:t>/.test(spaces) && /<w:t xml:space="preserve"> sharp\.<\/w:t>/.test(spaces));
  const arabic = await text((await O.writeOffice(plan, plan.pieces.map(() => "خبز"), { from: "el", to: "ar" })).bytes, "word/document.xml");
  ok("into Arabic the page turns: paragraphs, runs and the table's columns", /<w:pPr>(?:(?!<\/w:pPr>)[\s\S])*<w:bidi\/>/.test(arabic) && /<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<w:rtl\/>/.test(arabic) && arabic.includes("<w:bidiVisual/>") && wellFormed(arabic));
  ok("…and what Word wants after it stays after it", !/<w:jc [^>]*\/><w:bidi\/>/.test(arabic) && !/<w:spacing [^>]*\/><w:bidi\/>/.test(arabic));
  const marked = await text((await O.writeOffice(plan, [], { from: "el", to: "el", mark: true })).bytes, "word/document.xml");
  ok("for the screen each piece has a name, and only there", marked.includes('w:name="ix_0"') && !after.includes("ix_") && wellFormed(marked));
}

console.log("\nPowerPoint");
{
  const bytes = file("deck.pptx");
  const plan = await O.openOffice(bytes, "pptx");
  const texts = plan.pieces.map((p) => p.text);
  ok("titles, points, boxes, tables and the speaker's notes", ["Ο φούρνος μας", "Ψωμί κάθε πρωί", "Έλα νωρίς", "Κουλούρι", "Καλωσόρισε τον κόσμο", "Ευχαριστούμε"].every((t) => texts.includes(t)), texts);
  const out = await O.writeOffice(plan, plan.pieces.map(say), { from: "el", to: "en" });
  const after = await text(out.bytes, "ppt/slides/slide1.xml");
  ok("the words changed and the slide is still XML", after.includes("«Ο ΦΟΎΡΝΟΣ ΜΑΣ»") && wellFormed(after));
  const long = await text((await O.writeOffice(plan, plan.pieces.map((p) => `${p.text} ${p.text} ${p.text}`), { from: "el", to: "de" })).bytes, "ppt/slides/slide1.xml");
  const scales = [...long.matchAll(/fontScale="(\d+)"/g)].map((m) => Number(m[1]));
  ok("a box that got longer writes smaller, and never under half", scales.length > 0 && scales.every((s) => s >= 50_000 && s < 100_000) && wellFormed(long), scales);
  ok("one that did not stays as it was", !/fontScale/.test(await text((await O.writeOffice(plan, plan.pieces.map((p) => p.text.slice(0, 4)), { from: "el", to: "en" })).bytes, "ppt/slides/slide1.xml")));
  const arabic = await text((await O.writeOffice(plan, plan.pieces.map(() => "خبز"), { from: "el", to: "ar" })).bytes, "ppt/slides/slide1.xml");
  ok("into Arabic its paragraphs start from the right", /<a:pPr[^>]*algn="r"[^>]*rtl="1"/.test(arabic) && wellFormed(arabic));
}

console.log("\nExcel");
{
  const bytes = file("prices.xlsx");
  const plan = await O.openOffice(bytes, "xlsx");
  const texts = plan.pieces.map((p) => p.text);
  ok("the words of every sheet and of a note, each once", ["Είδος", "Τιμή", "Κουλούρι", "Γενικό σύνολο", "Χωρίς ΦΠΑ"].every((t) => texts.filter((x) => x === t).length === 1), texts);
  const words = { "Είδος": "Item", "Τιμή": "Price", "Τεμάχια": "Pieces", "Σύνολο": "Total", "Κουλούρι": "Sesame ring" };
  const out = await O.writeOffice(plan, plan.pieces.map((p) => words[p.text] ?? p.text), { from: "el", to: "en" });
  const sheet = await text(out.bytes, "xl/worksheets/sheet1.xml");
  const was = await text(bytes, "xl/worksheets/sheet1.xml");
  ok("the sums are the same sums", sheet.includes("<f>SUM(D2:D3)</f>") && was.includes("<f>SUM(D2:D3)</f>") && (sheet.match(/<f>/g) ?? []).length === (was.match(/<f>/g) ?? []).length);
  const table = await text(out.bytes, "xl/tables/table1.xml");
  ok("a table's column is named by its new heading, or Excel calls the file broken", table.includes('name="Item"') && table.includes('name="Price"') && !table.includes("Τιμή"), table.match(/<tableColumn [^>]*>/g));
  ok("…and the formulas that say its name say the new one", sheet.includes("[Price]") && sheet.includes("[Pieces]") && !sheet.includes("[Τιμή]"), sheet.match(/<f>[^<]*<\/f>/g));
  const twins = await O.writeOffice(plan, plan.pieces.map((p) => (p.text === "Τιμή" || p.text === "Σύνολο" ? "Amount" : null)), { from: "el", to: "en" });
  const names = [...(await text(twins.bytes, "xl/tables/table1.xml")).matchAll(/<tableColumn [^>]*name="([^"]*)"/g)].map((m) => m[1]);
  ok("two headings that would become one word keep their own", new Set(names).size === names.length && names.includes("Τιμή"), names);
  ok("every part is still XML", wellFormed(sheet) && wellFormed(table) && wellFormed(await text(out.bytes, "xl/sharedStrings.xml")));
}

console.log("\nA sheet whose words are kept once for the whole book, as Excel keeps them");
{
  const bytes = file("prices-shared.xlsx");
  const plan = await O.openOffice(bytes, "xlsx");
  const words = { "Είδος": "Item", "Τιμή": "Price", "Τεμάχια": "Pieces", "Κουλούρι": "Sesame ring", "Ανοιχτά κάθε μέρα": "Open every day" };
  const out = await O.writeOffice(plan, plan.pieces.map((p) => words[p.text] ?? null), { from: "el", to: "en" });
  const shared = await text(out.bytes, "xl/sharedStrings.xml");
  const was = await text(bytes, "xl/sharedStrings.xml");
  ok("the words are changed where they are kept, and no cell is moved", shared.includes(">Sesame ring<") && shared.includes(">Open every day<") && !shared.includes("Κουλούρι") && (shared.match(/<si>/g) ?? []).length === (was.match(/<si>/g) ?? []).length, shared);
  ok("…one with no answer keeps its own", shared.includes("Γενικό σύνολο") && out.kept > 0);
  const sheet = await text(out.bytes, "xl/worksheets/sheet1.xml");
  ok("…its sums still name the right columns", /\[Price\]/.test(sheet) && /\[Pieces\]/.test(sheet) && !/\[Τιμή\]/.test(sheet) && sheet.includes("SUM(D2:D3)"), sheet.match(/<f[^>]*>[^<]*<\/f>/g));
  ok("every part is still XML", wellFormed(shared) && wellFormed(sheet));
}

console.log("\nWords with no spaces between them");
{
  const plan = await O.openOffice(file("deck.pptx"), "pptx");
  const long = "我们每天早上六点开始用希腊面粉和自己的酵母烘焙面包";
  const out = await O.writeOffice(plan, plan.pieces.map((p) => (p.marked ? null : long)), { from: "el", to: "zh" });
  const slide = await text(out.bytes, "ppt/slides/slide1.xml");
  ok("Chinese goes in as it is, and a box it fills more than before says its letters are smaller", slide.includes(long) && /<a:normAutofit fontScale="\d+"/.test(slide) && wellFormed(slide));
}

console.log("\nmarks, and what is not a file");
ok("the marks as they were sent", JSON.stringify(O.byMarks("<1>a </1><2>b</2> c", 2)) === '["a ","b c"]');
for (const bad of ["<1>a</1>", "<2>a</2><1>b</1>", "<1>a<2>b</2></1>", "x <1>a</1><2>b</2>", "<1>a</1><2>b</2><3>c</3>", "<1>a</1><2>b"]) ok(`not these: ${bad}`, O.byMarks(bad, 2) === null);
ok("a number, an address and a date with no word are left alone", !O.needsWords("12.500,00 €") && !O.needsWords("https://fournos.gr") && !O.needsWords("a@b.gr") && O.needsWords("1 kg"));
ok("a picture called .docx is refused", await O.openOffice(new Uint8Array([1, 2, 3]), "docx").then(() => false, () => true));
process.exit(end() > 0 ? 1 : 0);
