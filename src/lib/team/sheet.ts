import type { Books } from "@/lib/sheets/saved";
import type { SheetData } from "@/lib/sheets/engine";
import { HIDDEN_SHEET, readExtras, withExtras, type Extras } from "@/lib/sheets/extras";
import { reshape, type Axis } from "@/lib/sheets/move";
import { parseRef, refOf } from "@/lib/sheets/refs";
import { standing } from "@/lib/team/merge";
import { alike, joined } from "@/lib/team/tree";

/**
 * TWO PEOPLE'S CHANGES TO ONE WORKBOOK, MADE ONE (docs/QUEUE.md CO51.1; the switch "team-space").
 *
 * Cell by cell: what only one of them wrote stays as it is, a cell that both wrote has what the one who came second wrote, and who
 * wrote what is kept beside it (lib/team/together-store.ts).
 *
 * ROWS AND COLUMNS FIRST. When one of them has put a row in, the other's B7 is now B8. So what each did to the rows and columns of a
 * sheet is found, and done to the other's too, with the formulas following as they do under the hand (lib/sheets/move.ts). Only then are the
 * two compared cell by cell. A row that one took out and the other wrote in meanwhile stays.
 *
 * Pure: scripts/tests/team-things.test.mjs runs it, with thousands of pairs of changes made by chance.
 */
type Line = Map<number, string>;
/** The sheet as lines along one way: for each row (or column), what it has in it. */
function linesOf(sheet: SheetData, axis: Axis): Map<number, Line> {
  const out = new Map<number, Line>();
  for (const [ref, value] of Object.entries(sheet)) {
    const p = parseRef(ref);
    if (!p || value === "") continue;
    const at = axis === "row" ? p.row : p.col, across = axis === "row" ? p.col : p.row;
    if (!out.has(at)) out.set(at, new Map());
    out.get(at)!.set(across, value);
  }
  return out;
}
/** A line as one string that does not change when the sheet around it moves: a formula without the places that it reads. */
const faceOf = (line: Line | undefined): string => (line ? [...line].sort(([a], [b]) => a - b).map(([k, v]) => `${k}:${v.startsWith("=") ? v.replace(/\$?[A-Za-z]{1,3}\$?\d{1,6}/g, "#").replace(/#REF!/g, "#") : v}`).join("\u0001") : "");

const LIKE_LINE = 0.3, MOST_LINES = 400;
/** How much of two lines is the same, cell by cell: 1 for the same line, and for two that are empty. What stands in many lines, such as the same
 *  formula all the way down, says little of which line it is, and counts for as little. */
