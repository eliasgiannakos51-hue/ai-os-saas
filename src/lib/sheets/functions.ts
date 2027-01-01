/**
 * THE FUNCTIONS THE ENGINE DOES NOT HAVE, and the ones it has wrong (2027-01-01).
 *
 * fast-formula-parser 1.0.19 has no MIN, MAX, COUNTA, MATCH, UPPER or PMT: a sheet that used one
 * said «#NAME?». And its SUM walks over a cell that holds an error as if it were empty, so a total
 * looked right when one of its rows was broken; Excel's says the error. Both are put right here,
 * with Excel's own rules: in cells only numbers count, in what is typed between the brackets
 * «"5"» and TRUE do too. Forty formulas are compared with another spreadsheet in
 * scripts/tests/sheets-open.itest.mjs.
 *
 * Pure: no engine is imported. What goes wrong is thrown as a SheetFault, and
 * lib/sheets/engine.ts turns it into the engine's own error.
 */
export type FnArg = { value: unknown; isRangeRef?: boolean; isCellRef?: boolean; isArray?: boolean; omitted?: boolean };
export class SheetFault extends Error { constructor(readonly code: string) { super(code); } }
const sheetFault = (code: "#N/A" | "#VALUE!" | "#NUM!" | "#DIV/0!" | "#NAME?"): never => { throw new SheetFault(code); };
/** An error that a cell holds, as the engine passes one on. */
const errorOf = (v: unknown): string | null => (typeof v === "object" && v !== null && typeof (v as { _error?: unknown })._error === "string" ? (v as { _error: string })._error : null);
const soundValue = <T>(v: T): T => { const e = errorOf(v); if (e) throw new SheetFault(e); return v; };
const gridOfArg = (a: FnArg | undefined): unknown[][] => { const v = a?.value; return Array.isArray(v) ? v.map((r) => (Array.isArray(r) ? r : [r])) : [[v ?? null]]; };
const cellsOfArg = (a: FnArg | undefined): unknown[] => gridOfArg(a).flat();
const isTyped = (a: FnArg) => !a.isRangeRef && !a.isCellRef && !a.isArray && !Array.isArray(a.value);
const isBlankCell = (v: unknown) => v === null || v === undefined || v === "";

function numbersOfArgs(args: FnArg[]): number[] {
  return args.flatMap((a) => {
    if (a.omitted) return [0];
    if (isTyped(a)) return [numberOfArg(a)];
    return cellsOfArg(a).map(soundValue).filter((v): v is number => typeof v === "number");
  });
}
function numberOfArg(a: FnArg | undefined, missing?: number): number {
  if (!a || a.omitted) return missing ?? sheetFault("#VALUE!");
  const v = soundValue(cellsOfArg(a)[0]);
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (isBlankCell(v)) return a.isCellRef || v !== "" ? 0 : sheetFault("#VALUE!");
  const n = Number(String(v).trim());
  return Number.isFinite(n) ? n : sheetFault("#VALUE!");
}
const wordsOfArg = (a: FnArg | undefined): string => { const v = soundValue(cellsOfArg(a)[0]); return v === null || v === undefined ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v); };
const atLeast = (list: number[], few = 1): number[] => (list.length >= few ? list : sheetFault(few > 1 ? "#DIV/0!" : "#NUM!"));
const meanOf = (l: number[]) => l.reduce((s, v) => s + v, 0) / l.length;
const spread = (l: number[], whole: boolean) => { const m = meanOf(atLeast(l, whole ? 1 : 2)); return l.reduce((s, v) => s + (v - m) ** 2, 0) / (l.length - (whole ? 0 : 1)); };
function shareOf(list: number[], k: number): number {
  if (list.length === 0 || k < 0 || k > 1) sheetFault("#NUM!");
  const l = [...list].sort((a, b) => a - b), at = k * (l.length - 1), low = Math.floor(at);
  return l[low] + (at - low) * ((l[low + 1] ?? l[low]) - l[low]);
}
const nthOf = (list: number[], k: number, largest: boolean): number => { const l = [...list].sort((a, b) => (largest ? b - a : a - b)), i = Math.ceil(k); return i >= 1 && i <= l.length ? l[i - 1] : sheetFault("#NUM!"); };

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
  const words = value === null || value === undefined ? "" : String(value).toLowerCase();
  const want = raw.toLowerCase();
  if (op === "=" || op === "<>") {
    const pattern = new RegExp("^" + want.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[\\s\\S]*").replace(/\?/g, "[\\s\\S]") + "$");
    const same = pattern.test(words);
    return op === "=" ? same : !same;
  }
  if (asNumber !== null) return false; // a text cell against a number comparison
  return op === "<" ? words < want : op === "<=" ? words <= want : op === ">" ? words > want : words >= want;
}
/** The rows (by position) where every (range, criterion) pair holds. */
function rowsThatHold(pairs: FnArg[]): (r: number, c: number) => boolean {
  const ranges: { g: unknown[][]; c: unknown }[] = [];
  for (let i = 0; i + 1 < pairs.length; i += 2) ranges.push({ g: gridOfArg(pairs[i]), c: cellsOfArg(pairs[i + 1])[0] });
  return (r, c) => ranges.every(({ g, c: crit }) => meets(g[r]?.[c] ?? null, crit));
}
const numbersThatHold = (from: FnArg, pairs: FnArg[]): number[] => { const ok = rowsThatHold(pairs); return gridOfArg(from).flatMap((row, r) => row.flatMap((v, c) => (ok(r, c) && typeof soundValue(v) === "number" ? [v as number] : []))); };

