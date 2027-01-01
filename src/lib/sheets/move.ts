import { columnLetters, columnNumber, parseRef, refOf } from "@/lib/sheets/refs";
import type { CellValue, SheetData } from "@/lib/sheets/engine";
import type { Books } from "@/lib/sheets/saved";

/**
 * FORMULAS THAT FOLLOW THEIR CELLS, as Excel's do: copied, filled down, sorted, or with a row
 * put in above them (the owner's «28. SHEETS», part 5, «γράφεις όπως στο Excel»). Rows and
 * columns here count from 1, as they are written. Pure: scripts/tests/sheets-stage.test.mjs.
 */
const SHEET = String.raw`(?:'(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!`, CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d{1,6}`;
/** Words in quotes first, so nothing inside them is taken for a cell; then a range or a cell, with the sheet it names. */
const REFS = new RegExp(String.raw`"(?:[^"]|"")*"|(?<![\p{L}\p{N}_.$])(${SHEET})?(?:(${CELL})(?::(${CELL}))?|(\$?[A-Za-z]{1,3}):(\$?[A-Za-z]{1,3}))(?![\p{L}\p{N}_(.!])`, "gu");
type End = { col: number; row: number; fixCol: boolean; fixRow: boolean };
const end = (s: string): End => { const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,6})$/.exec(s)!; return { fixCol: m[1] === "$", col: columnNumber(m[2].toUpperCase()), fixRow: m[3] === "$", row: Number(m[4]) }; };
const write = (e: End) => `${e.fixCol ? "$" : ""}${columnLetters(e.col)}${e.fixRow ? "$" : ""}${e.row}`;
const BROKEN = "#REF!";

/** A formula as it reads `down` rows and `across` columns away; what has a $ stays. */
export function shiftFormula(formula: string, down: number, across: number): string {
  if (!formula.startsWith("=") || (down === 0 && across === 0)) return formula;
  const go = (s: string) => { const e = end(s), to = { ...e, row: e.fixRow ? e.row : e.row + down, col: e.fixCol ? e.col : e.col + across }; return to.row < 1 || to.col < 1 || to.col > 16384 ? null : write(to); };
  const column = (s: string) => { const fixed = s.startsWith("$"), n = columnNumber(s.replace("$", "").toUpperCase()) + (fixed ? 0 : across); return n < 1 ? null : `${fixed ? "$" : ""}${columnLetters(n)}`; };
  return formula.replace(REFS, (all: string, sheet = "", a?: string, b?: string, ca?: string, cb?: string) => {
    if (ca && cb) { const x = column(ca), y = column(cb); return x && y ? `${sheet}${x}:${y}` : BROKEN; }
    if (!a) return all;
    const x = go(a), y = b ? go(b) : "";
    return x === null || y === null ? BROKEN : `${sheet}${x}${y ? `:${y}` : ""}`;
  });
}

/** What a formula reads: the cells, and the sheet when it names one. Whole columns go to the last row there is. */
export function readsOf(formula: string): { sheet: string | null; top: number; bottom: number; left: number; right: number }[] {
  if (!formula.startsWith("=")) return [];
  return [...formula.matchAll(REFS)].flatMap((m) => {
    const sheet = m[1] ? m[1].slice(0, -1).replace(/^'|'$/g, "").replace(/''/g, "'") : null;
    if (m[4] && m[5]) { const a = columnNumber(m[4].replace("$", "").toUpperCase()), b = columnNumber(m[5].replace("$", "").toUpperCase()); return [{ sheet, top: 1, bottom: 1_048_576, left: Math.min(a, b), right: Math.max(a, b) }]; }
    if (!m[2]) return [];
    const a = end(m[2]), b = m[3] ? end(m[3]) : a;
    return [{ sheet, top: Math.min(a.row, b.row), bottom: Math.max(a.row, b.row), left: Math.min(a.col, b.col), right: Math.max(a.col, b.col) }];
  });
}

/** Where a row or a column goes when `n` are put in (or, below zero, taken out) at `at`. Null: it is one of those taken out. */
const moved = (x: number, at: number, n: number): number | null => (x < at ? x : n >= 0 ? x + n : x < at - n ? null : x + n);
/** A range keeps the part of it that is left; a cell that is taken out is broken, as in Excel. */
function reach(from: number, to: number, at: number, n: number): [number, number] | null {
  const a = moved(from, at, n), b = moved(to, at, n);
  if (a !== null && b !== null) return [a, b];
  if (a === null && b === null) return null;
  return a === null ? [at, b!] : [a, at - 1];
}
export type Axis = "row" | "col";
export function reshapeRange(range: string, axis: Axis, at: number, n: number): string | null {
  const [x, y] = range.split(":"), a = parseRef(x), b = parseRef(y ?? x);
  if (!a || !b) return null;
  const r = reach(a[axis], b[axis], at, n);
  return r && r[1] >= r[0] ? `${refOf(axis === "row" ? r[0] : a.row, axis === "col" ? r[0] : a.col)}${y ? `:${refOf(axis === "row" ? r[1] : b.row, axis === "col" ? r[1] : b.col)}` : ""}` : null;
}
/**
 * Rows or columns put in or taken out of one sheet: its cells move, and every formula of the
 * workbook that reads them follows. `named`: what each sheet is called in a formula.
 */