function likeness(all: readonly string[]): (a: string, b: string) => number {
  const seen = new Map<string, number>(), cells = new Map(all.map((l) => [l, l ? l.split("\u0001") : []]));
  for (const l of all) for (const c of cells.get(l)!) seen.set(c, (seen.get(c) ?? 0) + 1);
  // Each line is in the list twice, as it was and as it is: what is in one line alone counts for one.
  const worth = (c: string) => 1 / Math.max(1, (seen.get(c) ?? 1) / 2), sum = (x: readonly string[]) => x.reduce((n, c) => n + worth(c), 0);
  return (a, b) => {
    if (a === b) return 1;
    const x = cells.get(a) ?? [], y = cells.get(b) ?? [];
    if (x.length === 0 || y.length === 0) return 0;
    const have = new Set(y);
    return (2 * sum(x.filter((c) => have.has(c)))) / (sum(x) + sum(y));
  };
}
/** Lines that were written in, put beside what they were: the same order, and as alike as can be. An empty one is written in by whatever stands there now. */
function beside(was: readonly string[], now: readonly string[], likeLine: (a: string, b: string) => number): number[] {
  const n = was.length, m = now.length, out = new Array<number>(n).fill(-1);
  if (n > 0 && m > 0 && n <= MOST_LINES && m <= MOST_LINES) {
    const like = was.map((a) => now.map((b) => { const r = likeLine(a, b); return r >= LIKE_LINE ? r : 0; })), best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], like[i][j] > 0 ? like[i][j] + best[i + 1][j + 1] : 0);
    for (let i = 0, j = 0; i < n && j < m;) { if (like[i][j] > 0 && best[i][j] === like[i][j] + best[i + 1][j + 1]) { out[i] = j; i++; j++; } else if (best[i][j] === best[i + 1][j]) i++; else j++; }
  }
  for (let i = 0, j = 0; i < n;) {
    if (out[i] >= 0) { j = out[i] + 1; i++; continue; }
    let e = i;
    while (e < n && out[e] < 0) e++;
    const until = e < n ? out[e] : m;
    for (; i < e && j < until; i++) if (was[i] === "") { out[i] = j; j++; }
    i = e;
  }
  return out;
}
/** Where each line of `was` is in `now` (from 0), or -1 when it was taken out. A line past the end of `now` is an empty one in its place. */
function places(was: readonly string[], now: readonly string[], axis: Axis, likeLine: (a: string, b: string) => number): number[] {
  // A blank line is like any other blank one: it says nothing of what moved, and is not asked.
  const full = (x: readonly string[]) => x.flatMap((l, i) => (l === "" ? [] : [i])), a = full(was), b = full(now), here = was.map((_, k) => k);
  const told = Array.from(standing(a.map((i) => was[i]), b.map((i) => now[i]))).flatMap((n, i) => (n >= 0 ? [[a[i], b[n]] as const] : [])), out = new Array<number>(was.length).fill(-1);
  let i = 0, j = 0;
  for (const [x, n] of [...told, [was.length, now.length] as const]) {
    beside(was.slice(i, x), now.slice(j, n), likeLine).forEach((at, k) => { if (at >= 0) out[i + k] = j + at; });
    if (x < was.length) out[x] = n;
    i = x + 1; j = n + 1;
  }
  // NOTHING HAS MOVED UNLESS SOMETHING IS FOUND IN ANOTHER PLACE. A line that is different where it stood was written over, and one that is gone
  // from the end pushed nobody. A column is long and is written in all the way down, so for it only one that is found whole counts.
  return (axis === "row" ? out.some((n, k) => n >= 0 && n !== k && was[k] !== "") : told.some(([i, n]) => i !== n)) ? out : here;
}

