/**
 * A GOAL WITH A NUMBER (docs/BUILD-SPECS.md 3Γ Στόχοι, scenarios 2 and 3), behind the switch "goal-measure": where it began,
 * where it is, where it has to get, whether that is on the way, and how much a week it takes from here.
 *
 * ON THE WAY is the straight line from the day it was set to the day it has to be done, ten points either side; with no such day
 * nothing is said of pace. A goal may also have to go down: what is owed, what is late.
 *
 * Pure: scripts/tests/goal-measure.test.mjs runs it, and the screen and the server both do.
 */
export const SOURCES = ["typed", "income", "won"] as const;
/** Typed by the person; what came in, from Finances; contacts that were won, from Sales. The last two from the day it was set. */
export type Source = (typeof SOURCES)[number];
export type Reading = { day: string; value: number };
export type Measure = { name: string; source: Source; start: number; target: number; by: string | null; since: string; readings: Reading[] };
export const MAX_NAME = 80, MOST_READINGS = 400, LOOK_AGAIN = 7;
const DAY = /^\d{4}-\d{2}-\d{2}$/, days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
export const isDay = (v: unknown): v is string => typeof v === "string" && DAY.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`));
const amount = (v: unknown): number | null => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN; return Number.isFinite(n) && Math.abs(n) < 1e13 ? Math.round(n * 100) / 100 : null; };

/** One reading a day, the last one typed, in the order of the days. */
export function readReadings(raw: unknown): Reading[] {
  const by = new Map<string, number>();
  for (const one of Array.isArray(raw) ? raw : []) { const r = one as { day?: unknown; value?: unknown } | null, v = amount(r?.value); if (r && isDay(r.day) && v !== null) by.set(r.day, v); }
  return [...by.entries()].map(([day, value]) => ({ day, value })).sort((a, b) => a.day.localeCompare(b.day)).slice(-MOST_READINGS);
}
/** What was asked for, or null: a name, a beginning, and somewhere else to get. */
export function readWish(raw: unknown, today: string): { name: string; source: Source; start: number; target: number; by: string | null } | null {
  const r = (raw ?? {}) as Record<string, unknown>, name = typeof r.name === "string" ? r.name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME) : "", source = SOURCES.find((s) => s === r.source), target = amount(r.target);
  // What is counted from Finances or Sales begins at nothing, on the day it is set.
  const start = source === "typed" ? amount(r.start) : 0;
  if (!name || !source || start === null || target === null || target === start || (source !== "typed" && target <= 0)) return null;
  if (r.by !== null && r.by !== undefined && r.by !== "" && (!isDay(r.by) || r.by <= today)) return null;
  return { name, source, start, target, by: isDay(r.by) ? r.by : null };
}

export type Standing = {
  now: number; /** Of the way, out of a hundred; under nothing where it went the other way, over a hundred where it passed it. */ percent: number; done: boolean;
  pace: "ahead" | "on" | "behind" | null; /** What it takes each week from today, and how many weeks are left; null with no day, or when it is done. */ aWeek: number | null; weeks: number | null;
  /** A day that has gone, with the goal not reached. */ over: boolean;
  /** Typed by hand, and not looked at for a week. */ look: boolean; lastDay: string | null;
};
export function standingOf(m: Measure, today: string, counted: number | null = null): Standing {
  const last = m.readings.at(-1) ?? null, now = m.source === "typed" ? (last?.value ?? m.start) : (counted ?? 0), way = m.target - m.start, percent = Math.round(((now - m.start) / way) * 100), done = way > 0 ? now >= m.target : now <= m.target;
  const left = m.by ? days(today, m.by) : null, whole = m.by ? Math.max(1, days(m.since, m.by)) : null, due = whole === null ? null : Math.min(100, Math.max(0, (days(m.since, today) / whole) * 100));
  const weeks = left === null || left <= 0 || done ? null : Math.max(1, Math.ceil(left / 7));
  return {
    now, percent, done, weeks, pace: done || due === null ? null : percent >= due + 10 ? "ahead" : percent <= due - 10 ? "behind" : "on",
    aWeek: weeks === null ? null : Math.ceil(((m.target - now) / weeks) * 100) / 100, over: !done && left !== null && left < 0,
    look: m.source === "typed" && !done && days(last?.day ?? m.since, today) >= LOOK_AGAIN, lastDay: last?.day ?? null,
  };
}
/** The line of a goal: where it began, and each reading, for a small picture. */
export const lineOf = (m: Measure): Reading[] => [{ day: m.since, value: m.start }, ...m.readings.filter((r) => r.day > m.since)];
/** A row of public.goal_measures. */
export function toMeasure(r: Record<string, unknown>): Measure {
  return { name: String(r.name ?? ""), source: SOURCES.find((s) => s === r.source) ?? "typed", start: amount(r.start_value) ?? 0, target: amount(r.target_value) ?? 0, by: isDay(r.by_day) ? r.by_day : null, since: String(r.created_at ?? "").slice(0, 10), readings: readReadings(r.readings) };
}
