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
  try { const pdf = path.join(dir, "plan.pdf"); execFileSync(soffice, ["--headless", "--convert-to", "pdf", "--outdir", dir, pptxFile], { stdio: "ignore", timeout: 120000 }); check("LibreOffice opens the PowerPoint file (and prints it)", existsSync(pdf) && readFileSync(pdf).subarray(0, 4).toString() === "%PDF"); } catch (e) { check("LibreOffice opens the PowerPoint file", false, String(e)); }
} else console.log("  (no LibreOffice here: the open-it checks are skipped)");

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
