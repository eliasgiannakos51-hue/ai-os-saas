// Run: node scripts/tests/iowork-make-files.itest.mjs
// THE FILES IOWORK MAKES OPEN WHERE PEOPLE OPEN THEM (2026-12-17). The
// makers api/iowork/device/make hands the bytes of — Word (renderDocx),
// Excel with its formulas (buildXlsx), PowerPoint (renderDeckPptx) — are
// RUN here on fixed content (no model), and each file is opened by
// LibreOffice and read back. An itest: the makers carry packages.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadTsWithDeps } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }

const soffice = ["/usr/bin/soffice", "/usr/bin/libreoffice"].find((p) => existsSync(p));
const dir = mkdtempSync(path.join(tmpdir(), "iowork-make-"));
const open = (file, to) => {
  execFileSync(soffice, ["--headless", "--convert-to", to, "--outdir", dir, file], { stdio: "ignore", timeout: 120000 });
  return readFileSync(file.replace(/\.[a-z]+$/, `.${to.split(":")[0]}`), "utf8");
};

const docx = await loadTsWithDeps("src/lib/documents/docx.ts");
const run = (text) => ({ text, bold: false, italic: false });
const word = docx.renderDocx("Προσφορά καθαρισμού", [
  { kind: "heading", level: 1, runs: [run("Τι περιλαμβάνει")] },
  { kind: "paragraph", runs: [run("Καθαρισμός γραφείων 120 τ.μ., δύο φορές την εβδομάδα.")] },
  { kind: "listItem", marker: "•", runs: [run("Τιμή: 450 € τον μήνα")] },
], "el");
const wordFile = path.join(dir, "offer.docx");
writeFileSync(wordFile, word);
check("a Word file is a zip with its document part", Buffer.from(word).subarray(0, 2).toString() === "PK" && Buffer.from(word).toString("latin1").includes("word/document.xml"));

const x = await loadTsWithDeps("src/lib/sheets/xlsx.ts");
const xlsxFile = path.join(dir, "budget.xlsx");
writeFileSync(xlsxFile, x.buildXlsx([{ name: "Sheet1", data: { A1: "Έξοδο", B1: "Ποσό", A2: "Ενοίκιο", B2: "450", A3: "Σύνολο", B3: "=SUM(B2:B2)*2" } }]));

// How it looks when it opens (2026-12-18): a bold, frozen header row,
// widths that fit, two decimals on an amount that has them.
const looksFile = path.join(dir, "looks.xlsx");
const looks = x.buildXlsx([{ name: "Προϋπολογισμός", data: { A1: "Έξοδο", B1: "Ποσό", A2: "Ηλεκτρικό ρεύμα γραφείου", B2: "1234.5", A3: "ΦΠΑ 24%", B3: "=B2*0.24" } }]);
writeFileSync(looksFile, looks);
const looksText = Buffer.from(looks).toString("latin1");
check("the header row is bold and stays in view (frozen)", /<c r="A1" s="1"/.test(looksText) && looksText.includes('state="frozen"'));
check("columns are as wide as their longest value", /<col min="1" max="1" width="2[0-9]"/.test(looksText));
check("an amount with decimals shows two, with thousands", /<c r="B2" s="2"/.test(looksText) && looksText.includes('formatCode="#,##0.00"'));
check("a sheet of numbers only has no header row", !x.hasHeaderRow({ A1: "1", A2: "2" }) && !x.hasHeaderRow({ A1: "Μόνο" }) && x.hasHeaderRow({ A1: "Α", A2: "1" }));

// A whole workbook (2026-12-18): a data sheet, a pivot-style summary in
// SUMIFS over it, and real charts — opened by LibreOffice and by openpyxl.
const b = await loadTsWithDeps("src/lib/sheets/build.ts");
const wb = b.readWorkbook({ reply: "ok", sheets: [
  { name: "Πωλήσεις", cells: [["A1","Μήνας"],["B1","Κατηγορία"],["C1","Ποσό"],["A2","Ιαν"],["B2","Καφές"],["C2","300"],["A3","Ιαν"],["B3","Γλυκά"],["C3","200"],["A4","Φεβ"],["B4","Καφές"],["C4","450"]].map(([ref, value]) => ({ ref, value })) },
  { name: "Σύνοψη", cells: [["A1","Κατηγορία"],["B1","Σύνολο"],["A2","Καφές"],["B2","=SUMIFS('Πωλήσεις'!C:C,'Πωλήσεις'!B:B,A2)"],["A3","Γλυκά"],["B3","=SUMIFS('Πωλήσεις'!C:C,'Πωλήσεις'!B:B,A3)"],["A4","Σύνολο"],["B4","=SUM(B2:B3)"]].map(([ref, value]) => ({ ref, value })) },
], charts: [{ sheet: "Σύνοψη", kind: "column", title: "Ανά κατηγορία", categories: "A2:A3", series: [{ name: "Σύνολο", values: "B2:B3" }] }, { sheet: "Πουθενά", kind: "pie", title: "x", categories: "A2:A3", series: [{ name: "x", values: "B2:B3" }] }] });
check("the workbook keeps both sheets and both charts as asked (a chart on a sheet that does not exist is dropped when the file is built)", wb?.sheets.length === 2 && wb.charts.length === 2);
const bookFile = path.join(dir, "book.xlsx");
const bookBytes = x.buildXlsx(wb.sheets.map((s) => ({ ...s, charts: wb.charts.filter((c) => c.sheet === s.name) })));
writeFileSync(bookFile, bookBytes);
const bookText = Buffer.from(bookBytes).toString("latin1");
check("the summary's SUMIFS is cached with its real totals (750, 200, 950)", /<c r="B2"[^>]*><f>SUMIFS[^<]*<\/f><v>750<\/v>/.test(bookText) && /<c r="B4"[^>]*><f>SUM\(B2:B3\)<\/f><v>950<\/v>/.test(bookText));
check("one real chart part, drawn from the summary's cells", bookText.includes("xl/charts/chart1.xml") && !bookText.includes("xl/charts/chart2.xml") && bookText.includes("'Σύνοψη'!$B$2:$B$3".replace(/[^\x00-\x7f]/g, (c) => Buffer.from(c).toString("latin1"))));

