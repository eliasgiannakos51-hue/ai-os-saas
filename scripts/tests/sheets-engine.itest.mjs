// Run: node scripts/tests/sheets-engine.itest.mjs
// Sheets' formulas and its Excel file, RUN (2026-12-17): src/lib/sheets/engine.ts
// and src/lib/sheets/xlsx.ts. An itest because the engine is a package
// (fast-formula-parser, MIT) and only loadTsWithDeps can bundle it; the
// model's answer is checked in the build by scripts/tests/sheets-build.test.mjs.
// An .xlsx is read back from its own zip; when LibreOffice is on the
// machine, it opens the file and works the formulas out itself.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadTsWithDeps } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }

const e = await loadTsWithDeps("src/lib/sheets/engine.ts");
const x = await loadTsWithDeps("src/lib/sheets/xlsx.ts");

console.log("== 1. the formulas, worked out ==");
const budget = { A1: "Έξοδο", B1: "Ποσό", A2: "Ενοίκιο", B2: "450", A3: "Ρεύμα", B3: "80", A4: "Σύνολο", B4: "=SUM(B2:B3)", A5: "Με ΦΠΑ", B5: "=ROUND(B4*1.24,2)", C1: "=IF(B4>500,\"πολλά\",\"λίγα\")" };
const v = e.evaluate(budget);
check("SUM over a range", v.B4 === 530, String(v.B4));
check("a formula on a formula", v.B5 === 657.2, String(v.B5));
check("IF with Greek text", v.C1 === "πολλά", String(v.C1));
check("VLOOKUP, SUMIF, AVERAGE", (() => { const w = e.evaluate({ A1: "1", A2: "2", A3: "3", B1: "=VLOOKUP(2,A1:A3,1,FALSE)", B2: "=SUMIF(A1:A3,\">1\")", B3: "=AVERAGE(A1:A3)" }); return w.B1 === 2 && w.B2 === 5 && w.B3 === 2; })());
const cyc = e.evaluate({ A1: "=B1", B1: "=A1" });
check("a cell that reaches itself says #CYCLE!, it never hangs", cyc.A1 === "#CYCLE!" && cyc.B1 === "#CYCLE!", JSON.stringify(cyc));
const err = e.evaluate({ A1: "=1/0", A2: "=NOSUCH(1)" });
check("Excel's own error words: #DIV/0! and #NAME?", err.A1 === "#DIV/0!" && err.A2 === "#NAME?", JSON.stringify(err));
check("a number typed with a dot is a number; text stays text", e.literal("1234.5") === 1234.5 && e.literal("24%") === 0.24 && e.literal("1.234,50") === "1.234,50");

const above = e.evaluate({ C1: '=IF(B4>500,"πολλά","λίγα")', C2: "=SUM(B4:B5)*2+ROUND(B5,0)", B2: "450.5", B3: "80", B4: "=SUM(B2:B3)", B5: "=B2+1" });
check("a formula above the total it reads gives what it gives under it", above.C1 === "πολλά" && above.C2 === 2416, JSON.stringify(above));
const deep = Object.fromEntries(Array.from({ length: 4000 }, (_, i) => [`A${i + 1}`, i === 3999 ? "1" : `=A${i + 2}+1`])), started = Date.now(), chain = e.evaluate(deep);
check("four thousand that lean on each other, the last one first", chain.A1 === 4000 && Date.now() - started < 20_000, `${chain.A1} in ${Date.now() - started} ms`);
const broken = e.evaluate({ A1: "5", A2: "=1/0", A3: "=SUM(A1:A2)", A4: "=A2+1", A5: '=IFERROR(A2,"—")', A6: "=COUNT(A1:A2)", A7: "=MAX(A1:A2)", A8: "=MIN(A1:A1)" });
check("a broken row breaks the total that adds it, and says with what, as in Excel", broken.A3 === "#DIV/0!" && broken.A4 === "#DIV/0!" && broken.A5 === "—" && broken.A6 === 1 && broken.A7 === "#DIV/0!" && broken.A8 === 5, JSON.stringify(broken));
const each = e.evaluate({ A1: "12", A2: "3", A3: "7", B1: "Καφές", B2: "Τσάι", B3: "καφές", C1: '=SUMPRODUCT((B1:B3="Καφές")*A1:A3)', C2: "=SUM(--(A1:A3>5))", C3: "=SUM(A1:A3*2)", C4: "=SUMPRODUCT(A1:A3,A1:A2)", C5: "=CHOOSE(2,A1,A2)", C6: '=XLOOKUP("τσάι",B1:B3,A1:A3)', C7: '=XLOOKUP("λείπει",B1:B3,A1:A3,"—")' });
check("columns are multiplied and compared cell by cell, and two that do not match are an error", each.C1 === 19 && each.C2 === 2 && each.C3 === 44 && each.C4 === "#VALUE!" && each.C5 === 3, JSON.stringify(each));
check("XLOOKUP finds, and says what it was told when it does not", each.C6 === 3 && each.C7 === "—", JSON.stringify(each));
const loop = e.evaluate({ A1: "=SUM(A1:A3)", A2: "1", B1: "=A1+1", C1: "=2" });
check("a sum that holds itself, and what reads it, are a circle; the rest is not", loop.A1 === "#CYCLE!" && loop.B1 === "#CYCLE!" && loop.C1 === 2, JSON.stringify(loop));
check("a code that starts with zeros keeps them", e.literal("007") === "007" && e.literal("00302101234567") === "00302101234567" && e.literal("0.5") === 0.5 && e.literal("0") === 0);

