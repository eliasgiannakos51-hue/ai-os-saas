/*
 * AN EXCEL FILE AND A CSV, OPENED IN SHEETS (src/lib/sheets/open.ts): real bytes in, a workbook
 * with its formulas alive out. An itest because the engine is a package that only
 * loadTsWithDeps can bundle. When LibreOffice is on the machine it writes one of the files.
 *
 * Run: node scripts/tests/sheets-open.itest.mjs
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { loadTsWithDeps } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const O = await loadTsWithDeps("src/lib/sheets/open.ts", { allowServerOnly: true }), X = await loadTsWithDeps("src/lib/sheets/xlsx.ts"), G = await loadTsWithDeps("src/lib/sheets/engine.ts"), F = await loadTsWithDeps("src/lib/sheets/functions.ts");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A zip with these parts, squeezed, as Excel writes one. */
function zip(parts) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const local = [], central = [];
  let at = 0;
  for (const [name, text] of Object.entries(parts)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), n = Buffer.from(name), head = Buffer.alloc(30), dir = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8); head.writeUInt32LE(crc(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(crc(raw), 16); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(at, 42);
    local.push(head, n, data); central.push(dir, n); at += 30 + n.length + data.length;
  }
  const c = Buffer.concat(central), tail = Buffer.alloc(22);
  tail.writeUInt32LE(0x06054b50, 0); tail.writeUInt16LE(central.length / 2, 8); tail.writeUInt16LE(central.length / 2, 10); tail.writeUInt32LE(c.length, 12); tail.writeUInt32LE(at, 16);
  return Buffer.concat([...local, c, tail]);
}
const wb = (names) => `<workbook xmlns:r="r"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;
const rels = (n) => `<Relationships>${Array.from({ length: n }, (_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`;
const sheet = (cells) => `<worksheet><cols><col min="1" max="2" width="12"/></cols><sheetData><row r="1">${cells}</row></sheetData></worksheet>`;

console.log("== 1. what we write, we open as it was ==");
const first = { A1: "Έξοδο", B1: "Ποσό", A2: "Ενοίκιο & κοινόχρηστα", B2: "450.5", A3: "007", B3: "80", B4: "=SUM(B2:B3)", B5: "=ROUND(B4*1.24,2)", C1: '=IF(B4>500,"πολλά","λίγα")' }, second = { A1: "='Έξοδα 2027'!B4" };
const own = O.openXlsx(Buffer.from(X.buildXlsx([{ name: "Έξοδα 2027", data: first }, { name: "Σύνοψη", data: second }])));
check("the tabs with their names, every formula a formula, across the sheets too", own.ok && same(own.names, ["Έξοδα 2027", "Σύνοψη"]) && own.sheets[0].B4 === "=SUM(B2:B3)" && own.sheets[0].C1 === first.C1 && own.sheets[1].A1 === second.A1 && own.kept === 0, own);
check("...and its words and numbers", own.sheets[0].A2 === first.A2 && own.sheets[0].B2 === "450.5" && own.sheets[0].A3 === "007", own.sheets[0]);

console.log("\n== 2. what Excel writes that we do not ==");
const shared = zip({
  "xl/workbook.xml": wb(["Φύλλο1", "Κρυφό &amp; άλλο"]), "xl/_rels/workbook.xml.rels": rels(2),
  "xl/sharedStrings.xml": `<sst><si><t>Τιμή</t></si><si><r><t>Σύν</t></r><r><t>ολο</t></r></si><si><t>=όχι τύπος</t></si></sst>`,
  "xl/styles.xml": `<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
  "xl/worksheets/sheet1.xml": sheet(`<c r="A1" t="s"><v>0</v></c><c r="A2"><v>10</v></c><c r="A3"><v>20</v></c><c r="B1" t="s"><v>1</v></c><c r="B2"><f t="shared" ref="B2:B4" si="0">A2*$A$3</f><v>200</v></c><c r="B3"><f t="shared" si="0"/><v>400</v></c><c r="C1" t="s"><v>2</v></c><c r="C2" s="1"><v>46388</v></c><c r="C3" s="1"/><c r="D1"><f>_xlfn.BETA.NOSUCH(A2:A3)</f><v>10</v></c><c r="D2"><f>D1*2</f><v>20</v></c><c r="D3"><f>TODAY()</f><v>40000</v></c><c r="D4" t="e"><f>1/0</f><v>#DIV/0!</v></c><c r="D5"><f>C2+1</f><v>46389</v></c><c r="E1" t="b"><v>1</v></c><c r="E2"><v>1E-3</v></c><c r="E3"><v>12345678.9</v></c><c r="AB1"><v>5</v></c>`),
  "xl/worksheets/sheet2.xml": sheet(`<c r="A1"><f>Φύλλο1!B3/2</f><v>200</v></c>`),
  "xl/vbaProject.bin": "Sub AutoOpen()",
});
const e = O.openXlsx(shared), s = e.sheets?.[0] ?? {};
check("a formula Excel writes once for many cells is each cell's own", s.B2 === "=A2*$A$3" && s.B3 === "=A3*$A$3", s);
check("rich words are whole, and words that start with = are not a formula", s.B1 === "Σύνολο" && s.C1 === " =όχι τύπος");
check("a date is a date", s.C2 === "2027-01-01" && !("C3" in s), s.C2);
check("a formula this engine does not know, and one that adds to a date, stay the numbers Excel had; it says how many", s.D1 === "10" && s.D5 === "46389" && e.kept === 2, [s.D1, s.D5, e.kept]);
check("...and what reads them is still alive", s.D2 === "=D1*2");
check("today is let be, and an error that is an error there too is still its formula", s.D3 === "=TODAY()" && s.D4 === "=1/0");
check("true, small and large numbers", s.E1 === "TRUE" && s.E2 === "0.001" && s.E3 === "12345678.9", [s.E2, s.E3]);
check("a column past the last one is left out, and it is said", e.cut === true && !("AB1" in s));
check("another sheet's name is read and its formula reads the first", e.names[1] === "Κρυφό & άλλο" && e.sheets[1].A1 === "=Φύλλο1!B3/2");
const worked = G.evaluateBook(e.names.map((name, i) => ({ name, data: e.sheets[i] })));
check("every number on the page is the number that was in the file", worked[0].B3 === 400 && worked[0].D2 === 20 && worked[1].A1 === 200 && worked[0].D4 === "#DIV/0!", worked);

console.log("\n== 3. text files ==");
const greek = Buffer.from([0xc5, 0xdf, 0xe4, 0xef, 0xf2, 0x3b, 0xd4, 0xe9, 0xec, 0xde, 0x0d, 0x0a, 0xca, 0xe1, 0xf6, 0xdd, 0xf2, 0x3b, 0x31, 0x2e, 0x32, 0x33, 0x34, 0x2c, 0x35, 0x30]);
const csv = O.openCsv(O.decodeText(greek, "el"), true);
check("what a Greek Excel saves, in its own letters and with its commas", csv.ok && same(csv.sheets[0], { A1: "Είδος", B1: "Τιμή", A2: "Καφές", B2: "1234.50" }), csv);
const english = O.openCsv(O.decodeText(Buffer.from('name,price\n"Tea, green","1,234.50"\nשלום,3\nمرحبا,4\n中文名称,5\n'), "en"), false);
check("UTF-8 with commas between and quotes around, whatever way the words run", same(english.sheets[0], { A1: "name", B1: "price", A2: "Tea, green", B2: "1234.50", A3: "שלום", B3: "3", A4: "مرحبا", B4: "4", A5: "中文名称", B5: "5" }), english);
check("a formula in a text file is words, never run", O.openCsv('=HYPERLINK("x"),1', false).sheets[0].A1.startsWith(" ="));
check("nothing, and not a sheet, are told apart", O.openCsv("  \n", false).reason === "empty" && O.openXlsx(Buffer.from("PK\u0003\u0004 όχι")).reason === "not_a_sheet" && O.openXlsx(zip({ "word/document.xml": "<w/>" })).reason === "not_a_sheet");

console.log("\n== 4. a file another program wrote ==");
const office = ["soffice", "libreoffice"].map((n) => { try { return execFileSync("which", [n]).toString().trim(); } catch { return ""; } }).find(Boolean);
if (office) {
  const dir = mkdtempSync(path.join(tmpdir(), "sheets-open-"));
  writeFileSync(path.join(dir, "a.csv"), 'Είδος,Τιμή,Τεμάχια,Σύνολο\nΚαφές,2.5,4,=B2*C2\nΤσάι,3,2,=B3*C3\n,,,=SUM(D2:D3)\n');
  try { execFileSync(office, ["--headless", "--convert-to", "xlsx:Calc MS Excel 2007 XML", "--infilter=CSV:44,34,76,1,,0,false,true,false,false,false,-1", "--outdir", dir, path.join(dir, "a.csv")], { timeout: 90_000, stdio: "ignore" }); } catch { /* said below */ }
  const file = path.join(dir, "a.xlsx"), lo = existsSync(file) ? O.openXlsx(readFileSync(file)) : null;
  check("LibreOffice's own .xlsx opens with its formulas", lo?.ok === true && /^=/.test(lo.sheets[0].D2 ?? "") && G.evaluateBook([{ name: lo.names[0], data: lo.sheets[0] }])[0].D4 === 16, lo);

  // The owner's own bar: thirty formulas that come to what another spreadsheet makes of them. Only
  // the formulas are given to it, without what they come to here.
  const given = { A1: 12, A2: 7.5, A3: -3, A4: 40, A5: 0.24, A6: 7 }, words = { B1: "Καφές", B2: "τσάι", B3: "Καφές", B4: "Κακάο" };
  const thirty = ["SUM(A1:A6)", "AVERAGE(A1:A6)", "MIN(A1:A6)", "MAX(A1:A6)", "COUNT(A1:B6)", "COUNTA(A1:B6)", 'COUNTIF(B1:B4,"Καφές")', 'SUMIF(B1:B4,"Καφές",A1:A4)', 'AVERAGEIF(B1:B4,"Καφές",A1:A4)', 'IF(A1>A2,"ναι","όχι")', "IFERROR(A1/0,99)", "ROUND(A4*A5,1)", "ROUNDUP(A2,0)", "ROUNDDOWN(A2,0)", "ABS(A3)", "INT(A3/2)", "MOD(A4,A6)", "POWER(A6,2)", "SQRT(A4)", "PRODUCT(A1:A2)", "VLOOKUP(12,A1:B4,2,FALSE)", "INDEX(B1:B4,2)", 'MATCH("Κακάο",B1:B4,0)', "AND(A1>1,A2>1)", "OR(A3>1,A1>100)", "NOT(A1>1)", 'CONCATENATE(B1," ",A6)', "LEFT(B1,3)", "RIGHT(B1,2)", "MID(B4,2,2)", "LEN(B2)", "UPPER(\"abc\")", "PMT(A5/12,24,-1000)", "A1*(1+A5)-A2^2/3", 'SUMIFS(A1:A4,B1:B4,"Καφές",A1:A4,">0")', "SUMPRODUCT(A1:A2,A4:A5)", "YEAR(DATE(2027,2,29))", "TRUNC(A2)", "CEILING(A2,2)", "FLOOR(A2,2)",
    "MEDIAN(A1:A6)", "LARGE(A1:A6,2)", "SMALL(A1:A6,2)", "RANK(A2,A1:A6)", "RANK(A2,A1:A6,1)", "STDEV(A1:A6)", "STDEVP(A1:A6)", "VAR(A1:A6)", "PERCENTILE(A1:A6,0.3)", "QUARTILE(A1:A6,1)", 'MAXIFS(A1:A4,B1:B4,"Καφές")', 'MINIFS(A1:A4,B1:B4,"Καφές")', "COUNTBLANK(A1:B6)", "MATCH(20,A5:A6,1)", 'MATCH("Κα*",B1:B4,0)', 'SUBSTITUTE(B1,"φ","Φ")', 'SUBSTITUTE("αβαβ","α","ω",2)', 'TEXTJOIN("-",TRUE,B1:B6)', 'SWITCH(A6,1,"ένα",7,"επτά","άλλο")', "CHOOSE(2,A1,A2,A3)", "FV(0.01,12,-100)", "PV(0.01,12,-100)", "NPER(0.01,-100,1000)", "NPV(0.1,-100,60,70)", "IPMT(0.01,3,12,1000)", "PPMT(0.01,3,12,1000)", "PMT(0,10,1000)", "SUBTOTAL(9,A1:A6)", "STDEV.S(A1:A6)", "QUARTILE.INC(A1:A6,3)", 'VALUE("12.5")', "SUM(A1,2,3)", 'IFERROR(VLOOKUP("λείπει",B1:B4,1,FALSE),"—")', "ISERROR(C11+1)", "SUMPRODUCT((B1:B4=\"Καφές\")*A1:A4)", "SUMPRODUCT(--(A1:A6>5),A1:A6)", "B1=UPPER(B3)", "B1<>B2", "AVERAGE(A1:A3,10)", 'INDEX(A1:A4,MATCH("τσάι",B1:B4,0))', "EOMONTH(DATE(2027,1,15),0)", "WEEKDAY(DATE(2027,1,1),2)", 'TEXT(0.256,"0.0%")'];
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const book = zip({
    "[Content_Types].xml": '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels": '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${thirty.map((f, i) => { const r = i + 1, n = given[`A${r}`], w = words[`B${r}`]; return `<row r="${r}">${n === undefined ? "" : `<c r="A${r}"><v>${n}</v></c>`}${w === undefined ? "" : `<c r="B${r}" t="inlineStr"><is><t>${w}</t></is></c>`}<c r="C${r}"><f>${esc(F.forExcel(f))}</f></c></row>`; }).join("")}</sheetData></worksheet>`,
  });
  const two = mkdtempSync(path.join(tmpdir(), "sheets-thirty-"));
  writeFileSync(path.join(two, "t.xlsx"), book);
  try { execFileSync(office, ["--headless", "--convert-to", "csv:Text - txt - csv (StarCalc):59,34,76,1,,0,false,false,false", "--outdir", two, path.join(two, "t.xlsx")], { timeout: 90_000, stdio: "ignore" }); } catch { /* said below */ }
  const theirs = existsSync(path.join(two, "t.csv")) ? readFileSync(path.join(two, "t.csv"), "utf8").trim().split(/\r?\n/).map((l) => l.split(";").slice(2).join(";").replace(/^"|"$/g, "")) : [];
  const ours = G.evaluate({ ...Object.fromEntries(Object.entries({ ...given, ...words }).map(([k, v]) => [k, String(v)])), ...Object.fromEntries(thirty.map((f, i) => [`C${i + 1}`, `=${f}`])) });
  const off = thirty.flatMap((f, i) => { const a = ours[`C${i + 1}`], b = theirs[i] ?? "(nothing)", number = Number(b); return (typeof a === "number" ? b !== "" && Number.isFinite(number) && Math.abs(a - number) < 1e-6 * Math.max(1, Math.abs(a)) : typeof a === "boolean" ? b.toUpperCase() === String(a).toUpperCase() : a === b) ? [] : [`${f}: here ${a}, there ${b}`]; });
  check(`${thirty.length} formulas come to what LibreOffice makes of them`, theirs.length === thirty.length && off.length === 0, off);
} else console.log("  (LibreOffice is not on this machine: its file is not tried)");
process.exit(end() > 0 ? 1 : 0);
