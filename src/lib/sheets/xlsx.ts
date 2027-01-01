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
import { columnLetters, evaluate, evaluateBook, parseRef, type CellValue, type SheetData } from "@/lib/sheets/engine";

/**
 * A CHART INSIDE THE FILE (2026-12-18, the owner's list: «Excel: γραφήματα»).
 * A real Excel chart (DrawingML), drawn from cell ranges — so it follows the
 * cells when they change — with the values it shows today cached beside the
 * ranges, so a viewer that does not recalculate still draws it.
 * Ranges are on this sheet («A2:A13») or name another («Δεδομένα!B2:B13»).
 */
export type ChartSpec = {
  kind: "column" | "bar" | "line" | "pie";
  title: string;
  categories: string;
  series: { name: string; values: string }[];
  /** Top-left cell the chart sits at; beside the table when not given. */
  at?: string;
};
export const CHART_KINDS = ["column", "bar", "line", "pie"] as const;
/** Series and slice colours, in order: distinct, readable on white. */
const PALETTE = ["2563EB", "F59E0B", "10B981", "EF4444", "8B5CF6", "06B6D4", "EC4899", "84CC16"];
export const MAX_CHARTS = 4;
export const MAX_SERIES = 6;

/** `text`: cells that are words whatever they look like — a phone that starts with 0, or «=…» somebody typed into a form. Never counted, never a formula. */
export type SheetForFile = { name: string; data: SheetData; text?: ReadonlySet<string>; charts?: ChartSpec[] };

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

function sheetXml(data: SheetData, values: Record<string, CellValue> = evaluate(data), drawing = false, text?: ReadonlySet<string>): string {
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
        const words = text?.has(ref), v = words ? null : (values[ref] ?? null);
        if (words) return `<c r="${ref}"${header && r === 1 ? ` s="${BOLD}"` : ""} t="inlineStr"><is><t xml:space="preserve">${esc(data[ref])}</t></is></c>`;
        const style = (header && r === 1 ? BOLD : PLAIN) + (typeof v === "number" && !Number.isInteger(v) ? MONEY : 0);
        return cellXml(ref, data[ref], v, style);
      })
      .join("");
    return `<row r="${r}">${cells}</row>`;
  });
  const cols = [...widths.keys()].sort((a, b) => a - b).map((c) => `<col min="${c}" max="${c}" width="${Math.min(60, Math.max(9, widths.get(c)! + 2))}" customWidth="1"/>`);
  const views = header ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${views}${cols.length ? `<cols>${cols.join("")}</cols>` : ""}<sheetData>${rows.join("")}</sheetData>${drawing ? '<drawing r:id="rId1"/>' : ""}</worksheet>`;
}

/** A range as a chart reads it: «'Name'!$A$2:$A$13»; null when it is not one. */
export function chartRange(range: string, ownSheet: string): { sheet: string; from: { row: number; col: number }; to: { row: number; col: number }; ref: string } | null {
  const m = /^(?:'?([^'!]+)'?!)?\$?([A-Z]{1,2})\$?(\d{1,5})(?::\$?([A-Z]{1,2})\$?(\d{1,5}))?$/i.exec(range.trim());
  if (!m) return null;
  const sheet = (m[1] ?? ownSheet).trim();
  const from = parseRef(`${m[2]}${m[3]}`.toUpperCase());
  const to = parseRef(`${m[4] ?? m[2]}${m[5] ?? m[3]}`.toUpperCase());
  if (!from || !to || to.row < from.row || to.col < from.col || (to.row - from.row + 1) * (to.col - from.col + 1) > 5000) return null;
  const abs = (p: { row: number; col: number }) => `$${columnLetters(p.col)}$${p.row}`;
  return { sheet, from, to, ref: `'${sheet.replace(/'/g, "''")}'!${abs(from)}:${abs(to)}` };
}

