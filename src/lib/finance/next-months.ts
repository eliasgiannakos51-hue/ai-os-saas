/**
 * THE NEXT THREE MONTHS, FROM THE MONTHS THERE WERE (docs/BUILD-SPECS.md 3Β Προβλέψεις, scenarios 3, 4 and 5), behind the
 * switch "next-months": what usually comes in and goes out, with the range round each, and four ways it may go, each with
 * what it takes for granted said in words.
 *
 * ARITHMETIC OVER THE PERSON'S OWN ENTRIES, by the method of lib/data-analysis/forecast.ts, which says it in full; no model is
 * asked. THE MONTH THAT IS RUNNING IS LEFT OUT, and so is a first month that began half-way. With fewer than six whole
 * months there is no forecast: it says how many there are and how many more it takes.
 *
 * Pure: scripts/tests/next-months.test.mjs runs it, and the screen and the server both do.
 */
import { MIN_MONTHS, byMonth, monthName, monthNo, nextValue } from "@/lib/data-analysis/forecast";

export const AHEAD = 3, PAST_SHOWN = 12;
export type Dated = { day: string; type: "income" | "expense"; amount: number };
export type Range = { value: number; low: number; high: number };
export type MonthAhead = { month: string; income: Range; expense: Range };
export type Ahead =
  | { ok: false; /** Whole months there are. */ months: number; /** How many more it takes. */ need: number }
  | { ok: true; from: number; seasonal: boolean; past: { month: string; left: number }[]; months: MonthAhead[] };

const whole = (n: number) => Math.round(n);
export function aheadOf(entries: readonly Dated[], today: string): Ahead {
  const last = monthNo(today) - 1, before = entries.filter((e) => monthNo(e.day) <= last);
  if (before.length === 0) return { ok: false, months: 0, need: MIN_MONTHS };
  const first = before.reduce((m, e) => (e.day < m ? e.day : m), before[0]!.day), from = monthNo(first) + (Number(first.slice(8, 10)) > 4 ? 1 : 0), months = Math.max(0, last - from + 1);
  if (months < MIN_MONTHS) return { ok: false, months, need: MIN_MONTHS - months };
  const series = (type: Dated["type"]) => byMonth(before.filter((e) => e.type === type).map((e) => ({ date: e.day, value: e.amount })), { from, to: last }, false), income = series("income"), expense = series("expense");
  let seasonal = false;
  const range = (s: typeof income, m: number): Range => { const v = nextValue(s, m)!; seasonal ||= v.seasonal; return { value: whole(v.value), low: whole(v.low), high: whole(v.high) }; };
  const ahead = Array.from({ length: AHEAD }, (_, i): MonthAhead => ({ month: monthName(last + 1 + i), income: range(income, last + 1 + i), expense: range(expense, last + 1 + i) }));
  return { ok: true, from: Math.min(months, 24), seasonal, past: income.map((p, i) => ({ month: monthName(p.month), left: whole(p.value - expense[i]!.value) })).slice(-PAST_SHOWN), months: ahead };
}

export const WAYS = ["usual", "good", "hard", "own"] as const;
export type Way = (typeof WAYS)[number];
/** The person's own: so many per cent more or less coming in, and so much more or less going out every month. */
export type Own = { income: number; expense: number };
export const MOST_PERCENT = 200, MOST_EXTRA = 1_000_000;
/**
 * One way it may go. «Good» is income at the top of its range and the usual expenses; «hard» is income at the bottom and
 * expenses at the top. They are the ends of what usually happens, not the best and the worst that can.
 */
export function wayOf(months: readonly MonthAhead[], way: Way, own: Own = { income: 0, expense: 0 }): { month: string; income: number; expense: number; left: number }[] {
  return months.map((m) => {
    const income = way === "good" ? m.income.high : way === "hard" ? m.income.low : way === "own" ? whole(m.income.value * (1 + own.income / 100)) : m.income.value;
    const expense = way === "hard" ? m.expense.high : way === "own" ? Math.max(0, whole(m.expense.value + own.expense)) : m.expense.value;
    return { month: m.month, income, expense, left: income - expense };
  });
}
/** A number of the person's own, as it is typed: «-10», «15,5». Nothing typed is nothing changed; what is no number, null. */
export function readOwn(typed: string, most: number): number | null {
  const s = typed.trim().replace(/[−–]/g, "-").replace(",", ".");
  if (s === "" || s === "-" || s === "+") return 0;
  const n = Number(s);
  return /^[+-]?\d+(\.\d{1,2})?$/.test(s) && Math.abs(n) <= most ? n : null;
}
