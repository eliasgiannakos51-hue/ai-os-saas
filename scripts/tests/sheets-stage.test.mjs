/*
 * SHEETS, WHOLE (docs/QUEUE.md SH1, the switch "sheets-stage"): the parts that are arithmetic on
 * formulas, run here; the file reader is scripts/tests/sheets-open.itest.mjs and the page is
 * scripts/tests/sheets-stage.prodtest.mjs.
 *
 * Run: node scripts/tests/sheets-stage.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const read = (p) => readFileSync(p, "utf8"), bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const M = await loadTs("src/lib/sheets/move.ts"), X = await loadTs("src/lib/sheets/explain.ts"), E = await loadTs("src/lib/sheets/extras.ts");

console.log("\n== 1. a formula follows its cells ==");
const shift = (f, d, a) => M.shiftFormula(f, d, a);
check("copied two rows down, each cell it reads is two rows down", shift("=B2*C2", 2, 0) === "=B4*C4", shift("=B2*C2", 2, 0));
check("...and what has a $ stays where it is", shift("=B2*$E$1+B$1+$A2", 3, 1) === "=C5*$E$1+C$1+$A5", shift("=B2*$E$1+B$1+$A2", 3, 1));
check("a range, another sheet's too, and a whole column", shift("=SUM(B2:B9)+'Τα φύλλα'!C3+Πωλήσεις!D4+SUM(A:B)", 1, 1) === "=SUM(C3:C10)+'Τα φύλλα'!D4+Πωλήσεις!E5+SUM(B:C)", shift("=SUM(B2:B9)+'Τα φύλλα'!C3+Πωλήσεις!D4+SUM(A:B)", 1, 1));
check("words in quotes, a function with a number in its name and a sheet called like a cell are let be", shift('=IF(A1="B2",LOG10(A1),Q1!A1)', 1, 0) === '=IF(A2="B2",LOG10(A2),Q1!A2)', shift('=IF(A1="B2",LOG10(A1),Q1!A1)', 1, 0));
check("past the edge it is broken, as in Excel", shift("=A1", -1, 0) === "=#REF!" && shift("=A1", 0, -1) === "=#REF!");
check("what is not a formula is not touched", shift("B2", 1, 0) === "B2");

console.log("\n== 2. rows and columns put in and taken out ==");
const named = (n) => ({ 1: "Φύλλο 1", 2: "Σύνοψη" })[n], book = { 1: { A1: "Α", B2: "1", B3: "2", B4: "3", B5: "=SUM(B2:B4)", C2: "=B2*2" }, 2: { A1: "='Φύλλο 1'!B5", A2: "=SUM('Φύλλο 1'!B2:B4)", B5: "=B4" } };
const more = M.reshape(book, 1, named, "row", 3, 1);
check("a row in the middle: the cells under it go down and the sum grows to take it in", more[1].B6 === "=SUM(B2:B5)" && more[1].B4 === "2" && more[1].C2 === "=B2*2" && !("B3" in more[1]), more[1]);
check("...another sheet that reads them follows, and its own cells do not", more[2].A1 === "='Φύλλο 1'!B6" && more[2].A2 === "=SUM('Φύλλο 1'!B2:B5)" && more[2].B5 === "=B4", more[2]);
const less = M.reshape(book, 1, named, "row", 2, -1);
check("a row taken out: the sum shrinks, and what read that one cell is broken", less[1].B4 === "=SUM(B2:B3)" && less[1].B2 === "2", less[1]);
check("...a formula elsewhere that read the cell itself says so", M.reshape({ 1: { A1: "=B2", B2: "5" } }, 1, () => "Φ", "row", 2, -1)[1].A1 === "=#REF!");
const wide = M.reshape(book, 1, named, "col", 2, 1);
check("a column: B becomes C everywhere, and $ stays a $", wide[1].C5 === "=SUM(C2:C4)" && wide[1].D2 === "=C2*2" && M.reshape({ 1: { A1: "=$B$1" } }, 1, () => "Φ", "col", 2, 1)[1].A1 === "=$C$1", wide[1]);
check("the cells a chart stands on follow the same way", M.reshapeRange("A2:A9", "row", 4, 2) === "A2:A11" && M.reshapeRange("A2:A9", "row", 2, -3) === "A2:A6" && M.reshapeRange("A2:A3", "row", 2, -2) === null);

console.log("\n== 3. what is typed, pasted and sorted ==");
check("«1.234,50» is a number to somebody who writes it so, and words to nobody else", M.typed("1.234,50", true) === "1234.50" && M.typed("12,5", true) === "12.5" && M.typed("1.234,50", false) === "1.234,50" && M.typed("1,234.50", false) === "1234.50");
check("...a date, a year, a code and a formula are kept as written", ["12/3/2027", "2027", "AB-12,5", "=B2*1,5", "1.234"].every((v) => M.typed(v, true) === v), ["12/3/2027", "2027", "AB-12,5", "=B2*1,5", "1.234"].map((v) => M.typed(v, true)));
check("which languages write a comma", M.writesComma("el") && M.writesComma("de") && !M.writesComma("en") && !M.writesComma("ja"));
check("a year is never shown with a dot in it, and a half is shown the person's way", M.onScreen(2027, true, String) === "2027" && M.onScreen(1234.5, true, String) === "1234,5" && M.onScreen(1234.5, false, String) === "1234.5");
const rows = [["Είδος", 'Με "εισαγωγικά"'], ["δύο\nγραμμές", "3"]];
check("a copy read back is what was copied, with its quotes and its lines", same(M.readDelimited(M.writeTabbed(rows), "\t"), rows), M.readDelimited(M.writeTabbed(rows), "\t"));
check("the line Excel leaves at the end is not a row", M.readDelimited("a\tb\r\n1\t2\r\n", "\t").length === 2);
const table = { A2: "Ωμέγα", B2: "3", C2: "=B2*2", A3: "άλφα", B3: "10", C3: "=B3*2", A4: "βήτα", C4: "=B4*2" }, vals = { A2: "Ωμέγα", B2: 3, C2: 6, A3: "άλφα", B3: 10, C3: 20, A4: "βήτα", C4: 0 }, box = { top: 2, bottom: 4, left: 1, right: 3 };
const byName = { ...table, ...M.sorted(table, vals, box, 1, true, "el") };
check("in the order of the names, accents and capitals aside, each formula with its own row", byName.A2 === "άλφα" && byName.B2 === "10" && byName.C2 === "=B2*2" && byName.A4 === "Ωμέγα" && byName.C4 === "=B4*2", byName);
const byNumber = { ...table, ...M.sorted(table, vals, box, 2, false, "el") };
check("numbers from the largest, and an empty one is last either way", byNumber.B2 === "10" && byNumber.B3 === "3" && !byNumber.B4 && !{ ...table, ...M.sorted(table, vals, box, 2, true, "el") }.B4, byNumber);
check("what is chosen, added up: how many, how many are numbers, and their sum", same(M.summed(box, vals), { count: 8, numbers: 5, sum: 39 }), M.summed(box, vals));

console.log("\n== 4. any formula in plain words ==");
const data = { A1: "Είδος", B1: "Ποσό", C1: "ΦΠΑ", A2: "Καφές", B2: "4", A3: "Τσάι", B3: "3", B4: "=SUM(B2:B3)" }, now = { A1: "Είδος", B1: "Ποσό", A2: "Καφές", B2: 4, A3: "Τσάι", B3: 3, B4: 7 };
const sum = X.explain("=SUM(B2:B3)", data, now, String);
check("what it does, what it is given, and the heading of those cells", sum.main.known === "SUM" && same(sum.main.parts, ["B2:B3"]) && sum.refs[0].name === "Ποσό" && same(sum.refs[0].sample, ["4", "3"]) && sum.refs[0].cells === 2, sum);
const nested = X.explain('=IF(SUM(B2:B3)>5,"πολλά, ναι",ROUND(B2*1.24,2))', data, now, String);
check("one inside another: the outer one whole, the inner ones apart", nested.main.known === "IF" && same(nested.main.parts, ["SUM(B2:B3)>5", '"πολλά, ναι"', "ROUND(B2*1.24,2)"]) && same(nested.inside.map((p) => p.fn), ["SUM", "ROUND"]), nested);
const plain = X.explain("=B2*C2+SUM(B2:B3)", data, now, String);
check("plain arithmetic is said as it is, with the function in it apart", plain.main.fn === null && plain.inside[0].fn === "SUM");
const strange = X.explain("=XIRR(B2:B3,A2:A3)", data, now, String);
check("one it has no words for is named and never guessed", strange.main.known === null && strange.main.fn === "XIRR" && strange.main.parts.length === 2);
check("a cell that is not a formula has nothing to explain", X.explain("450", data, now, String) === null && X.explain("=", data, now, String) === null);
check("the name beside a cell is its heading, or the words on its left", X.explain("=B2", { B1: "Τιμή", B2: "4" }, { B2: 4 }, String).refs[0].name === "Τιμή" && X.explain("=B2", { A2: "Καφές", B1: "Τιμή", B2: "4" }, { B2: 4 }, String).refs[0].name === "Καφές");
for (const l of ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"]) {
  const says = JSON.parse(read(`messages/${l}.json`)).dashboard.sheets.stage.says, lost = X.EXPLAINED.filter((k) => typeof says[k] !== "string");
  check(`${l}: there is a sentence for every function it says it knows`, lost.length === 0 && typeof says.other === "string" && typeof says.plain === "string", lost);
}
const side = bare(read("src/components/sheets/sheet-side.tsx")), unread = X.EXPLAINED.filter((k) => !side.includes(`case "${k}": return tSays("${k}"`));
check("...and the page says each with its own", unread.length === 0, unread);

console.log("\n== 5. charts stand on cells, and live in the workbook ==");
const v = { A1: "Μήνας", B1: "Έσοδα", A2: "Ιαν", B2: 10, A3: "Φεβ", B3: 20, A4: "Μαρ", B4: 5, A5: "Σύνολο", B5: 35 };
const chart = E.chartOf({ top: 0, bottom: 4, left: 0, right: 1 }, v, "k1", 1);
check("out of a table with headings and a total: the names, the numbers, and not the total", chart.categories === "A2:A4" && chart.series[0].values === "B2:B4" && chart.title === "Έσοδα" && chart.kind === "column", chart);
check("the table around one cell is enough to choose it", same(E.tableAround({ row: 2, col: 1 }, v), { top: 0, bottom: 4, left: 0, right: 1 }), E.tableAround({ row: 2, col: 1 }, v));
check("months and years go along a line", E.chartOf({ top: 0, bottom: 2, left: 0, right: 1 }, { A1: "2025", B1: 1, A2: "2026", B2: 2, A3: "2027", B3: 3 }, "k", 1).kind === "line");
check("nothing to draw is nothing, never an empty chart", E.chartOf({ top: 0, bottom: 2, left: 0, right: 0 }, v, "k", 1) === null);
check("the points are what the cells are now", same(E.pointsOf(chart, { ...v, B3: 99 }).map((p) => p.value), [10, 99, 5]) && E.pointsOf(chart, { ...v, B3: null }).length === 2);
const whole = E.withExtras({ 1: { A1: "x" }, 2: { A1: "y" } }, { title: "Έσοδα 2027", names: { 1: "Μήνες", 7: "δεν υπάρχει" }, charts: [chart, { ...chart, id: "k2", sheet: 7 }] }), back = E.readExtras(whole);
check("its name, the names of its tabs and its charts come back; what belongs to a sheet that is gone does not", back.title === "Έσοδα 2027" && same(back.names, { 1: "Μήνες" }) && same(back.charts, [chart]), back);
check("...and no tab is drawn for where they are kept", same(E.sheetsSeen(whole), [1, 2]));
const saved = await loadTs("src/lib/sheets/saved.ts");
check("the workbook that is stored lets them through as they are", same(saved.readBooks(whole), whole));
check("a chart that is not one is left out", E.readExtras({ 1000: { A1: "{}", A2: "όχι", A3: JSON.stringify({ ...chart, kind: "radar" }), A4: JSON.stringify({ ...chart, categories: "A2:A4); DROP" }) } }).charts.length === 0);

console.log("\n== 6. what the page and the routes do with it ==");
const page = bare(read("src/components/sheets/sheets-stage.tsx")), book2 = bare(read("src/components/sheets/use-workbook.ts")), open = bare(read("src/app/api/sheets/open/route.ts")), one = bare(read("src/app/api/sheets/[id]/route.ts")), build = bare(read("src/app/api/sheets/build/route.ts"));
check("a file is opened behind the switch, and no model is asked", /isFeatureOn\("sheets-stage", user\)/.test(open) && !/runCompletion|reserveCredits/.test(open));
check("...which reader it gets goes by its bytes", /looksLikeXlsx\(bytes\)/.test(open) && !/file\.name\.endsWith|\.type ===/.test(open));
check("what was there is kept before it is written over, with the words that asked for it", one.indexOf("keepVersion(o.supabase") > 0 && one.indexOf("keepVersion(o.supabase") < one.indexOf(".update({ title, books") && /everyMinutes: note \? undefined : SITTING_MINUTES/.test(one));
check("only the cells that were asked about go to the model, and the other tabs by name and headings", /stage \? otherSheets\(body\.others\) : ""/.test(build) && /stage \? CHANGE_SHEET_TOOL : BUILD_SHEET_TOOL/.test(build));
check("every change is a step back", /past\.current = \[\.\.\.past\.current\.slice\(-STEPS \+ 1\), before\]/.test(book2) && !/setBooks\(/.test(page));
check("one write at a time, and the newest last", /while \(busy\.current\) await busy\.current/.test(book2) && /ok && dirty\.current \? save\(\) : ok/.test(book2));
check("what one person copies here is pasted with its formulas following", /own \? shiftFormula\(v, r - \(own\.row \+ fr\), c - \(own\.col \+ fc\)\) : v/.test(page));
check("the charts go into the Excel file too", /charts: chartsForFile\(extras\.charts, n\)/.test(page));
process.exit(end() > 0 ? 1 : 0);