/** Whether two values are the same to a search: words case-blind and with * and ?, numbers as numbers. */
const isFound = (v: unknown, want: unknown, wild: boolean): boolean => (typeof want === "string" ? typeof v === "string" && (wild ? meets(v, `=${want}`) : v.toLowerCase() === want.toLowerCase()) : v === want);
const comesBefore = (a: unknown, b: unknown): number => (typeof a === typeof b ? (typeof a === "string" ? a.toLowerCase().localeCompare(String(b).toLowerCase()) : Number(a) - Number(b)) : NaN);
function placeOf(want: unknown, list: unknown[], kind: number): number {
  if (kind === 0) return list.findIndex((v) => isFound(v, want, true));
  let at = -1;
  for (let i = 0; i < list.length; i++) { const d = comesBefore(list[i], want); if (Number.isNaN(d)) continue; if (kind > 0 ? d <= 0 : d >= 0) at = i; else break; }
  return at;
}
function xlookup(what: FnArg, inside: FnArg, back: FnArg, none?: FnArg, mode?: FnArg): unknown {
  const want = soundValue(cellsOfArg(what)[0]), list = cellsOfArg(inside), kind = mode && !mode.omitted ? numberOfArg(mode) : 0;
  let at = list.findIndex((v) => isFound(v, want, kind === 2));
  if (at < 0 && (kind === -1 || kind === 1)) list.forEach((v, i) => { const d = comesBefore(v, want); if (!Number.isNaN(d) && (kind === -1 ? d < 0 : d > 0) && (at < 0 || (kind === -1 ? comesBefore(v, list[at]) > 0 : comesBefore(v, list[at]) < 0))) at = i; });
  if (at < 0) return none && !none.omitted ? cellsOfArg(none)[0] : sheetFault("#N/A");
  const rows = gridOfArg(back);
  return rows.length === 1 && list.length > 1 ? (rows[0][at] ?? null) : (rows[at]?.[0] ?? null);
}

