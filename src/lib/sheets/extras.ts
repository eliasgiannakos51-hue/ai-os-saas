import { cellFromName, cellName } from "@/lib/sheets/grid";
import { CHART_KINDS, MAX_CHARTS, type ChartSpec } from "@/lib/sheets/chart-spec";
import type { CellValue } from "@/lib/sheets/engine";
import type { Books } from "@/lib/sheets/saved";

/**
 * WHAT A WORKBOOK CARRIES BESIDE ITS CELLS (the owner's «28. SHEETS», part 7): its charts, the
 * name of each tab, and its own title.
 *
 * A chart keeps which cells it stands on and never a number, so it follows every change, and it
 * goes into the Excel file as a real chart of Excel (lib/sheets/xlsx.ts already writes one).
 *
 * They are kept in the workbook itself, in a sheet nobody sees: a workbook is a set of sheets by
 * number (lib/sheets/saved.ts), and the last number it allows holds these, one to a cell. So they
 * are saved, brought back and undone together with the cells, and need no column of their own.
 */
export const HIDDEN_SHEET = 1000;
export type KeptChart = ChartSpec & { id: string; sheet: number };
export type Extras = { title: string; names: Record<number, string>; charts: KeptChart[] };
export const sheetsSeen = (books: Books): number[] => Object.keys(books).map(Number).filter((n) => n < HIDDEN_SHEET).sort((a, b) => a - b);

const RANGE = /^[A-Z]{1,3}\d{1,5}:[A-Z]{1,3}\d{1,5}$/;
/** A chart as this tool keeps one, or null: a kind it draws, and two ranges of real cells. */
export function asChart(raw: unknown, sheet: number, id: string): KeptChart | null {
  const c = raw as { kind?: unknown; title?: unknown; categories?: unknown; series?: { name?: unknown; values?: unknown }[] } | null;
  const s = Array.isArray(c?.series) ? c.series[0] : null, kind = CHART_KINDS.find((k) => k === c?.kind), at = (v: unknown) => (typeof v === "string" ? v.trim().toUpperCase().replace(/\$/g, "") : "");
  if (!c || !s || !kind || !RANGE.test(at(c.categories)) || !RANGE.test(at(s.values))) return null;
  return { id, sheet, kind, title: typeof c.title === "string" ? c.title.trim().slice(0, 120) : "", categories: at(c.categories), series: [{ name: typeof s.name === "string" ? s.name.trim().slice(0, 80) : "", values: at(s.values) }] };
}

export function readExtras(books: Books): Extras {
  const out: Extras = { title: "", names: {}, charts: [] };
  for (const [ref, raw] of Object.entries(books[HIDDEN_SHEET] ?? {})) {
    const at = cellFromName(ref);
    if (!at) continue;
    if (at.col === 2 && at.row === 0) out.title = raw.trim().slice(0, 120);
    else if (at.col === 1) out.names[at.row + 1] = raw.trim().slice(0, 31);
    else if (at.col === 0) {
      try {
        const c = JSON.parse(raw) as { id?: unknown; sheet?: unknown }, chart = Number.isInteger(c.sheet) && Number(c.sheet) >= 1 && Number(c.sheet) < HIDDEN_SHEET ? asChart(c, Number(c.sheet), String(c.id ?? ref).slice(0, 40)) : null;
        if (chart) out.charts.push(chart);
      } catch { /* not a chart: left out */ }
    }
  }
  return out;
}
export function withExtras(books: Books, extras: Extras): Books {
  const cells: Record<string, string> = {};
  if (extras.title.trim()) cells.C1 = extras.title.trim();
  for (const [n, name] of Object.entries(extras.names)) if (name.trim() && books[Number(n)]) cells[`B${n}`] = name.trim();
  extras.charts.filter((c) => books[c.sheet]).forEach((c, i) => { cells[`A${i + 1}`] = JSON.stringify(c); });
  const next = { ...books };
  delete next[HIDDEN_SHEET];
  return Object.keys(cells).length > 0 ? { ...next, [HIDDEN_SHEET]: cells } : next;
}

