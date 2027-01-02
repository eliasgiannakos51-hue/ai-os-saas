/**
 * NEXT MONTH, FROM THE MONTHS THERE ARE (the owner's «6. ANALYZE: ΝΕΑ ΟΘΟΝΗ»,
 * docs/design/approved/04-Analyze.png: «For November — Estimate — Likely
 * range»). Arithmetic over the person's rows; no model is asked.
 *
 * IT SAYS NO WHEN THERE IS TOO LITTLE. Fewer than MIN_MONTHS whole months is a
 * refusal with the number of months there are, never a guess with a wide range.
 * A month still running, at either end, is left out: half a month reads as a
 * collapse.
 *
 * THE METHOD, in full, because the screen has to be able to say it: a straight
 * line through the last twenty-four whole months at most. With twenty-four,
 * its slope is read year against year, each month with its own (a line fitted
 * straight through two years that begin in winter and end in autumn slopes down
 * when nothing fell), and the month's own habit is put on it: how far above or
 * below the line that calendar month stood each year. The range is where four months in five
 * would fall if the scatter round the line stays what it was.
 *
 * Pure: scripts/tests/analyze-stage.test.mjs runs it against series whose next
 * value is known.
 */
export const MIN_MONTHS = 6;
const SEASON_MONTHS = 24;

export type ForecastRow = { group: string; value: number; low: number; high: number; last: number; months: number };
export type Forecast =
  | { ok: true; month: string; dateColumn: string; seasonal: boolean; rows: ForecastRow[] }
  | { ok: false; dateColumn: string; months: number };

export type DatedValue = { date: string; value: number };

export const monthNo = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
export const monthName = (n: number) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
const daysIn = (n: number) => new Date(Date.UTC(Math.floor(n / 12), (n % 12) + 1, 0)).getUTCDate();

/** Eighty in a hundred, for a line through n months: Student's t at n − 2. */
function t80(freedom: number): number {
  const table = [3.078, 1.886, 1.638, 1.533, 1.476, 1.44, 1.415, 1.397, 1.383, 1.372, 1.363, 1.356, 1.35, 1.345, 1.341, 1.337, 1.333, 1.33, 1.328, 1.325, 1.323, 1.321];
  return table[Math.min(table.length, Math.max(1, freedom)) - 1];
}

/** The first and last WHOLE month the dates cover, or null for none. */
export function wholeMonths(dates: readonly string[]): { from: number; to: number } | null {
  if (dates.length === 0) return null;
  let min = dates[0];
  let max = dates[0];
  const days = new Set<string>();
  for (const d of dates) {
    if (d < min) min = d;
    if (d > max) max = d;
    days.add(d);
  }
  let from = monthNo(min);
  let to = monthNo(max);
  // One row a month is a table of months: every one of them is whole.
  const monthly = days.size <= to - from + 1;
  if (!monthly) {
    if (Number(min.slice(8, 10)) > 4) from++;
    if (Number(max.slice(8, 10)) < daysIn(to) - 3) to--;
  }
  return to >= from ? { from, to } : null;
}

/** One series, month by month: added up, or averaged. A month with no row is a zero when adding and unknown when averaging. */
export function byMonth(values: readonly DatedValue[], span: { from: number; to: number }, average: boolean): { month: number; value: number }[] {
  const sums = new Map<number, { sum: number; n: number }>();
  for (const { date, value } of values) {
    const m = monthNo(date);
    if (m < span.from || m > span.to) continue;
    const cell = sums.get(m) ?? { sum: 0, n: 0 };
    cell.sum += value;
    cell.n++;
    sums.set(m, cell);
  }
  const out: { month: number; value: number }[] = [];
  for (let m = span.from; m <= span.to; m++) {
    const cell = sums.get(m);
    if (cell) out.push({ month: m, value: average ? cell.sum / cell.n : cell.sum });
    else if (!average) out.push({ month: m, value: 0 });
  }
  return out;
}

/** The value of month `next`, and the range round it; null with too few months. */
export function nextValue(series: readonly { month: number; value: number }[], next: number): { value: number; low: number; high: number; seasonal: boolean; months: number } | null {
  const points = series.slice(-SEASON_MONTHS);
  const n = points.length;
  if (n < MIN_MONTHS) return null;
  const mx = points.reduce((s, p) => s + p.month, 0) / n;
  const my = points.reduce((s, p) => s + p.value, 0) / n;
  const sxx = points.reduce((s, p) => s + (p.month - mx) ** 2, 0);
  const years = n >= SEASON_MONTHS && points[n - 1].month - points[0].month === n - 1;
  const slope = years
    ? points.slice(12).reduce((s, p, i) => s + (p.value - points[i].value) / 12, 0) / (n - 12)
    : sxx === 0 ? 0 : points.reduce((s, p) => s + (p.month - mx) * (p.value - my), 0) / sxx;
  const line = (m: number) => my + slope * (m - mx);

  const seasonal = years && points.every((p) => p.value >= 0) && points.every((p) => line(p.month) > 0) && line(next) > 0;
  const habit = new Map<number, number>();
  if (seasonal) {
    for (let c = 0; c < 12; c++) {
      const same = points.filter((p) => p.month % 12 === c);
      if (same.length > 0) habit.set(c, same.reduce((s, p) => s + p.value / line(p.month), 0) / same.length);
    }
  }
  const expected = (m: number) => line(m) * (seasonal ? (habit.get(m % 12) ?? 1) : 1);
  // The habits were read off the same months, so each costs the scatter a degree of freedom.
  const freedom = Math.max(1, n - 2 - (seasonal ? 11 : 0));
  const scatter = Math.sqrt(points.reduce((s, p) => s + (p.value - expected(p.month)) ** 2, 0) / freedom);
  const reach = t80(freedom) * scatter * Math.sqrt(1 + 1 / n + (sxx === 0 ? 0 : (next - mx) ** 2 / sxx));
  const value = expected(next);
  // Nothing that was never below zero is expected to go there.
  const floor = points.every((p) => p.value >= 0) ? 0 : -Infinity;
  return { value: Math.max(floor, value), low: Math.max(floor, value - reach), high: Math.max(floor, value + reach), seasonal, months: n };
}

/** The month after the last whole one, for each group, biggest first. */
export function forecastNext(groups: ReadonlyMap<string, readonly DatedValue[]>, o: { dateColumn: string; average: boolean; most?: number }): Forecast | null {
  const span = wholeMonths([...groups.values()].flatMap((g) => g.map((v) => v.date)));
  if (!span) return null;
  const months = span.to - span.from + 1;
  if (months < MIN_MONTHS) return { ok: false, dateColumn: o.dateColumn, months };
  const next = span.to + 1;
  const ranked = [...groups.entries()]
    .map(([group, values]) => ({ group, series: byMonth(values, span, o.average) }))
    .map((g) => ({ ...g, size: g.series.reduce((s, p) => s + Math.abs(p.value), 0) }))
    .sort((a, b) => b.size - a.size || a.group.localeCompare(b.group))
    .slice(0, o.most ?? 5);
  const rows: ForecastRow[] = [];
  let seasonal = false;
  for (const { group, series } of ranked) {
    const v = nextValue(series, next);
    if (!v) continue;
    seasonal ||= v.seasonal;
    rows.push({ group, value: v.value, low: v.low, high: v.high, last: series[series.length - 1].value, months: v.months });
  }
  return rows.length > 0 ? { ok: true, month: monthName(next), dateColumn: o.dateColumn, seasonal, rows } : { ok: false, dateColumn: o.dateColumn, months };
}
