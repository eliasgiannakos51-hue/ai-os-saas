/**
 * SHEETS FROM A DESCRIPTION, AND CHANGES IN WORDS (the owner's «28.
 * SHEETS», Κομμάτι 3 and 6: «χτισμένος από περιγραφή, αλλάζει επιλέγοντας
 * κελιά και λέγοντας «πρόσθεσε ΦΠΑ 24%»»; built 2026-12-17).
 *
 * The model is handed the sheet as it is (its non-empty cells) and the
 * person's words, and answers with the CELLS TO SET — a value or a
 * formula each, an empty value to clear one. Nothing it sends is trusted:
 * `readBuild` keeps only real references inside the grid, caps every value
 * and the count, and drops anything else. The totals are never typed by
 * the model: the prompt asks for formulas, so they are worked out by
 * lib/sheets/engine.ts here and by Excel itself in the file.
 *
 * Pure: scripts/tests/sheets-build.test.mjs runs readBuild and the prompt builders.
 */
import { parseRef } from "@/lib/sheets/refs";
import type { SheetData } from "@/lib/sheets/engine";
import { asChart, type KeptChart } from "@/lib/sheets/extras";

export const SHEET_BUILD_MODEL = "claude-sonnet-4-6";
export const SHEET_BUILD_MAX_TOKENS = 12000;
/** Cells one answer may set; the current sheet handed to the model is capped the same. */
export const MAX_CELLS = 3000;
export const MAX_VALUE = 1000;
export const MAX_SAID = 4000;
/** Inside the grid the screen draws (lib/sheets/grid.ts: 10.000 rows × A…Z). */
const MAX_ROW = 10000;
const MAX_COL = 26;

export const BUILD_SHEET_TOOL = {
  name: "set_cells",
  description: "Set the cells of the spreadsheet. Totals and anything computed are FORMULAS, never typed numbers.",
  inputSchema: {
    type: "object" as const,
    properties: {
      reply: { type: "string", description: "One or two sentences to the person, in their language: what the sheet now does." },
      cells: {
        type: "array",
        description: "Every cell to set. value is the text, a number (\"450\", \"0.24\") or a formula starting with = (\"=SUM(B2:B9)\"). An empty value clears the cell.",
        items: {
          type: "object",
          properties: { ref: { type: "string", description: "A1-style, columns A–Z, rows 1–10000" }, value: { type: "string" } },
          required: ["ref", "value"],
        },
      },
    },
    required: ["reply", "cells"],
  },
};

/**
 * THE SAME, WITH A CHART AND A NAME (switch "sheets-stage"): «κάνε το γράφημα» is answered with
 * which cells it stands on, and the page draws it from them; the workbook is called what it is
 * about and not by its first cell.
 */
export const CHANGE_SHEET_TOOL = {
  ...BUILD_SHEET_TOOL,
  inputSchema: {
    ...BUILD_SHEET_TOOL.inputSchema,
    properties: {
      ...BUILD_SHEET_TOOL.inputSchema.properties,
      title: { type: "string", description: "What this workbook is, in two to five words in the person's language. Only when it is new; empty otherwise." },
      charts: {
        type: "array",
        description: "Only when a chart is asked for. Up to 2.",
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["column", "bar", "line", "pie"] },
            title: { type: "string" },
            categories: { type: "string", description: "The cells with the names, one column, without the heading: A2:A9" },
            name: { type: "string", description: "What the numbers are." },
            values: { type: "string", description: "The cells with the numbers, one column, the same rows, without the heading and without the total: C2:C9" },
          },
          required: ["kind", "title", "categories", "name", "values"],
        },
      },
    },
  },
};
export function readAsked(input: unknown, sheet: number): { title: string; charts: KeptChart[] } {
  const o = (input ?? {}) as { title?: unknown; charts?: unknown };
  const charts = (Array.isArray(o.charts) ? o.charts.slice(0, 2) : []).flatMap((raw) => {
    const c = raw as { name?: unknown; values?: unknown } | null, chart = asChart({ ...(raw as object), series: [{ name: c?.name, values: c?.values }] }, sheet, "");
    return chart ? [chart] : [];
  });
  return { title: typeof o.title === "string" ? o.title.trim().slice(0, 120) : "", charts };
}
/** The other tabs of the workbook, by name and first row, so a formula may read them. */
export const MAX_OTHERS = 1500;
export function otherSheets(raw: unknown): string {
  if (!Array.isArray(raw)) return "";
  const lines = raw.slice(0, 15).flatMap((x) => {
    const o = x as { name?: unknown; head?: unknown; rows?: unknown };
    return typeof o?.name === "string" && typeof o.head === "string" ? [`'${o.name.slice(0, 31).replace(/'/g, "''")}': ${o.head.replace(/\s+/g, " ").slice(0, 200)} (${Number(o.rows) || 0} rows)`] : [];
  });
  return lines.length > 0 ? `The other sheets of this workbook, which a formula may read as 'Name'!B2:B9:\n${lines.join("\n")}`.slice(0, MAX_OTHERS) : "";
}

