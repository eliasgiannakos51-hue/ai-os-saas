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
import { readsOf } from "@/lib/sheets/move";
import { SHEET_FUNCTIONS, SheetFault, meets, type FnArg } from "@/lib/sheets/functions";

export { meets };
export { columnLetters, columnNumber, parseRef, refOf } from "@/lib/sheets/refs";

/** A typed value as a number when it reads as one («1.234,50» stays text; «1234.5» is a number). */
export function literal(raw: string): CellValue {
  const t = raw.trim();
  if (t === "") return null;
  // «007» and «0030210…» are a code and a telephone, not seven and thirty.
  if (/^-?0\d/.test(t)) return raw;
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
  const index = (name: string | null | undefined, fallback: number): number => {
    if (!name) return fallback;
    const want = name.toLowerCase();
    return sheets.findIndex((s) => s.name.toLowerCase() === want);
  };
  /** The formulas of each sheet by column, from the top: what a range may hold that is not worked out yet. */
  const formulas = sheets.map((s) => {
    const byCol = new Map<number, number[]>();
    for (const [ref, raw] of Object.entries(s.data)) {
      const at = raw.startsWith("=") ? parseRef(ref) : null;
      if (at) (byCol.get(at.col) ?? byCol.set(at.col, []).get(at.col)!).push(at.row);
    }
    for (const rows of byCol.values()) rows.sort((a, b) => a - b);
    return byCol;
  });

  /** What is there, without working anything out: `settle` has been before. */
  const valueOf = (si: number, ref: string): CellValue => {
    if (si < 0) throw Object.assign(new Error("#REF!"), { _error: "#REF!" });
    const out = outs[si];
    if (ref in out) return out[ref];
    const raw = sheets[si].data[ref];
    if (raw === undefined || raw === "") return null;
    return raw.startsWith("=") ? CYCLE : (out[ref] = literal(raw));
  };

  let current = 0;
  const parser = new FormulaParser({
    // What the engine leaves out or gets wrong (lib/sheets/functions.ts).
    functions: ADDED,
    onCell: ({ sheet, row, col }: { sheet?: string; row: number; col: number }) => {
      const v = valueOf(index(sheet, current), refOf(row, col));
      if (v === CYCLE) throw new Error(CYCLE);
      return handed(v);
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
          line.push(handed(v) as CellValue);
        }
        rows.push(line);
      }
      return rows;
    },
  });

  byEach(parser);

  /** The formulas this one reads that have no value yet. */
  const waitsFor = (si: number, ref: string): { si: number; ref: string }[] => readsOf(sheets[si].data[ref]).flatMap((r) => {
    const at = index(r.sheet, si), found: { si: number; ref: string }[] = [];
    if (at < 0) return found;
    for (let col = r.left; col <= Math.min(r.right, r.left + 200); col++) for (const row of formulas[at].get(col) ?? []) {
      if (row > r.bottom) break;
      if (row >= r.top && !(refOf(row, col) in outs[at])) found.push({ si: at, ref: refOf(row, col) });
    }
    return found;
  });
  /**
   * WHAT A FORMULA READS IS WORKED OUT BEFORE IT (2027-01-01). It used to be worked out while the
   * formula was being read, and the parser reads one formula at a time: «=IF(B4>500;…)» above the
   * total in B4 came out «#ERROR!», and right when it stood under it. Here each waits for its own,
   * on a list and not by calling itself, so a column of ten thousand that lean on each other is fine.
   */
  const settle = (si: number, ref: string) => {
    const open = new Set<string>(), line: { si: number; ref: string; waits: { si: number; ref: string }[]; circle: boolean }[] = [];
    const enter = (at: { si: number; ref: string }) => { open.add(`${at.si}!${at.ref}`); line.push({ ...at, waits: waitsFor(at.si, at.ref), circle: false }); };
    enter({ si, ref });
    while (line.length > 0) {
      const top = line[line.length - 1], next = top.waits.pop();
      if (next) {
        if (next.ref in outs[next.si]) { if (outs[next.si][next.ref] === CYCLE) top.circle = true; }
        else if (open.has(`${next.si}!${next.ref}`)) top.circle = true;
        else { top.waits.push(next); enter(next); }
        continue;
      }
      line.pop();
      open.delete(`${top.si}!${top.ref}`);
      outs[top.si][top.ref] = top.circle ? CYCLE : work(top.si, top.ref);
    }
  };
  const work = (si: number, ref: string): CellValue => {
    const at = parseRef(ref) ?? { row: 1, col: 1 };
    // An unqualified reference inside this formula is this sheet's.
    current = si;
    try {
      return normalise(parser.parse(sheets[si].data[ref].slice(1), { sheet: sheets[si].name, row: at.row, col: at.col }));
    } catch (e) {
      return errorText(e);
    }
  };

  sheets.forEach((s, si) => {
    for (const [ref, raw] of Object.entries(s.data)) {
      if (ref in outs[si] || raw === "") continue;
      if (raw.startsWith("=")) settle(si, ref);
      else outs[si][ref] = literal(raw);
    }
  });
  return outs;
}

