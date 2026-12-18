/**
 * SHEETS: THE FORMULAS, WORKED OUT (the owner's «28. SHEETS: ΠΙΝΑΚΕΣ ΜΕ
 * ΠΡΑΓΜΑΤΙΚΟΥΣ ΤΥΠΟΥΣ», Κομμάτι 2; built 2026-12-17 after «φτιάξε αυτό…
 * Excel, τύποι και συναρτήσεις»).
 *
 * THE ENGINE AND ITS LICENCE. `fast-formula-parser` 1.0.19, MIT — the
 * licence was read from the npm registry on 2026-10-31 and again on
 * 2026-12-17 (docs/SHEETS-ENGINE.md has the table and the command), and
 * the owner chose it on 2026-12-17 («κάνε αυτό που λέει»: the free MIT
 * option recommended there). It parses Excel's own grammar and carries
 * Excel's function library (SUM, IF, VLOOKUP, SUMIF, AVERAGE, ROUND, DATE…);
 * what it does NOT do is know where the cells are, which is this file.
 *
 * A sheet is what the person typed, cell by cell: `{ A1: "Ενοίκιο",
 * B1: "450", B5: "=SUM(B1:B4)" }`. `evaluate` turns it into what each cell
 * SHOWS. A formula reads other cells through the engine's two callbacks,
 * which come back here, so a formula on a formula is worked out first;
 * a cell that reaches itself again is a cycle and says «#CYCLE!» instead
 * of running forever.
 *
 * Pure: no React, no DOM. scripts/tests/sheets-engine.itest.mjs runs it.
 */
import FormulaParser from "fast-formula-parser";

/** What the person typed, by reference («A1»). */
export type SheetData = Record<string, string>;
/** What a cell shows. */
export type CellValue = number | string | boolean | null;

export const CYCLE = "#CYCLE!";
import { parseRef, refOf } from "@/lib/sheets/refs";
export { columnLetters, columnNumber, parseRef, refOf } from "@/lib/sheets/refs";

/** A typed value as a number when it reads as one («1.234,50» stays text; «1234.5» is a number). */
export function literal(raw: string): CellValue {
  const t = raw.trim();
  if (t === "") return null;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (/^-?\d+(\.\d+)?%$/.test(t)) return Number(t.slice(0, -1)) / 100;
  if (/^(TRUE|FALSE)$/i.test(t)) return t.toUpperCase() === "TRUE";
  return raw;
}

function errorText(e: unknown): string {
  const err = e as { _error?: unknown; message?: unknown } | null;
  const message = typeof err?.message === "string" ? err.message : "";
  if (message.includes(CYCLE)) return CYCLE;
  if (/not implemented/i.test(message)) return "#NAME?";
  if (typeof err?._error === "string" && err._error !== "#ERROR!") return err._error;
  return "#ERROR!";
}

/**
 * Every cell's shown value. Formulas start with «=»; everything else is a
 * literal. Unknown function, bad reference, division by zero: Excel's own
 * error text («#NAME?», «#REF!», «#DIV/0!»), never a thrown error.
 */
export function evaluate(data: SheetData): Record<string, CellValue> {
  return evaluateBook([{ name: "Sheet1", data }])[0];
}

/**
 * A WHOLE WORKBOOK, worked out together (2026-12-18: a «Σύνοψη» sheet of
 * SUMIFS over a «Δεδομένα» sheet — the pivot the owner's list asks for —
 * reads across sheets). A reference without a sheet is the formula's own
 * sheet; «'Δεδομένα'!B2:B40» is that sheet's, matched case-blind. A
 * sheet that does not exist reads as Excel's «#REF!». One result per
 * sheet, in the order given.
 */
export function evaluateBook(sheets: readonly { name: string; data: SheetData }[]): Record<string, CellValue>[] {
  const outs: Record<string, CellValue>[] = sheets.map(() => ({}));
  const visiting = new Set<string>();
  const index = (name: string | undefined, fallback: number): number => {
    if (!name) return fallback;
    const want = name.toLowerCase();
    return sheets.findIndex((s) => s.name.toLowerCase() === want);
  };

  const valueOf = (si: number, ref: string): CellValue => {
    if (si < 0) throw Object.assign(new Error("#REF!"), { _error: "#REF!" });
    const out = outs[si];
    if (ref in out) return out[ref];
    const raw = sheets[si].data[ref];
    if (raw === undefined || raw === "") return null;
    if (!raw.startsWith("=")) return (out[ref] = literal(raw));
    const key = `${si}!${ref}`;
    if (visiting.has(key)) return CYCLE;
    visiting.add(key);
    const at = parseRef(ref) ?? { row: 1, col: 1 };
    let v: CellValue;
    // An unqualified reference inside THIS formula is this sheet's, also
    // when it is reached from a formula on another sheet.
    const outer = current;
    current = si;
    try {
      const r = parser.parse(raw.slice(1), { sheet: sheets[si].name, row: at.row, col: at.col });
      v = normalise(r);
    } catch (e) {
      v = errorText(e);
    } finally {
      current = outer;
    }
    visiting.delete(key);
    // A formula that read a cycle is part of it.
    out[ref] = typeof v === "string" && v === CYCLE ? CYCLE : v;
    return out[ref];
  };

  let current = 0;
  const parser = new FormulaParser({
    // The several-condition family, which the engine leaves out (2026-12-18:
    // a pivot-style «Σύνοψη» is SUMIFS by category and month).
    functions: MULTI_CONDITION,
    onCell: ({ sheet, row, col }: { sheet?: string; row: number; col: number }) => {
      const v = valueOf(index(sheet, current), refOf(row, col));
      if (v === CYCLE) throw new Error(CYCLE);
      return v;
    },
    onRange: (ref: { sheet?: string; from: { row: number; col: number }; to: { row: number; col: number } }) => {
      const si = index(ref.sheet, current);
      const rows: CellValue[][] = [];
      const toRow = Math.min(ref.to.row, ref.from.row + 10000);
      const toCol = Math.min(ref.to.col, ref.from.col + 200);
      for (let r = ref.from.row; r <= toRow; r++) {
        const line: CellValue[] = [];
        for (let c = ref.from.col; c <= toCol; c++) {
          const v = valueOf(si, refOf(r, c));
          if (v === CYCLE) throw new Error(CYCLE);
          line.push(v);
        }
        rows.push(line);
      }
      return rows;
    },
  });

  sheets.forEach((s, si) => {
    for (const ref of Object.keys(s.data)) {
      current = si;
      try {
        valueOf(si, ref);
      } catch (e) {
        outs[si][ref] = String((e as Error)?.message) === CYCLE ? CYCLE : errorText(e);
      }
    }
  });
  return outs;
}