export function buildSheetSystemPrompt(language: string): string {
  return [
    "You build and change spreadsheets for a person, as an expert Excel analyst would.",
    `Write every label and the reply in the person's language (code "${language}").`,
    "RULES:",
    "- Row 1 holds the column headings. Data below them. Keep one table tidy, starting at A1, unless the person asks otherwise.",
    "- EVERYTHING COMPUTED IS A FORMULA in Excel syntax with commas between arguments: =SUM(B2:B9), =B2*C2, =IF(D2<E2,\"Παραγγελία\",\"\"), =ROUND(B2*0.24,2), =AVERAGE(), =SUMIF(), =VLOOKUP(). Never type a result you could compute.",
    "- Numbers are plain: 1234.5 (a dot for decimals, no thousands separator, no currency sign inside the value); put the unit in the heading («Ποσό (€)»). A rate is 0.24 or 24%.",
    "- Use realistic example rows when the person asks for a template with data; say in the reply that they are examples to replace.",
    "- When the sheet already has content, change only what the request needs and return ONLY the cells that change (a value of \"\" clears a cell). Keep their formulas consistent: a new row gets the same formulas as the rows around it, and totals' ranges grow to include it.",
    "- A request about the selected cells (given as «Selected: B2:D9») applies to those cells.",
    `- At most ${MAX_CELLS} cells, each value at most ${MAX_VALUE} characters. Columns A–Z only.`,
  ].join("\n");
}

/** The sheet as the model reads it: one non-empty cell per line, «B5 =SUM(B2:B4)». */
export function sheetForPrompt(data: SheetData): string {
  const refs = Object.keys(data)
    .filter((r) => data[r] !== "" && parseRef(r))
    .sort((a, b) => {
      const x = parseRef(a)!;
      const y = parseRef(b)!;
      return x.row - y.row || x.col - y.col;
    })
    .slice(0, MAX_CELLS);
  return refs.map((r) => `${r} ${data[r].slice(0, MAX_VALUE)}`).join("\n");
}

export function buildSheetMessage(said: string, data: SheetData, selected: string | null): string {
  const current = sheetForPrompt(data);
  return [
    current ? `The sheet now (one cell per line):\n${current}` : "The sheet is empty.",
    selected ? `Selected: ${selected}` : "",
    `The person says: ${said}`,
  ].filter(Boolean).join("\n\n");
}

export type BuildResult = { reply: string; cells: SheetData };

/** The model's answer, kept to real cells inside the grid; null when nothing usable came back. */
export function readBuild(input: unknown): BuildResult | null {
  if (!input || typeof input !== "object") return null;
  const o = input as { reply?: unknown; cells?: unknown };
  if (!Array.isArray(o.cells)) return null;
  const cells: SheetData = {};
  let n = 0;
  for (const c of o.cells) {
    if (n >= MAX_CELLS) break;
    const x = c as { ref?: unknown; value?: unknown };
    if (typeof x?.ref !== "string") continue;
    const ref = x.ref.trim().toUpperCase();
    const at = parseRef(ref);
    if (!at || at.row > MAX_ROW || at.col > MAX_COL) continue;
    const value = typeof x.value === "number" ? String(x.value) : typeof x.value === "string" ? x.value : null;
    if (value === null) continue;
    // eslint-disable-next-line no-control-regex
    cells[ref] = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").slice(0, MAX_VALUE);
    n++;
  }
  const reply = typeof o.reply === "string" ? o.reply.trim().slice(0, 600) : "";
  if (n === 0 && !reply) return null;
  return { reply, cells };
}

/** The request body's sheet, capped and cleaned the same way. */
export function readSheetBody(v: unknown): SheetData {
  const out: SheetData = {};
  if (!v || typeof v !== "object") return out;
  let n = 0;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (n >= MAX_CELLS) break;
    const ref = k.toUpperCase();
    const at = parseRef(ref);
    if (!at || at.row > MAX_ROW || at.col > MAX_COL || typeof val !== "string" || val === "") continue;
    out[ref] = val.slice(0, MAX_VALUE);
    n++;
  }
  return out;
}

/**
 * A WHOLE WORKBOOK FOR A FILE (2026-12-18, the owner's list «Excel:
 * δημιουργία, τύποι, Pivot, γραφήματα, μαζική επεξεργασία»): what IOWork's
 * .xlsx is made with (api/iowork/device/make). Up to MAX_BOOK_SHEETS
 * sheets — the data, and a «Σύνοψη» that groups it with SUMIFS/COUNTIFS/
 * AVERAGEIFS, a pivot that recalculates as the data changes — and up to
 * MAX_CHARTS real Excel charts drawn from cell ranges (lib/sheets/xlsx.ts).
 */
export const MAX_BOOK_SHEETS = 5;
export const WORKBOOK_MAX_TOKENS = 20000;