/** An error a cell holds is an error to what reads it, as in Excel, and not the word «#DIV/0!». */
const ERRORS = (FormulaParser as unknown as { FormulaError: Record<"DIV0" | "NA" | "NAME" | "NULL" | "NUM" | "REF" | "VALUE", unknown> }).FormulaError;
const BY_NAME: Record<string, unknown> = { "#DIV/0!": ERRORS.DIV0, "#N/A": ERRORS.NA, "#NAME?": ERRORS.NAME, "#NULL!": ERRORS.NULL, "#NUM!": ERRORS.NUM, "#REF!": ERRORS.REF, "#VALUE!": ERRORS.VALUE, "#ERROR!": ERRORS.VALUE };
function handed(v: CellValue): unknown { return typeof v === "string" && v.startsWith("#") ? (BY_NAME[v] ?? v) : v; }
const ADDED = Object.fromEntries(Object.entries(SHEET_FUNCTIONS).map(([name, run]) => [name, (...given: FnArg[]) => {
  // The engine hands CHOOSE itself first, and then what was written.
  const args = name === "CHOOSE" ? given.slice(1) : given;
  try {
    return run(...args);
  } catch (e) {
    // Returned, not thrown: the engine turns a returned FormulaError into its text.
    if (e instanceof SheetFault) return BY_NAME[e.code] ?? ERRORS.VALUE;
    throw e;
  }
}]));

/**
 * «(B2:B9="Καφές")*C2:C9» is worked out cell by cell, as SUMPRODUCT needs it. The engine takes the
 * first cell of each side and goes on, which gives a number that looks right and is not.
 */
type Side = { val: unknown; isArray: boolean };
type Inner = { utils: { _applyInfix: (a: Side, op: string, b: Side) => unknown; _applyPrefix: (ops: string[], val: unknown, isArray: boolean) => unknown } };
function byEach(parser: FormulaParser) {
  const { utils } = parser as unknown as Inner, plain = utils._applyInfix.bind(utils), prefix = utils._applyPrefix.bind(utils);
  // «Καφές» and «καφές» are the same to Excel.
  const low = (x: Side): Side => ({ ...x, val: typeof x.val === "string" ? x.val.toLowerCase() : x.val });
  const infix = (a: Side, op: string, b: Side) => (/[=<>]/.test(op) && typeof a.val === "string" && typeof b.val === "string" ? plain(low(a), op, low(b)) : plain(a, op, b));
  const many = (v: unknown): v is unknown[][] => Array.isArray(v) && Array.isArray(v[0]) && (v.length > 1 || v[0].length > 1);
  utils._applyInfix = (a, op, b) => {
    if (!many(a.val) && !many(b.val)) return infix(a, op, b);
    const size = (v: unknown) => (many(v) ? [v.length, v[0].length] : [1, 1]), [ar, ac] = size(a.val), [br, bc] = size(b.val);
    const one = (v: unknown, other: unknown, r: number, c: number): Side => {
      const x = many(v) ? (v[v.length === 1 ? 0 : r]?.[v[0].length === 1 ? 0 : c] ?? null) : Array.isArray(v) ? (v[0]?.[0] ?? null) : v;
      return { val: x === null || x === undefined ? (op === "&" || typeof other === "string" ? "" : 0) : x, isArray: false };
    };
    const first = (v: unknown) => (Array.isArray(v) ? null : v);
    return Array.from({ length: Math.max(ar, br) }, (_, r) => Array.from({ length: Math.max(ac, bc) }, (_, c) => infix(one(a.val, first(b.val), r, c), op, one(b.val, first(a.val), r, c))));
  };
  // «--(A1>5)» is how a yes is made a 1: two minuses are not nothing.
  const counted = (ops: string[], v: unknown) => (ops.includes("-") && (typeof v === "boolean" || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)))) ? Number(v) : v);
  utils._applyPrefix = (ops, val, isArray) => (many(val) ? val.map((row) => row.map((v) => prefix(ops, counted(ops, v ?? 0), false))) : prefix(ops, counted(ops, val), isArray));
}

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
