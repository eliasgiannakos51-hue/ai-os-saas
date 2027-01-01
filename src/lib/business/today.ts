/**
 * THE DAY OF THE BUSINESS, AND «ΤΙ ΑΛΛΑΞΕ ΑΥΤΗ ΤΗΝ ΕΒΔΟΜΑΔΑ;» (docs/QUEUE.md FS47.5; the switch "business-today"): this week
 * until now beside the same days of the week before, by the same rules as the month in Finances
 * (lib/finance/month.ts). Half a week is never set against a whole one.
 *
 * Pure: scripts/tests/business-today.test.mjs.
 */
import { changesSince, monthOf, type Category, type Entry } from "@/lib/finance/month";

const DAY = 86_400_000, plus = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
/** Monday of the week a day is in. */
export const mondayOf = (date: string): string => plus(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
/** From when entries are read for this: the Monday of the week before. */
export const readFrom = (date: string): string => plus(mondayOf(date), -7);

export type Week = { from: string; income: number; expense: number; before: { income: number; expense: number } | null; changes: { category: Category; type: "income" | "expense"; by: number }[] };
export function weekOf(entries: readonly Entry[], date: string): Week | null {
  const monday = mondayOf(date), last = plus(monday, -7), until = plus(date, -7), within = (a: string, b: string) => entries.filter((e) => e.day >= a && e.day <= b);
  const now = monthOf(within(monday, date)), before = monthOf(within(last, until)), had = before.shares.length > 0;
  return now.shares.length === 0 && !had ? null : { from: monday, income: now.income, expense: now.expense, before: had ? { income: before.income, expense: before.expense } : null, changes: had ? changesSince(now, before) : [] };
}