const wordIn = (v: CellValue | undefined) => (typeof v === "string" ? v.trim() : "");
export type Box = { top: number; bottom: number; left: number; right: number };
/** The table a cell stands in: as far as there are cells beside it that are not empty. */
export function tableAround(at: { row: number; col: number }, values: Record<string, CellValue>): Box {
  const has = (r: number, c: number) => { const v = values[cellName(r, c)]; return v !== undefined && v !== null && v !== ""; };
  const box = { top: at.row, bottom: at.row, left: at.col, right: at.col };
  for (let grew = true; grew; ) {
    grew = false;
    const row = (r: number) => r >= 0 && Array.from({ length: box.right - box.left + 1 }, (_, i) => has(r, box.left + i)).some(Boolean);
    const col = (c: number) => c >= 0 && c < 26 && Array.from({ length: box.bottom - box.top + 1 }, (_, i) => has(box.top + i, c)).some(Boolean);
    if (row(box.top - 1)) { box.top--; grew = true; }
    if (row(box.bottom + 1)) { box.bottom++; grew = true; }
    if (col(box.left - 1)) { box.left--; grew = true; }
    if (col(box.right + 1)) { box.right++; grew = true; }
  }
  return box;
}
/** Whether the last row adds up the ones above it in this column: it is their total, not one of them. */
export function endsInTotal(top: number, bottom: number, col: number, values: Record<string, CellValue>): boolean {
  const last = values[cellName(bottom, col)];
  if (bottom - top < 2 || typeof last !== "number") return false;
  let sum = 0;
  for (let r = top; r < bottom; r++) { const v = values[cellName(r, col)]; if (typeof v === "number") sum += v; }
  return Math.abs(sum - last) < 1e-6 * Math.max(1, Math.abs(sum));
}
/**
 * The chart a selection means: names down the first column that has words, numbers down the last
 * that has them, a heading over them if the first row is words. Null when there is nothing to draw.
 */
export function chartOf(range: Box, values: Record<string, CellValue>, id: string, sheet: number): KeptChart | null {
  const at = (r: number, c: number) => values[cellName(r, c)] ?? null, cols = Array.from({ length: Math.min(26, range.right - range.left + 1) }, (_, i) => range.left + i);
  const count = (c: number, test: (v: CellValue) => boolean) => { let n = 0; for (let r = range.top; r <= range.bottom; r++) if (test(at(r, c))) n++; return n; };
  const numbers = cols.filter((c) => count(c, (v) => typeof v === "number") >= 2).at(-1), names = cols.find((c) => c !== numbers && count(c, (v) => wordIn(v ?? undefined) !== "") >= 2) ?? cols.find((c) => c !== numbers);
  if (numbers === undefined || names === undefined) return null;
  const headed = typeof at(range.top, numbers) !== "number", top = headed ? range.top + 1 : range.top;
  let bottom = range.bottom;
  while (bottom > top && at(bottom, numbers) === null && at(bottom, names) === null) bottom--;
  if (endsInTotal(top, bottom, numbers, values)) bottom--;
  if (bottom - top + 1 < 2) return null;
  const ref = (c: number) => `${cellName(top, c)}:${cellName(bottom, c)}`, name = headed ? wordIn(at(range.top, numbers)) : "";
  // Time goes along a line; groups stand beside each other.
  const first = wordIn(at(top, names));
  return { id, sheet, kind: /^\d{4}(-\d{2}){0,2}$/.test(first) ? "line" : "column", title: name, categories: ref(names), series: [{ name, values: ref(numbers) }] };
}

export const MOST_POINTS = 40;
/** The points of a chart as the cells are now. A cell that is empty or words is not a point. */
export function pointsOf(chart: ChartSpec, values: Record<string, CellValue>): { label: string; value: number }[] {
  const span = (r: string) => { const [a, b] = r.split(":").map((x) => cellFromName(x)); return a && b ? { top: Math.min(a.row, b.row), bottom: Math.max(a.row, b.row), col: a.col } : null; };
  const names = span(chart.categories), nums = span(chart.series[0]?.values ?? "");
  if (!names || !nums) return [];
  const out: { label: string; value: number }[] = [];
  for (let i = 0; i <= nums.bottom - nums.top && out.length < MOST_POINTS; i++) {
    const v = values[cellName(nums.top + i, nums.col)], n = values[cellName(names.top + i, names.col)];
    if (typeof v === "number" && Number.isFinite(v)) out.push({ label: n === null || n === undefined ? "" : String(n), value: v });
  }
  return out;
}
/** The charts of one sheet, for the Excel file. */
export const chartsForFile = (charts: readonly KeptChart[], sheet: number): ChartSpec[] => charts.filter((c) => c.sheet === sheet).slice(0, MAX_CHARTS).map(({ kind, title, categories, series }) => ({ kind, title, categories, series }));