export function reshape(books: Books, sheet: number, named: (n: number) => string, axis: Axis, at: number, n: number): Books {
  const own = named(sheet).toLowerCase(), plain = (s: string) => s.slice(0, -1).replace(/^'|'$/g, "").replace(/''/g, "'").toLowerCase();
  const follow = (formula: string, home: boolean) => !formula.startsWith("=") ? formula : formula.replace(REFS, (all: string, name = "", a?: string, b?: string, ca?: string, cb?: string) => {
    if (name ? plain(name) !== own : !home) return all;
    if (ca && cb) {
      if (axis === "row") return all;
      const r = reach(columnNumber(ca.replace("$", "").toUpperCase()), columnNumber(cb.replace("$", "").toUpperCase()), at, n);
      return r ? `${name}${columnLetters(r[0])}:${columnLetters(r[1])}` : BROKEN;
    }
    if (!a) return all;
    const x = end(a), y = b ? end(b) : x, r = reach(x[axis], y[axis], at, n);
    return r && r[1] >= r[0] ? `${name}${write({ ...x, [axis]: r[0] })}${b ? `:${write({ ...y, [axis]: r[1] })}` : ""}` : BROKEN;
  });
  const out: Books = {};
  for (const [key, data] of Object.entries(books)) {
    const home = Number(key) === sheet, next: SheetData = {};
    for (const [ref, raw] of Object.entries(data)) {
      const p = parseRef(ref);
      if (!p) { next[ref] = raw; continue; }
      const to = home ? moved(p[axis], at, n) : p[axis];
      if (to === null) continue;
      next[home ? refOf(axis === "row" ? to : p.row, axis === "col" ? to : p.col) : ref] = follow(raw, home);
    }
    out[Number(key)] = next;
  }
  return out;
}

/** What was typed, as the cell keeps it: «1.234,50» is a number to somebody who writes it so. */
export function typed(raw: string, comma: boolean): string {
  const s = raw.trim();
  if (s === "" || s.startsWith("=")) return s === "" ? "" : s;
  if (comma && /^-?(\d{1,3}(\.\d{3})+|\d+),\d+%?$/.test(s)) return s.replace(/\./g, "").replace(",", ".");
  if (comma && /^-?\d{1,3}(\.\d{3}){2,}$/.test(s)) return s.replace(/\./g, "");
  if (!comma && /^-?\d{1,3}(,\d{3})+(\.\d+)?%?$/.test(s)) return s.replace(/,/g, "");
  return raw;
}
/** Whether this language writes its decimals after a comma. */
export const writesComma = (locale: string): boolean => new Intl.NumberFormat(locale, { numberingSystem: "latn" }).format(1.5).includes(",");
/** A value as it is read on the screen: the person's own decimal sign, and no dots between thousands, which would change a year. */
export function onScreen(v: CellValue, comma: boolean, shown: (v: CellValue) => string): string {
  return typeof v === "number" && comma ? shown(v).replace(".", ",") : shown(v);
}

/** Cells as text, one line to a row: what a copy puts on the clipboard, and what comes from Excel or a CSV. */
export function readDelimited(text: string, sep: string): string[][] {
  const rows: string[][] = [[]];
  let field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch !== '"') field += ch; else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
    else if (ch === '"' && field === "") quoted = true;
    else if (ch === sep) { rows.at(-1)!.push(field); field = ""; }
    else if (ch === "\n") { rows.at(-1)!.push(field); field = ""; rows.push([]); }
    else if (ch !== "\r") field += ch;
  }
  if (field !== "" || rows.at(-1)!.length > 0) rows.at(-1)!.push(field); else rows.pop();
  return rows;
}
export const writeTabbed = (rows: string[][]): string => rows.map((r) => r.map((c) => (/[\t\n"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join("\t")).join("\n");

/**
 * The rows of a table in the order of one column: numbers before words, empty ones last. The
 * formulas of a row go with it. `rows`: the first and the last that are data, from 1.
 */
export function sorted(data: SheetData, values: Record<string, CellValue>, box: { top: number; bottom: number; left: number; right: number }, by: number, up: boolean, locale: string): SheetData {
  const order = Array.from({ length: box.bottom - box.top + 1 }, (_, i) => box.top + i), key = (r: number) => values[refOf(r, by)] ?? null, rank = (v: CellValue) => (v === null || v === "" ? 2 : typeof v === "number" ? 0 : 1);
  const compare = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const to = [...order].sort((a, b) => {
    const x = key(a), y = key(b), d = rank(x) - rank(y);
    if (d !== 0) return rank(x) === 2 || rank(y) === 2 ? d : up ? d : -d;
    if (rank(x) === 2) return a - b;
    const n = typeof x === "number" && typeof y === "number" ? x - y : compare.compare(String(x), String(y));
    return n === 0 ? a - b : up ? n : -n;
  });
  const changes: SheetData = {};
  to.forEach((from, i) => {
    const at = order[i];
    for (let c = box.left; c <= box.right; c++) {
      const next = shiftFormula(data[refOf(from, c)] ?? "", at - from, 0);
      if (next !== (data[refOf(at, c)] ?? "")) changes[refOf(at, c)] = next;
    }
  });
  return changes;
}

/** «Σύνολο» of what is chosen, as the line under the sheet says it. */
export function summed(box: { top: number; bottom: number; left: number; right: number }, values: Record<string, CellValue>): { count: number; numbers: number; sum: number } {
  let count = 0, numbers = 0, sum = 0;
  for (let r = box.top; r <= box.bottom; r++) for (let c = box.left; c <= box.right; c++) {
    const v = values[refOf(r, c)] ?? null;
    if (v === null || v === "") continue;
    count++;
    if (typeof v === "number") { numbers++; sum += v; }
  }
  return { count, numbers, sum: Math.round(sum * 1e10) / 1e10 };
}
