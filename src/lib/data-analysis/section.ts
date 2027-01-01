/**
 * ONE QUESTION, AS THE APPROVED SCREEN SHOWS IT (docs/design/approved/
 * 04-Analyze.png): its big numbers, what its chart is, next month, and how
 * each was worked out. Read from the stored result (lib/data-analysis/query.ts)
 * and nothing else, so the screen, the PDF, the Excel file, the document and
 * the slides made of it say the same.
 *
 * `Say` is a translator: `t` in the browser, emailTranslator on the server.
 * Every message here is plain placeholders for that reason, with no plural.
 *
 * Pure: scripts/tests/analyze-stage.test.mjs runs it.
 */
import type { Filter, QueryPeriod, QueryResult } from "@/lib/data-analysis/query";

export type Say = (key: string, vars?: Record<string, string>) => string;

export const numberText = (v: number, locale: string) => new Intl.NumberFormat(locale, { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }).format(v);
export const changeText = (v: number, locale: string) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" }).format(v);
const shareText = (v: number, locale: string) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(v);

/** «2026-11» as the reader names it: «Νοέ 2026». */
export function periodText(group: string, period: QueryPeriod | undefined, locale: string): string {
  if (!period || period === "year") return group;
  const iso = period === "month" ? `${group}-01` : group;
  const d = new Date(`${iso}T00:00:00Z`);
  if (!Number.isFinite(d.getTime())) return group;
  return d.toLocaleDateString(locale, period === "month" ? { month: "short", year: "numeric", timeZone: "UTC" } : { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** The month a forecast is for, by its name: «Νοέμβριος 2026». */
export function forecastMonth(month: string, locale: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC" });
}

/** A month's name standing by itself. Asked for alone, Greek and others give the form that follows a day («Δεκεμβρίου»). */
function monthName(month: number, locale: string): string {
  const parts = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).formatToParts(new Date(Date.UTC(2026, month - 1, 1)));
  return parts.find((p) => p.type === "month")?.value ?? String(month);
}

/** A group's name; the whole table and the empty cells have none of their own. */
export function groupText(group: string, result: QueryResult, locale: string, say: Say): string {
  if (group === "(blank)") return say("blank");
  if (group === "all" && !result.query.groupBy) return say("whole");
  return periodText(group, result.query.period, locale);
}

export type Tile = { label: string; value: string; under: string };

/** At most three big numbers: what somebody who reads nothing else should see. */
export function tilesOf(result: QueryResult, locale: string, say: Say): Tile[] {
  const { query, rows } = result;
  const name = (g: string) => groupText(g, result, locale, say);
  if (rows.length === 0) return [];
  if (query.compare) {
    const versus = say("versus", { a: query.compare.a.label, b: query.compare.b.label });
    const moved = rows.flatMap((r) => (r.other && r.other.value !== 0 ? [{ label: name(r.group), by: (r.value - r.other.value) / Math.abs(r.other.value) }] : []));
    const up = [...moved].sort((a, b) => b.by - a.by);
    // The two that rose most and the one that fell most; all risen, the three first.
    const fell = up[up.length - 1];
    const chosen = up.length <= 3 ? up : fell.by < 0 ? [up[0], up[1], fell] : up.slice(0, 3);
    if (chosen.length > 0) return chosen.map((c) => ({ label: c.label, value: changeText(c.by, locale), under: versus }));
    return rows.slice(0, 3).map((r) => ({ label: name(r.group), value: numberText(r.value, locale), under: query.compare!.a.label }));
  }
  if (query.period) {
    const last = rows[rows.length - 1];
    const before = rows[rows.length - 2];
    const top = rows.reduce((m, r) => (r.value > m.value ? r : m));
    const low = rows.reduce((m, r) => (r.value < m.value ? r : m));
    const tiles: Tile[] = [{ label: name(last.group), value: numberText(last.value, locale), under: before && before.value !== 0 ? say("sinceBefore", { change: changeText((last.value - before.value) / Math.abs(before.value), locale), before: name(before.group) }) : say("latest") }];
    if (rows.length > 2) tiles.push({ label: name(top.group), value: numberText(top.value, locale), under: say("highest") }, { label: name(low.group), value: numberText(low.value, locale), under: say("lowest") });
    return tiles;
  }
  const whole = result.total ?? 0;
  return rows.slice(0, 3).map((r) => ({
    label: name(r.group),
    value: numberText(r.value, locale),
    under: query.groupBy && whole > 0 && r.value >= 0 ? say("ofAll", { share: shareText(r.value / whole, locale) }) : say("fromRows", { rows: numberText(r.rows, locale) }),
  }));
}

function filterText(f: Filter, locale: string, say: Say): string {
  if (f.op === "months") {
    const months = f.value.split(/[^0-9]+/).map(Number).filter((m) => m >= 1 && m <= 12);
    return `${f.column}: ${months.map((m) => monthName(m, locale)).join(", ")}`;
  }
  return f.op === "contains" ? say("containing", { column: f.column, value: f.value }) : `${f.column} ${f.op} ${f.value}`;
}

/** How it was worked out, a sentence to a line: the arithmetic, the rows, and the method of next month. */
export function howOf(result: QueryResult, locale: string, say: Say): string[] {
  const { query, forecast } = result;
  const measure = query.measure ?? "";
  const what = query.aggregation === "sum" ? say("howSum", { measure }) : query.aggregation === "mean" ? say("howMean", { measure }) : query.aggregation === "min" ? say("howMin", { measure }) : query.aggregation === "max" ? say("howMax", { measure }) : say("howCount");
  const each = !query.groupBy
    ? say("howWhole")
    : query.period
      ? query.period === "day" ? say("howDay", { column: query.groupBy }) : query.period === "week" ? say("howWeek", { column: query.groupBy }) : query.period === "month" ? say("howMonth", { column: query.groupBy }) : say("howYear", { column: query.groupBy })
      : say("howEach", { column: query.groupBy });
  const all = (list: readonly Filter[]) => list.map((f) => filterText(f, locale, say)).join(" · ");
  const lines = [`${what} ${each}`];
  if (query.filters.length > 0) lines.push(say("howOnly", { filters: all(query.filters) }));
  if (query.compare) lines.push(`${query.compare.a.label}: ${all(query.compare.a.filters)}`, `${query.compare.b.label}: ${all(query.compare.b.filters)}`);
  lines.push(say("howRows", { matched: numberText(result.matchedRows, locale), total: numberText(result.totalRows, locale) }));
  if (forecast?.ok) lines.push(say(forecast.seasonal ? "howSeason" : "howLine", { months: String(Math.max(...forecast.rows.map((r) => r.months))), column: forecast.dateColumn }));
  return lines;
}

/** The words over a chart: what its numbers are. */
export function measureText(result: QueryResult, say: Say): string {
  const { aggregation, measure = "" } = result.query;
  return aggregation === "count" ? say("rowsCounted") : aggregation === "mean" ? say("averageOf", { measure }) : aggregation === "min" ? say("lowestOf", { measure }) : aggregation === "max" ? say("highestOf", { measure }) : measure;
}