/** `fill`: whose line stands there empty, and is to have again what it had. */
type Entry = { b: number; m: number; t: number; fill?: "m" | "t" };
type Three = { b: Books; m: Books; t: Books };
/** The lines of a sheet along one way, as all three are to have them: what stayed, what each of them put in, and what one took out that the other wrote in. */
function inLine({ b, m, t }: Three, n: number, axis: Axis, named: (n: number) => string): Three {
  const lines = { b: linesOf(b[n], axis), m: linesOf(m[n], axis), t: linesOf(t[n], axis) }, length = (l: Map<number, Line>) => Math.max(0, ...l.keys()), long = Math.max(length(lines.b), length(lines.m), length(lines.t));
  const faces = (l: Map<number, Line>, to: number) => Array.from({ length: to }, (_, i) => faceOf(l.get(i + 1))), base = faces(lines.b, long), mine = faces(lines.m, length(lines.m)), theirs = faces(lines.t, length(lines.t));
  const likeMine = likeness([...base, ...mine]), likeTheirs = likeness([...base, ...theirs]), inMine = places(base, mine, axis, likeMine), inTheirs = places(base, theirs, axis, likeTheirs), all: Entry[] = [], entry = (b: number, m: number, t: number, fill?: "m" | "t") => all.push({ b, m, t, ...(fill ? { fill } : {}) });
  let j = 0, k = 0;
  const clash = (x: number, y: number) => { const a = lines.m.get(x + 1), c = lines.t.get(y + 1); return Boolean(a && c) && [...a!].some(([at, v]) => c!.has(at) && c!.get(at) !== v); };
  for (let i = 0; i < long; i++) {
    const x = inMine[i], y = inTheirs[i];
    // What was put in above it.
    for (; y >= 0 && k < y; k++) entry(-1, -1, k);
    for (; x >= 0 && j < x; j++) entry(-1, j, -1);
    if (base[i] === "" && x >= 0 && y >= 0 && clash(x, y)) {
      // Both have begun to write under the same list: theirs, and mine under it.
      let e = i;
      while (e < long && base[e] === "" && inMine[e] === x + e - i && inTheirs[e] === y + e - i && (mine[inMine[e]] || theirs[inTheirs[e]])) e++;
      for (let q = i; q < e; q++) if (theirs[inTheirs[q]]) entry(q, -1, inTheirs[q]);
      for (let q = i; q < e; q++) if (mine[inMine[q]]) entry(-1, inMine[q], -1);
      j = x + e - i; k = y + e - i; i = e - 1;
      continue;
    }
    if (x >= 0 || y >= 0) {
      // Taken out by one: out, unless the other has written in it meanwhile.
      // A line that was emptied where it stands is the same as one that was taken out.
      const rows = axis === "row" && base[i] !== "", a = mine[x] ?? "", c = theirs[y] ?? "";
      const otherMine = rows && a !== "" && a !== base[i] && likeMine(base[i], a) < LIKE_LINE, otherTheirs = rows && c !== "" && c !== base[i] && likeTheirs(base[i], c) < LIKE_LINE;
      // Another line stands in its place, and the other has written in the one that was there: both are lines.
      if (x >= 0 && y >= 0 && a !== c && ((otherMine && c !== base[i]) || (otherTheirs && a !== base[i]))) {
        if (!otherMine || !otherTheirs) entry(i, otherMine ? -1 : x, otherTheirs ? -1 : y);
        if (otherTheirs) entry(-1, -1, y);
        if (otherMine) entry(-1, x, -1);
      } else if (x >= 0 && y >= 0) entry(i, x, y, rows && !a && c && c !== base[i] ? "m" : rows && !c && a && a !== base[i] ? "t" : undefined);
      else if (x >= 0 && (mine[x] ?? "") !== base[i]) entry(i, x, -1);
      else if (y >= 0 && (theirs[y] ?? "") !== base[i]) entry(i, -1, y);
    }
    if (x >= 0) j = x + 1;
    if (y >= 0) k = y + 1;
  }
  for (; k < theirs.length; k++) entry(-1, -1, k);
  for (; j < mine.length; j++) entry(-1, j, -1);
  if (all.every((e, at) => e.b === at && e.m === at && e.t === at && !e.fill) && all.length === long) return { b, m, t };

  const arranged = (books: Books, of: "b" | "m" | "t", last: number): Books => {
    const stay = new Set(all.map((e) => e[of]));
    let next = books;
    for (let at = last - 1; at >= 0; at--) if (!stay.has(at)) next = reshape(next, n, named, axis, at + 1, -1);
    all.forEach((e, at) => { if (e[of] < 0) next = reshape(next, n, named, axis, at + 1, 1); });
    return next;
  };
  const nb = arranged(b, "b", long), filled = (books: Books, of: "m" | "t"): Books => {
    const from = linesOf(nb[n], axis), cells: SheetData = { ...books[n] };
    all.forEach((e, at) => { if ((e[of] < 0 && e.b >= 0) || e.fill === of) for (const [across, v] of from.get(at + 1) ?? []) cells[refOf(axis === "row" ? at + 1 : across, axis === "row" ? across : at + 1)] = v; });
    return { ...books, [n]: cells };
  };
  return { b: nb, m: filled(arranged(m, "m", Math.max(long, mine.length)), "m"), t: filled(arranged(t, "t", Math.max(long, theirs.length)), "t") };
}

const seen = (books: Books): Books => Object.fromEntries(Object.entries(books).filter(([k]) => Number(k) !== HIDDEN_SHEET));
const extrasOf = (books: Books): Extras => readExtras(books);