function chartXml(spec: ChartSpec, own: string, valuesOf: (sheet: string) => Record<string, CellValue> | undefined): string | null {
  const cats = chartRange(spec.categories, own);
  if (!cats) return null;
  const cells = (r: NonNullable<ReturnType<typeof chartRange>>) => {
    const vals = valuesOf(r.sheet) ?? {};
    const out: CellValue[] = [];
    for (let row = r.from.row; row <= r.to.row; row++) for (let col = r.from.col; col <= r.to.col; col++) out.push(vals[`${columnLetters(col)}${row}`] ?? null);
    return out;
  };
  const catVals = cells(cats);
  const series = spec.series.slice(0, spec.kind === "pie" ? 1 : MAX_SERIES).map((sr, i) => {
    const r = chartRange(sr.values, own);
    if (!r) return "";
    const nums = cells(r);
    const pts = nums.map((v, j) => (typeof v === "number" ? `<c:pt idx="${j}"><c:v>${v}</c:v></c:pt>` : "")).join("");
    const catPts = catVals.map((v, j) => `<c:pt idx="${j}"><c:v>${esc(v === null ? "" : String(v))}</c:v></c:pt>`).join("");
    // Colours written out: a chart with none is drawn empty by some readers
    // (LibreOffice drew the axes and no bars, 2026-12-18).
    const fill = (hex: string) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
    const look = spec.kind === "line" ? `<c:spPr><a:ln w="28575">${fill(PALETTE[i % PALETTE.length])}</a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${fill(PALETTE[i % PALETTE.length])}</c:spPr></c:marker>` : `<c:spPr>${fill(PALETTE[i % PALETTE.length])}</c:spPr>`;
    const slices = spec.kind === "pie" ? catVals.map((_, j) => `<c:dPt><c:idx val="${j}"/><c:bubble3D val="0"/><c:spPr>${fill(PALETTE[j % PALETTE.length])}<a:ln>${fill("FFFFFF")}</a:ln></c:spPr></c:dPt>`).join("") : "";
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${esc(sr.name.slice(0, 80))}</c:v></c:tx>${look}${slices}<c:cat><c:strRef><c:f>${esc(cats.ref)}</c:f><c:strCache><c:ptCount val="${catVals.length}"/>${catPts}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>${esc(r.ref)}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${nums.length}"/>${pts}</c:numCache></c:numRef></c:val>${spec.kind === "line" ? '<c:smooth val="0"/>' : ""}</c:ser>`;
  }).filter(Boolean);
  if (series.length === 0) return null;
  const axes = '<c:axId val="500000001"/><c:axId val="500000002"/>';
  const plot =
    spec.kind === "pie"
      ? `<c:pieChart><c:varyColors val="1"/>${series.join("")}<c:firstSliceAng val="0"/></c:pieChart>`
      : spec.kind === "line"
        ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series.join("")}<c:marker val="1"/>${axes}</c:lineChart>`
        : `<c:barChart><c:barDir val="${spec.kind === "bar" ? "bar" : "col"}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${series.join("")}<c:gapWidth val="80"/>${axes}</c:barChart>`;
  const axisXml =
    spec.kind === "pie"
      ? ""
      : `<c:catAx><c:axId val="500000001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${spec.kind === "bar" ? "l" : "b"}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:tickLblPos val="nextTo"/><c:crossAx val="500000002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/></c:catAx><c:valAx><c:axId val="500000002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${spec.kind === "bar" ? "b" : "l"}"/><c:majorGridlines/><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:tickLblPos val="nextTo"/><c:crossAx val="500000001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>${esc(spec.title.slice(0, 120))}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}${axisXml}</c:plotArea><c:legend><c:legendPos val="${spec.kind === "pie" ? "r" : "b"}"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
}

/** Where a chart sits: its own cell, or to the right of the table, one under another. */
function anchorOf(spec: ChartSpec, data: SheetData, n: number): { col: number; row: number } {
  const at = spec.at ? parseRef(spec.at.toUpperCase()) : null;
  if (at) return { col: at.col - 1, row: at.row - 1 };
  let maxCol = 0;
  for (const ref of Object.keys(data)) maxCol = Math.max(maxCol, parseRef(ref)?.col ?? 0);
  return { col: maxCol + 1, row: 1 + n * 18 };
}

/** The workbook, every sheet in order, as the bytes of an .xlsx. */
export function buildXlsx(sheets: SheetForFile[]): Uint8Array {
  const list = sheets.length ? sheets : [{ name: "Sheet1", data: {} }];
  const names = sheetNames(list.map((s) => s.name));
  // Worked out together, so a sheet's SUMIFS over another sheet is cached right.
  const values = evaluateBook(list.map((s, i) => ({ name: names[i], data: s.text ? Object.fromEntries(Object.entries(s.data).filter(([ref]) => !s.text!.has(ref))) : s.data })));
  const valuesOf = (sheet: string) => values[names.findIndex((n) => n.toLowerCase() === sheet.toLowerCase())];

  // Charts: per sheet, the ones whose ranges resolve.
  let chartNo = 0;
  const drawings: { sheet: number; xml: string; charts: { file: string; xml: string }[] }[] = [];
  list.forEach((s, i) => {
    const made = (s.charts ?? []).slice(0, MAX_CHARTS).map((spec) => chartXml(spec, names[i], valuesOf)).map((xml, k) => ({ xml, spec: (s.charts ?? [])[k] }));
    const charts = made.filter((c): c is { xml: string; spec: ChartSpec } => !!c.xml);
    if (charts.length === 0) return;
    const anchors = charts.map((c, k) => {
      const a = anchorOf(c.spec, s.data, k);
      return `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${a.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${a.col + 8}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a.row + 16}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${k + 2}" name="Chart ${k + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId${k + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
    });
    drawings.push({
      sheet: i,
      xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors.join("")}</xdr:wsDr>`,
      charts: charts.map((c) => ({ file: `chart${++chartNo}.xml`, xml: c.xml })),
    });
  });
  const drawingOf = (i: number) => drawings.findIndex((d) => d.sheet === i);

  const files: { name: string; data: Uint8Array }[] = [
    {
      name: "[Content_Types].xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list
          .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
          .join("")}${drawings
          .map((d, k) => `<Override PartName="/xl/drawings/drawing${k + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>${d.charts.map((c) => `<Override PartName="/xl/charts/${c.file}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`).join("")}`)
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
    ...list.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(s.data, values[i], drawingOf(i) >= 0, s.text)) })),
    ...drawings.flatMap((d, k) => [
      { name: `xl/worksheets/_rels/sheet${d.sheet + 1}.xml.rels`, data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${k + 1}.xml"/></Relationships>`) },
      { name: `xl/drawings/drawing${k + 1}.xml`, data: enc.encode(d.xml) },
      { name: `xl/drawings/_rels/drawing${k + 1}.xml.rels`, data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${d.charts.map((c, j) => `<Relationship Id="rId${j + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/${c.file}"/>`).join("")}</Relationships>`) },
      ...d.charts.map((c) => ({ name: `xl/charts/${c.file}`, data: enc.encode(c.xml) })),
    ]),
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