console.log("\n== 2. the Excel file keeps the formulas ==");
const bytes = x.buildXlsx([{ name: "Προϋπολογισμός", data: budget }, { name: "Προϋπολογισμός", data: {} }]);
const zip = Buffer.from(bytes).toString("latin1");
check("the parts Excel needs are there", ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/styles.xml"].every((n) => zip.includes(n)));
const sheet1 = Buffer.from(bytes).toString("utf8");
check("a formula is written as a formula, with the worked-out value beside it", sheet1.includes("<f>SUM(B2:B3)</f><v>530</v>") && sheet1.includes("<f>ROUND(B4*1.24,2)</f><v>657.2</v>"));
const marked = Buffer.from(x.buildXlsx([{ name: "Α", data: { A1: '=TEXTJOIN(", ",TRUE,"IFS(",B1:B2)', A2: "=ifs(B1>1,2)+SUMIFS(B1:B2,B1:B2,1)", A3: "=STDEV.S(B1:B2)" } }])).toString("utf8");
check("what came to Excel later carries its mark, so Excel knows it at once; the rest, and words in quotes, do not", marked.includes("<f>_xlfn.TEXTJOIN(&quot;, &quot;,TRUE,&quot;IFS(&quot;,B1:B2)</f>") && marked.includes("<f>_xlfn.IFS(B1&gt;1,2)+SUMIFS(B1:B2,B1:B2,1)</f>") && marked.includes("<f>_xlfn.STDEV.S(B1:B2)</f>"), marked.match(/<f>[^<]*<\/f>/g)?.join(" "));
check("Excel is told to work everything out again on opening", sheet1.includes('fullCalcOnLoad="1"'));
check("two tabs of the same name become two names", x.sheetNames(["Α", "α", "x/y"]).join("|") === "Α|α (2)|x y");
const rows = x.sheetRows(budget);
check("the CSV rows are the shown values, to the last filled column (C1 holds a formula)", JSON.stringify(rows[0]) === JSON.stringify(["Έξοδο", "Ποσό", "πολλά"]) && JSON.stringify(rows[3]) === JSON.stringify(["Σύνολο", 530, null]), JSON.stringify(rows.slice(0, 4)));
const soffice = ["/usr/bin/soffice", "/usr/bin/libreoffice"].find((p) => existsSync(p));
if (soffice) {
  const dir = mkdtempSync(path.join(tmpdir(), "sheets-"));
  const file = path.join(dir, "t.xlsx");
  writeFileSync(file, bytes);
  try {
    execFileSync(soffice, ["--headless", "--convert-to", "csv", "--outdir", dir, file], { stdio: "ignore", timeout: 120000 });
    // LibreOffice names its output after the input, with the new extension.
    const back = readFileSync(file.replace(/xlsx$/, "csv"), "utf8");
    check("LibreOffice opens the file and works out the same totals", back.includes("Σύνολο,530") && back.includes("657.2"), back);
  } catch (err2) {
    check("LibreOffice opens the file", false, String(err2));
  }
} else console.log("  (no LibreOffice on this machine: the open-in-Calc check is skipped)");

console.log("\n== a workbook worked out together: across sheets, and SUMIFS/COUNTIFS/AVERAGEIFS (2026-12-18) ==");
const eng = await loadTsWithDeps("src/lib/sheets/engine.ts");
const [, sum] = eng.evaluateBook([
  { name: "Δεδομένα", data: { A1: "Κατηγορία", B1: "Ποσό", A2: "Ενοίκιο", B2: "450", A3: "Ρεύμα", B3: "=B2/5", A4: "Ενοίκιο", B4: "50" } },
  { name: "Σύνοψη", data: { B1: "=SUMIFS('Δεδομένα'!B:B,'Δεδομένα'!A:A,\"Ενοίκιο\")", B2: "=SUMIFS(Δεδομένα!B:B,Δεδομένα!A:A,\"Εν*\",Δεδομένα!B:B,\">100\")", B3: "=COUNTIFS(Δεδομένα!A2:A4,\"<>Ρεύμα\")", B4: "=AVERAGEIFS(Δεδομένα!B2:B4,Δεδομένα!A2:A4,\"ενοίκιο\")", B5: "=Δεδομένα!B3*2", B6: "=AVERAGEIFS(Δεδομένα!B2:B4,Δεδομένα!A2:A4,\"Κανένα\")" } },
]);
check("SUMIFS over another sheet, whole columns", sum.B1 === 500);
check("…with a wildcard and a number condition together", sum.B2 === 450);
check("COUNTIFS with «not equal»", sum.B3 === 2);
check("AVERAGEIFS, case-blind like Excel", sum.B4 === 250);
check("a formula on another sheet that itself has a formula: its own sheet's cells (90 × 2)", sum.B5 === 180);
check("AVERAGEIFS of nothing is #DIV/0!, as in Excel", sum.B6 === "#DIV/0!");
check("one sheet alone works as before", eng.evaluate({ A1: "2", A2: "=A1*3" }).A2 === 6);

console.log("\nwords that look like something else (an app's rows, src/lib/apps/app-workbook.ts)");
{
  const raw = (sheets) => new TextDecoder().decode(x.buildXlsx(sheets));
  const words = raw([{ name: "a", data: { A1: "0030210", A2: "=1+1", B1: "12" }, text: new Set(["A1", "A2"]) }]);
  check("a phone that starts with 0 keeps it, and a number is a number", /<c r="A1" t="inlineStr"><is><t xml:space="preserve">0030210</.test(words) && /<c r="B1"><v>12<\/v><\/c>/.test(words));
  check("what a stranger typed is never a formula", !/<f>/.test(words) && words.includes("=1+1"));
  check("and everywhere else a formula is one", /<f>1\+1<\/f><v>2<\/v>/.test(raw([{ name: "a", data: { A1: "=1+1" } }])));
}

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