// Money over time, as Excel reckons it: what is paid out is below zero.
const grownBy = (r: number, n: number) => (1 + r) ** n;
const paymentOf = (r: number, n: number, pv: number, fv: number, due: number) => (n === 0 ? sheetFault("#NUM!") : r === 0 ? -(pv + fv) / n : -(r * (fv + pv * grownBy(r, n))) / ((1 + r * due) * (grownBy(r, n) - 1)));
const worthLater = (r: number, n: number, pay: number, pv: number, due: number) => (r === 0 ? -(pv + pay * n) : -(pv * grownBy(r, n) + (pay * (1 + r * due) * (grownBy(r, n) - 1)) / r));
function interestOf(a: FnArg[]): number {
  const [r, per, n, pv, fv, due] = [numberOfArg(a[0]), numberOfArg(a[1]), numberOfArg(a[2]), numberOfArg(a[3]), numberOfArg(a[4], 0), numberOfArg(a[5], 0)];
  if (per < 1 || per > n) sheetFault("#NUM!");
  if (due && per === 1) return 0;
  const owed = worthLater(r, per - 1, paymentOf(r, n, pv, fv, due), pv, due) * r;
  return due ? owed / (1 + r) : owed;
}
const worthNow = (r: number, flows: number[], first: number) => flows.reduce((s, v, i) => s + v / grownBy(r, i + first), 0);
function irr(flows: number[]): number {
  if (!flows.some((v) => v > 0) || !flows.some((v) => v < 0)) sheetFault("#NUM!");
  let low = -0.9999, high = 1;
  while (worthNow(low, flows, 0) * worthNow(high, flows, 0) > 0 && high < 1e6) high *= 2;
  if (worthNow(low, flows, 0) * worthNow(high, flows, 0) > 0) sheetFault("#NUM!");
  for (let i = 0; i < 200; i++) { const mid = (low + high) / 2; if (worthNow(low, flows, 0) * worthNow(mid, flows, 0) <= 0) high = mid; else low = mid; }
  return (low + high) / 2;
}

const countNumbers = (args: FnArg[]) => args.reduce((n, a) => n + (isTyped(a) ? (Number.isFinite(Number(a.value)) && !isBlankCell(a.value) ? 1 : 0) : cellsOfArg(a).filter((v) => typeof v === "number").length), 0);
const countFilled = (args: FnArg[]) => args.reduce((n, a) => n + (isTyped(a) ? 1 : cellsOfArg(a).filter((v) => !isBlankCell(v)).length), 0);
const addedUp = (l: number[]) => l.reduce((s, v) => s + v, 0);
const averaged = (l: number[]) => (l.length > 0 ? meanOf(l) : sheetFault("#DIV/0!"));
const mostOf = (l: number[]) => l.reduce((m, v) => Math.max(m, v), -Infinity), leastOf = (l: number[]) => l.reduce((m, v) => Math.min(m, v), Infinity);
const mostOrNone = (l: number[]) => (l.length > 0 ? mostOf(l) : 0), leastOrNone = (l: number[]) => (l.length > 0 ? leastOf(l) : 0);
function modeOf(l: number[]): number {
  const times = new Map<number, number>();
  for (const v of l) times.set(v, (times.get(v) ?? 0) + 1);
  const top = [...times].reduce((m, x) => (x[1] > m[1] ? x : m), [0, 1] as [number, number]);
  return top[1] > 1 ? top[0] : sheetFault("#N/A");
}
function rankOf(a: FnArg[]): number { const v = numberOfArg(a[0]), l = numbersOfArgs([a[1]]), up = numberOfArg(a[2], 0) !== 0; return l.includes(v) ? 1 + l.filter((x) => (up ? x < v : x > v)).length : sheetFault("#N/A"); }
function subtotal(a: FnArg[]): number {
  const which = numberOfArg(a[0]) % 100, rest = a.slice(1), l = () => numbersOfArgs(rest);
  switch (which) {
    case 1: return averaged(l());
    case 2: return countNumbers(rest);
    case 3: return countFilled(rest);
    case 4: return mostOrNone(l());
    case 5: return leastOrNone(l());
    case 6: return l().reduce((p, v) => p * v, 1);
    case 7: return Math.sqrt(spread(l(), false));
    case 8: return Math.sqrt(spread(l(), true));
    case 9: return addedUp(l());
    case 10: return spread(l(), false);
    case 11: return spread(l(), true);
    default: return sheetFault("#VALUE!");
  }
}
function substitute(a: FnArg[]): string {
  const [all, old, next] = [wordsOfArg(a[0]), wordsOfArg(a[1]), wordsOfArg(a[2])];
  if (old === "") return all;
  if (!a[3] || a[3].omitted) return all.split(old).join(next);
  const parts = all.split(old), n = Math.floor(numberOfArg(a[3]));
  return n < 1 ? sheetFault("#VALUE!") : n >= parts.length ? all : `${parts.slice(0, n).join(old)}${next}${parts.slice(n).join(old)}`;
}