// A logo drawn as SVG becomes a .png the way the route makes it (sharp).
const { default: sharp } = await import("sharp");
const svgLib = await loadTsWithDeps("src/lib/iowork/svg.ts");
const logo = svgLib.plainSvg('<svg viewBox="0 0 512 512"><circle cx="256" cy="200" r="120" fill="#c2410c"/><text x="256" y="430" font-family="Helvetica, Arial, sans-serif" font-size="64" text-anchor="middle">Φούρνος</text></svg>');
const png = await sharp(Buffer.from(logo), { density: 300 }).resize({ width: 2048 }).png().toBuffer();
const meta = await sharp(png).metadata();
check("a logo's SVG renders to a 2048-pixel PNG with transparency", meta.format === "png" && meta.width === 2048 && meta.hasAlpha === true);

const pptx = await loadTsWithDeps("src/lib/presentations/pptx.ts");
const deck = { version: 1, title: "Πλάνο 2027", locale: "el", imageSource: "none", slides: [
  { layout: "title", title: "Πλάνο 2027", bullets: ["Η χρονιά σε μια σελίδα"], notes: "", imageQuery: null, image: null },
  { layout: "bullets", title: "Στόχοι", bullets: ["Νέοι πελάτες: 40", "Τζίρος: +20%"], notes: "", imageQuery: null, image: null },
] };
const deckBytes = await pptx.renderDeckPptx(deck, new Map());
const pptxFile = path.join(dir, "plan.pptx");
writeFileSync(pptxFile, deckBytes);
check("a PowerPoint file is a zip with its slides", Buffer.from(deckBytes).subarray(0, 2).toString() === "PK" && Buffer.from(deckBytes).toString("latin1").includes("ppt/slides/slide2.xml"));

if (soffice) {
  try { check("LibreOffice opens the Word file and reads its words", open(wordFile, "txt:Text (encoded):UTF8").includes("450 € τον μήνα")); } catch (e) { check("LibreOffice opens the Word file", false, String(e)); }
  try { check("LibreOffice opens the Excel file and works its formula out (900)", open(xlsxFile, "csv").includes("Σύνολο,900")); } catch (e) { check("LibreOffice opens the Excel file", false, String(e)); }
  try { const pdf = path.join(dir, "book.pdf"); execFileSync(soffice, ["--headless", "--convert-to", "pdf", "--outdir", dir, bookFile], { stdio: "ignore", timeout: 120000 }); check("LibreOffice opens the workbook with its chart (and prints it)", existsSync(pdf) && readFileSync(pdf).length > 5000); } catch (e) { check("LibreOffice opens the workbook", false, String(e)); }
  try { check("openpyxl reads both sheets and the chart", execFileSync("python3", ["-c", `import openpyxl,sys;wb=openpyxl.load_workbook(sys.argv[1]);print(wb.sheetnames, sum(len(w._charts) for w in wb.worksheets))`, bookFile], { encoding: "utf8" }).includes("['Πωλήσεις', 'Σύνοψη'] 1")); } catch (e) { check("openpyxl reads the workbook", false, String(e)); }
  try { check("LibreOffice opens the formatted Excel file and shows 1,234.50 and 296.28 (values as shown)", (() => { const t = open(looksFile, "csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,true"); return t.includes("1,234.50") && t.includes("296.28"); })()); } catch (e) { check("LibreOffice opens the formatted Excel file", false, String(e)); }
  try { const pdf = path.join(dir, "plan.pdf"); execFileSync(soffice, ["--headless", "--convert-to", "pdf", "--outdir", dir, pptxFile], { stdio: "ignore", timeout: 120000 }); check("LibreOffice opens the PowerPoint file (and prints it)", existsSync(pdf) && readFileSync(pdf).subarray(0, 4).toString() === "%PDF"); } catch (e) { check("LibreOffice opens the PowerPoint file", false, String(e)); }
} else console.log("  (no LibreOffice here: the open-it checks are skipped)");

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