/** `base` is what both had; `mine` comes second, over `theirs`. `named`: what each sheet is called in a formula. */
export function joinedBooks(base: Books, mine: Books, theirs: Books, named: (n: number) => string): Books {
  if (alike(mine, theirs) || alike(base, mine)) return theirs;
  if (alike(base, theirs)) return mine;
  let b = base, m = mine, t = theirs;
  for (const key of Object.keys(base)) {
    const n = Number(key);
    if (n === HIDDEN_SHEET) continue;
    for (const axis of ["row", "col"] as const) {
      if (!m[n] || !t[n] || !b[n]) continue;
      ({ b, m, t } = inLine({ b, m, t }, n, axis, named));
    }
  }
  // The charts, the names of the tabs and the title are kept in a sheet of their own, by their place in a list: they are read as what they are,
  // or two charts that two people drew at once would stand in the same cell.
  const cells = joined(seen(b), seen(m), seen(t), { words: false }) as Books, beside = joined(extrasOf(b), extrasOf(m), extrasOf(t), { words: false }) as Extras;
  return withExtras(cells, { ...beside, charts: [...new Map(beside.charts.map((c) => [c.id, c])).values()] });
}

/** Where a row or a column of a sheet is after a change (from 1), or -1 when it is out: for whoever is in a cell while another puts a row in above it. */
export function wentTo(was: SheetData, now: SheetData, axis: Axis): (at: number) => number {
  const a = linesOf(was, axis), b = linesOf(now, axis), long = Math.max(0, ...a.keys(), ...b.keys()), last = Math.max(0, ...b.keys());
  const faces = (l: Map<number, Line>, to: number) => Array.from({ length: to }, (_, i) => faceOf(l.get(i + 1))), x = faces(a, long), y = faces(b, last), to = places(x, y, axis, likeness([...x, ...y]));
  // What is under everything goes with the last line that is still there.
  const end = to.findLastIndex((n) => n >= 0), past = end >= 0 ? to[end] - end : 0;
  return (at) => (at > to.length ? Math.max(1, at + past) : to[at - 1] >= 0 ? to[at - 1] + 1 : -1);
}

/** What changed between two forms of a workbook, as somebody reads it: «B7: 120» and what it is now. A row that only moved down has not changed. */
export function cellsChanged(before: Books, after: Books, named: (n: number) => string, most: number): { was: string; now: string }[] {
  const out: { was: string; now: string }[] = [], sheets = [...new Set([...Object.keys(before), ...Object.keys(after)])].map(Number).sort((a, b) => a - b), many = sheets.length > 1;
  const places = (v: string) => v.replace(/\$?[A-Za-z]{1,3}\$?\d{1,6}/g, "#");
  for (const n of sheets) {
    const a = before[n] ?? {}, b = after[n] ?? {}, row = wentTo(a, b, "row"), col = wentTo(a, b, "col"), where = (r: string) => `${many ? `${named(n)}, ` : ""}${r}: `, all: { row: number; col: number; was: string; now: string }[] = [], met = new Set<string>();
    for (const [ref, was] of Object.entries(a)) {
      const p = parseRef(ref);
      if (!p || was === "") continue;
      const y = row(p.row), x = col(p.col), to = y > 0 && x > 0 ? refOf(y, x) : "", now = to ? (b[to] ?? "") : "";
      if (to) met.add(to);
      if (now === was || (to !== ref && was.startsWith("=") && now.startsWith("=") && places(was) === places(now))) continue;
      all.push({ row: to ? y : p.row, col: to ? x : p.col, was: `${where(ref)}${was}`, now: now ? `${where(to)}${now}` : "" });
    }
    for (const [ref, now] of Object.entries(b)) { const p = parseRef(ref); if (p && now !== "" && !met.has(ref)) all.push({ row: p.row, col: p.col, was: "", now: `${where(ref)}${now}` }); }
    for (const c of all.sort((p, q) => p.row - q.row || p.col - q.col)) { if (out.length >= most) return out; out.push({ was: c.was, now: c.now }); }
  }
  return out;
}