/** An argument as the engine hands it to an added function. */
type Arg = { value: unknown };
const grid = (a: Arg | undefined): unknown[][] => {
  const v = a?.value;
  return Array.isArray(v) ? (v.map((r) => (Array.isArray(r) ? r : [r])) as unknown[][]) : [[v]];
};

/**
 * Excel's criterion: a number, «>100», «<=5», «<>Ενοίκιο», «=x», text with
 * * and ? wildcards, «» for a blank — compared case-blind, as Excel does.
 */
export function meets(value: unknown, criterion: unknown): boolean {
  if (typeof criterion === "number" || typeof criterion === "boolean") return value === criterion;
  const c = String(criterion ?? "");
  const m = /^(<=|>=|<>|=|<|>)?([\s\S]*)$/.exec(c)!;
  const op = m[1] ?? "=";
  const raw = m[2];
  const asNumber = raw.trim() !== "" && Number.isFinite(Number(raw)) ? Number(raw) : null;
  if (asNumber !== null && typeof value === "number") {
    return op === "=" ? value === asNumber : op === "<>" ? value !== asNumber : op === "<" ? value < asNumber : op === "<=" ? value <= asNumber : op === ">" ? value > asNumber : value >= asNumber;
  }
  const text = value === null || value === undefined ? "" : String(value).toLowerCase();
  const want = raw.toLowerCase();
  if (op === "=" || op === "<>") {
    const pattern = new RegExp("^" + want.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[\\s\\S]*").replace(/\?/g, "[\\s\\S]") + "$");
    const same = pattern.test(text);
    return op === "=" ? same : !same;
  }
  if (asNumber !== null) return false; // a text cell against a number comparison
  return op === "<" ? text < want : op === "<=" ? text <= want : op === ">" ? text > want : text >= want;
}

/** The rows (by position) where every (range, criterion) pair holds. */
function matching(pairs: Arg[]): { rows: number; ok: (r: number, c: number) => boolean } {
  const ranges: { g: unknown[][]; c: unknown }[] = [];
  for (let i = 0; i + 1 < pairs.length; i += 2) ranges.push({ g: grid(pairs[i]), c: pairs[i + 1]?.value });
  const rows = ranges[0]?.g.length ?? 0;
  return { rows, ok: (r, c) => ranges.every(({ g, c: crit }) => meets(g[r]?.[c] ?? null, crit)) };
}

const MULTI_CONDITION = {
  SUMIFS: (sum: Arg, ...pairs: Arg[]) => {
    const s = grid(sum);
    const { ok } = matching(pairs);
    let total = 0;
    s.forEach((row, r) => row.forEach((v, c) => { if (typeof v === "number" && ok(r, c)) total += v; }));
    return total;
  },
  COUNTIFS: (...pairs: Arg[]) => {
    const g = grid(pairs[0]);
    const { ok } = matching(pairs);
    let n = 0;
    g.forEach((row, r) => row.forEach((_, c) => { if (ok(r, c)) n++; }));
    return n;
  },
  AVERAGEIFS: (avg: Arg, ...pairs: Arg[]) => {
    const s = grid(avg);
    const { ok } = matching(pairs);
    let total = 0;
    let n = 0;
    s.forEach((row, r) => row.forEach((v, c) => { if (typeof v === "number" && ok(r, c)) { total += v; n++; } }));
    // Returned, not thrown: the engine turns a returned FormulaError into its text.
    if (n === 0) return (FormulaParser as unknown as { FormulaError: { DIV0: unknown } }).FormulaError.DIV0;
    return total / n;
  },
};

function normalise(r: unknown): CellValue {
  if (r === null || r === undefined) return null;
  if (typeof r === "number") return Number.isFinite(r) ? Math.round(r * 1e10) / 1e10 : "#NUM!";
  if (typeof r === "string" || typeof r === "boolean") return r;
  // An array result (a range used as a value) shows its first cell, as Excel does without spilling.
  if (Array.isArray(r)) return normalise(Array.isArray(r[0]) ? r[0][0] : r[0]);
  // The engine RETURNS some errors (1/0 → a FormulaError «#DIV/0!») rather than throwing them.
  return errorText(r);
}

/** What a cell shows, as text for the grid and for CSV. */
export function shown(v: CellValue): string {
  if (v === null) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return String(v);
  return v;
}