/** Each takes its arguments as they come, and answers with a value or a SheetFault. */
export const SHEET_FUNCTIONS: Record<string, (...args: FnArg[]) => unknown> = {
  SUM: (...a) => addedUp(numbersOfArgs(a)),
  AVERAGE: (...a) => averaged(numbersOfArgs(a)),
  MIN: (...a) => leastOrNone(numbersOfArgs(a)),
  MAX: (...a) => mostOrNone(numbersOfArgs(a)),
  COUNT: (...a) => countNumbers(a),
  COUNTA: (...a) => countFilled(a),
  COUNTBLANK: (...a) => a.reduce((n, x) => n + cellsOfArg(x).filter(isBlankCell).length, 0),
  MEDIAN: (...a) => shareOf(numbersOfArgs(a), 0.5),
  MODE: (...a) => modeOf(numbersOfArgs(a)),
  LARGE: (...a) => nthOf(numbersOfArgs([a[0]]), numberOfArg(a[1]), true),
  SMALL: (...a) => nthOf(numbersOfArgs([a[0]]), numberOfArg(a[1]), false),
  RANK: (...a) => rankOf(a),
  STDEV: (...a) => Math.sqrt(spread(numbersOfArgs(a), false)),
  STDEVP: (...a) => Math.sqrt(spread(numbersOfArgs(a), true)),
  VAR: (...a) => spread(numbersOfArgs(a), false),
  VARP: (...a) => spread(numbersOfArgs(a), true),
  PERCENTILE: (...a) => shareOf(numbersOfArgs([a[0]]), numberOfArg(a[1])),
  QUARTILE: (...a) => shareOf(numbersOfArgs([a[0]]), Math.floor(numberOfArg(a[1])) / 4),
  SUBTOTAL: (...a) => subtotal(a),
  SUMIFS: (from, ...pairs) => addedUp(numbersThatHold(from, pairs)),
  AVERAGEIFS: (from, ...pairs) => averaged(numbersThatHold(from, pairs)),
  MAXIFS: (from, ...pairs) => mostOrNone(numbersThatHold(from, pairs)),
  MINIFS: (from, ...pairs) => leastOrNone(numbersThatHold(from, pairs)),
  COUNTIFS: (...pairs) => { const ok = rowsThatHold(pairs); return gridOfArg(pairs[0]).reduce((n, row, r) => n + row.filter((_, c) => ok(r, c)).length, 0); },
  SUMPRODUCT: (...a) => { const all = a.map(gridOfArg), [first] = all; if (all.some((g) => g.length !== first.length || g[0].length !== first[0].length)) sheetFault("#VALUE!"); return first.reduce((s, row, r) => s + row.reduce((t: number, _, c) => t + all.reduce((p, g) => { const v = soundValue(g[r][c]); return p * (typeof v === "number" ? v : 0); }, 1), 0), 0); },
  MATCH: (what, inside, kind) => { const at = placeOf(soundValue(cellsOfArg(what)[0]), cellsOfArg(inside), numberOfArg(kind, 1)); return at < 0 ? sheetFault("#N/A") : at + 1; },
  XLOOKUP: (...a) => xlookup(a[0], a[1], a[2], a[3], a[4]),
  CHOOSE: (...a) => { const n = Math.floor(numberOfArg(a[0])); return n >= 1 && n < a.length ? cellsOfArg(a[n])[0] : sheetFault("#VALUE!"); },
  SWITCH: (...a) => { const v = soundValue(cellsOfArg(a[0])[0]); let i = 1; for (; i + 1 < a.length; i += 2) if (isFound(cellsOfArg(a[i])[0], v, false)) return cellsOfArg(a[i + 1])[0]; return i < a.length ? cellsOfArg(a[i])[0] : sheetFault("#N/A"); },
  UPPER: (a) => wordsOfArg(a).toUpperCase(),
  SUBSTITUTE: (...a) => substitute(a),
  TEXTJOIN: (...a) => { const between = wordsOfArg(a[0]), skip = numberOfArg(a[1], 1) !== 0; return a.slice(2).flatMap((x) => cellsOfArg(x).map(soundValue)).map((v) => (v === null || v === undefined ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v))).filter((v) => !skip || v !== "").join(between); },
  VALUE: (a) => { const v = wordsOfArg(a).trim(), n = Number(v.replace(/%$/, "")); return v !== "" && Number.isFinite(n) ? (v.endsWith("%") ? n / 100 : n) : sheetFault("#VALUE!"); },
  PMT: (...a) => paymentOf(numberOfArg(a[0]), numberOfArg(a[1]), numberOfArg(a[2]), numberOfArg(a[3], 0), numberOfArg(a[4], 0)),
  FV: (...a) => worthLater(numberOfArg(a[0]), numberOfArg(a[1]), numberOfArg(a[2]), numberOfArg(a[3], 0), numberOfArg(a[4], 0)),
  PV: (...a) => { const [r, n, pay, fv, due] = [numberOfArg(a[0]), numberOfArg(a[1]), numberOfArg(a[2]), numberOfArg(a[3], 0), numberOfArg(a[4], 0)]; return r === 0 ? -(fv + pay * n) : -(fv + (pay * (1 + r * due) * (grownBy(r, n) - 1)) / r) / grownBy(r, n); },
  NPER: (...a) => { const [r, pay, pv, fv, due] = [numberOfArg(a[0]), numberOfArg(a[1]), numberOfArg(a[2]), numberOfArg(a[3], 0), numberOfArg(a[4], 0)], n = r === 0 ? -(pv + fv) / pay : Math.log((pay * (1 + r * due) - fv * r) / (pay * (1 + r * due) + pv * r)) / Math.log(1 + r); return Number.isFinite(n) ? n : sheetFault("#NUM!"); },
  IPMT: (...a) => interestOf(a),
  PPMT: (...a) => paymentOf(numberOfArg(a[0]), numberOfArg(a[2]), numberOfArg(a[3]), numberOfArg(a[4], 0), numberOfArg(a[5], 0)) - interestOf(a),
  NPV: (...a) => worthNow(numberOfArg(a[0]), numbersOfArgs(a.slice(1)), 1),
  IRR: (...a) => irr(numbersOfArgs([a[0]])),
};
for (const [now, was] of [["MODE.SNGL", "MODE"], ["RANK.EQ", "RANK"], ["STDEV.S", "STDEV"], ["STDEV.P", "STDEVP"], ["VAR.S", "VAR"], ["VAR.P", "VARP"], ["PERCENTILE.INC", "PERCENTILE"], ["QUARTILE.INC", "QUARTILE"]]) SHEET_FUNCTIONS[now] = SHEET_FUNCTIONS[was];

/** What came to Excel after its file was settled is written in the file with a mark before it; without the mark Excel says «#NAME?» until the cell is typed again. */
const MARKED = ["CONCAT", "IFS", "IFNA", "MAXIFS", "MINIFS", "SWITCH", "TEXTJOIN", "XLOOKUP", "XOR", "DAYS", "ISOWEEKNUM", "MODE.SNGL", "RANK.EQ", "STDEV.S", "STDEV.P", "VAR.S", "VAR.P", "PERCENTILE.INC", "QUARTILE.INC", "NORM.DIST", "NORM.INV", "NORM.S.DIST", "NORM.S.INV", "T.TEST", "CEILING.MATH", "FLOOR.MATH", "NUMBERVALUE", "UNICHAR", "UNICODE"];
const MARK = new RegExp(`"(?:[^"]|"")*"|(?<![\\p{L}\\p{N}_.])(${MARKED.map((n) => n.replace(/\./g, "\\.")).join("|")})(?=\\s*\\()`, "giu");
export const forExcel = (formula: string): string => formula.replace(MARK, (all: string, name?: string) => (name ? `_xlfn.${name.toUpperCase()}` : all));
