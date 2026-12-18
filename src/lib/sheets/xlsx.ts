/**
 * A SHEET AS AN EXCEL FILE (.xlsx), WITH ITS FORMULAS (the owner's «28.
 * SHEETS», Κομμάτι 8: «exported to xlsx and csv with the formulas intact»;
 * built 2026-12-17).
 *
 * WRITTEN HERE, NOT WITH A LIBRARY — the reason lib/documents/docx.ts
 * gives: an .xlsx is a zip of a few XML parts, lib/websites/zip-store.ts
 * already writes the zip, and a dependency would be one more thing in the
 * path of a file built from text a model wrote. The parts below are the
 * minimum Excel, LibreOffice Calc, Numbers and Google Sheets all open.
 *
 * A FORMULA STAYS A FORMULA. A cell typed «=SUM(B1:B4)» is written as
 * `<f>SUM(B1:B4)</f>` with the value IONEXA worked out beside it (`<v>`),
 * so the file shows the right number the moment it opens, and Excel is
 * told to work every formula out again on load (`fullCalcOnLoad`) — its
 * own engine has the last word, exactly as if it had been typed there.
 *
 * Pure: scripts/tests/sheets-engine.itest.mjs builds one and reads it back.
 */
import { zipStore } from "@/lib/websites/zip-store";
import { columnLetters, evaluate, parseRef, type CellValue, type SheetData } from "@/lib/sheets/engine";

export type SheetForFile = { name: string; data: SheetData };

const enc = new TextEncoder();
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    // XML 1.0 refuses most control characters; a model's text can carry one.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

/** Excel's own rule for a tab's name: 31 characters, none of []:*?/\, never empty, never twice. */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    let base = raw.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || `Sheet${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) {
      const tail = ` (${n})`;
      base = base.slice(0, 31 - tail.length);
      name = `${base}${tail}`;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

/**
 * HOW IT LOOKS WHEN IT OPENS (2026-12-18 review: the first files opened
 * with every column at Excel's default width — Greek labels cut off — and
 * nothing to tell the header from the rows). Four styles, in styles.xml:
 * 0 plain, 1 bold (the header row), 2 a number with two decimals and
 * thousands, 3 both. Widths follow the longest shown value per column.
 */
const PLAIN = 0;
const BOLD = 1;
const MONEY = 2;

function cellXml(ref: string, raw: string, value: CellValue, style: number): string {
  const s = style ? ` s="${style}"` : "";
  if (raw.startsWith("=")) {
    const f = `<f>${esc(raw.slice(1))}</f>`;
    if (typeof value === "number") return `<c r="${ref}"${s}>${f}<v>${value}</v></c>`;
    if (typeof value === "boolean") return `<c r="${ref}"${s} t="b">${f}<v>${value ? 1 : 0}</v></c>`;
    if (typeof value === "string" && value.startsWith("#")) return `<c r="${ref}"${s} t="e">${f}<v>${esc(value)}</v></c>`;
    return `<c r="${ref}"${s} t="str">${f}<v>${esc(value === null ? "" : String(value))}</v></c>`;
  }
  if (typeof value === "number") return `<c r="${ref}"${s}><v>${value}</v></c>`;
  if (typeof value === "boolean") return `<c r="${ref}"${s} t="b"><v>${value ? 1 : 0}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(raw)}</t></is></c>`;
}

/** Row 1 is a header when every cell in it is text (no number, no formula) and rows follow. */
export function hasHeaderRow(data: SheetData): boolean {
  let first = 0;
  let below = false;
  for (const ref of Object.keys(data)) {
    const at = parseRef(ref);
    if (!at || data[ref] === "") continue;
    if (at.row === 1) {
      const raw = data[ref].trim();
      if (raw.startsWith("=") || (raw !== "" && Number.isFinite(Number(raw)))) return false;
      first++;
    } else below = true;
  }
  return first > 0 && below;
}

function sheetXml(data: SheetData): string {
  const values = evaluate(data);
  const header = hasHeaderRow(data);
  const byRow = new Map<number, { col: number; ref: string }[]>();
  const widths = new Map<number, number>();
  for (const ref of Object.keys(data)) {
    if (data[ref] === "") continue;
    const at = parseRef(ref);
    if (!at) continue;
    (byRow.get(at.row) ?? byRow.set(at.row, []).get(at.row)!).push({ col: at.col, ref: ref.toUpperCase() });
    const v = values[ref.toUpperCase()] ?? null;
    const shown = typeof v === "number" && !Number.isInteger(v) ? v.toFixed(2).length + 3 : String(v ?? data[ref]).length;
    widths.set(at.col, Math.max(widths.get(at.col) ?? 0, shown));
  }
  const rows = [...byRow.keys()].sort((a, b) => a - b).map((r) => {
    const cells = byRow
      .get(r)!
      .sort((a, b) => a.col - b.col)
      .map(({ ref }) => {
        const v = values[ref] ?? null;
        const style = (header && r === 1 ? BOLD : PLAIN) + (typeof v === "number" && !Number.isInteger(v) ? MONEY : 0);
        return cellXml(ref, data[ref], v, style);
      })
      .join("");
    return `<row r="${r}">${cells}</row>`;
  });
  const cols = [...widths.keys()].sort((a, b) => a - b).map((c) => `<col min="${c}" max="${c}" width="${Math.min(60, Math.max(9, widths.get(c)! + 2))}" customWidth="1"/>`);
  const views = header ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${views}${cols.length ? `<cols>${cols.join("")}</cols>` : ""}<sheetData>${rows.join("")}</sheetData></worksheet>`;
}

/** The workbook, every sheet in order, as the bytes of an .xlsx. */
export function buildXlsx(sheets: SheetForFile[]): Uint8Array {
  const list = sheets.length ? sheets : [{ name: "Sheet1", data: {} }];
  const names = sheetNames(list.map((s) => s.name));
  const files: { name: string; data: Uint8Array }[] = [
    {
      name: "[Content_Types].xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list
          .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
          .join("")}</Types>`,
      ),
    },
    {
      name: "_rels/.rels",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
    },
    {
      name: "xl/workbook.xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names
          .map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
          .join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
      ),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
          .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
          .join("")}<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
      ),
    },
    {
      name: "xl/styles.xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" fontId="1" numFmtId="164" applyFont="1" applyNumberFormat="1"/></cellXfs></styleSheet>`,
      ),
    },
    ...list.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(s.data)) })),
  ];
  return zipStore(files);
}

/**
 * The shown values of one sheet as rows, top-left to the last filled cell —
 * what the CSV download hands to lib/download/table-csv.ts, the one CSV
 * exporter, which defuses every cell before it quotes it.
 */
export function sheetRows(data: SheetData): (string | number | null)[][] {
  const values = evaluate(data);
  let maxRow = 0;
  let maxCol = 0;
  for (const ref of Object.keys(data)) {
    const at = parseRef(ref);
    if (at && data[ref] !== "") {
      maxRow = Math.max(maxRow, at.row);
      maxCol = Math.max(maxCol, at.col);
    }
  }
  const rows: (string | number | null)[][] = [];
  for (let r = 1; r <= maxRow; r++) {
    const row: (string | number | null)[] = [];
    for (let c = 1; c <= maxCol; c++) {
      const v = values[`${columnLetters(c)}${r}`] ?? null;
      row.push(typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : v);
    }
    rows.push(row);
  }
  return rows;
}