export const WORKBOOK_TOOL = {
  name: "make_workbook",
  description: "The whole Excel workbook: its sheets with their cells, and its charts. Totals and summaries are FORMULAS.",
  inputSchema: {
    type: "object" as const,
    properties: {
      reply: { type: "string", description: "One or two sentences, in the person's language: what the workbook holds." },
      sheets: {
        type: "array",
        description: `1 to ${MAX_BOOK_SHEETS} sheets, in order.`,
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "The tab's name, in the person's language, at most 31 characters, none of []:*?/\\" },
            cells: {
              type: "array",
              items: { type: "object", properties: { ref: { type: "string" }, value: { type: "string" } }, required: ["ref", "value"] },
            },
          },
          required: ["name", "cells"],
        },
      },
      charts: {
        type: "array",
        description: "Up to 4 charts. Ranges are on the chart's own sheet (\"A2:A13\") or name another (\"Δεδομένα!B2:B13\").",
        items: {
          type: "object",
          properties: {
            sheet: { type: "string", description: "The name of the sheet the chart sits on." },
            kind: { type: "string", enum: ["column", "bar", "line", "pie"] },
            title: { type: "string" },
            categories: { type: "string", description: "The labels, e.g. A2:A13" },
            series: { type: "array", items: { type: "object", properties: { name: { type: "string" }, values: { type: "string" } }, required: ["name", "values"] } },
            at: { type: "string", description: "Top-left cell for the chart, beside the table (e.g. E2)." },
          },
          required: ["sheet", "kind", "title", "categories", "series"],
        },
      },
    },
    required: ["reply", "sheets"],
  },
};

export function buildWorkbookSystemPrompt(language: string): string {
  return [
    buildSheetSystemPrompt(language),
    "A WHOLE WORKBOOK, with the make_workbook tool:",
    `- Up to ${MAX_BOOK_SHEETS} sheets. The data on the first; each sheet's own table starts at A1 with headings in row 1.`,
    "- PIVOT / SUMMARY / «ανά κατηγορία / μήνα / πελάτη»: a sheet named for it (e.g. «Σύνοψη») listing each group once and computing it with SUMIFS, COUNTIFS or AVERAGEIFS over the data sheet's columns — e.g. =SUMIFS('Πωλήσεις'!D:D,'Πωλήσεις'!B:B,A2) — plus a total row. Never typed numbers: it must update when the data changes.",
    "- CHARTS when the person asks for a chart/γράφημα, or when a summary is over time or by category: column for comparing groups, line for change over time, pie only for parts of one whole (at most 8 slices), bar for long labels. Categories and values are ranges of real cells; put the chart beside its table (at).",
    "- BULK CHANGES to a file the person gave: keep every row they had, apply the change to every row (a new column with a formula filled down, a corrected value, a split or joined column), and say in the reply how many rows changed.",
    "- Sheet references in formulas quote names with spaces or non-Latin letters: 'Πωλήσεις 2027'!A1.",
  ].join("\n");
}

export type WorkbookResult = { reply: string; sheets: { name: string; data: SheetData }[]; charts: { sheet: string; kind: "column" | "bar" | "line" | "pie"; title: string; categories: string; series: { name: string; values: string }[]; at?: string }[] };

/** The model's workbook, each sheet kept as readBuild keeps one; null when no sheet has a cell. */
export function readWorkbook(input: unknown): WorkbookResult | null {
  if (!input || typeof input !== "object") return null;
  const o = input as { reply?: unknown; sheets?: unknown; charts?: unknown };
  if (!Array.isArray(o.sheets)) return null;
  const sheets: WorkbookResult["sheets"] = [];
  for (const raw of o.sheets.slice(0, MAX_BOOK_SHEETS)) {
    const x = raw as { name?: unknown; cells?: unknown };
    const built = readBuild({ cells: x?.cells, reply: "" });
    if (!built || Object.keys(built.cells).length === 0) continue;
    const name = typeof x.name === "string" && x.name.trim() ? x.name.trim().slice(0, 31) : `Sheet${sheets.length + 1}`;
    sheets.push({ name, data: built.cells });
  }
  if (sheets.length === 0) return null;
  const kinds = ["column", "bar", "line", "pie"] as const;
  const charts: WorkbookResult["charts"] = [];
  for (const raw of Array.isArray(o.charts) ? o.charts.slice(0, 4) : []) {
    const c = raw as { sheet?: unknown; kind?: unknown; title?: unknown; categories?: unknown; series?: unknown; at?: unknown };
    const kind = kinds.find((k) => k === c?.kind);
    if (!kind || typeof c.sheet !== "string" || typeof c.categories !== "string" || !Array.isArray(c.series)) continue;
    const series = c.series
      .map((s) => s as { name?: unknown; values?: unknown })
      .filter((s) => typeof s?.values === "string")
      .slice(0, 6)
      .map((s) => ({ name: typeof s.name === "string" ? s.name.slice(0, 80) : "", values: String(s.values) }));
    if (series.length === 0) continue;
    charts.push({ sheet: c.sheet, kind, title: typeof c.title === "string" ? c.title.slice(0, 120) : "", categories: c.categories, series, at: typeof c.at === "string" ? c.at : undefined });
  }
  const reply = typeof o.reply === "string" ? o.reply.trim().slice(0, 600) : "";
  return { reply, sheets, charts };
}
