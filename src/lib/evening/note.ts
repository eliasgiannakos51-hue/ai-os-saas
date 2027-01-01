/**
 * THE EVENING NOTE (docs/QUEUE.md GO45.4; the switch "evening-note"): what got done today, what was made, today's money, what was
 * left and what tomorrow has. Written by code from the account's own rows, as the morning's is (lib/morning/note.ts): no
 * model, no charge. AN EVENING WITH NOTHING IN IT SENDS NOTHING, and what was left is said once, with no word about it.
 *
 * Pure: scripts/tests/business-today.test.mjs.
 */
import type { Facts, Line, Say } from "@/lib/morning/note";

export type Evening = { /** Ticked today, in their own words. */ done: string[]; /** Due today and still open. */ left: string[]; made: Omit<NonNullable<Facts["made"]>, "month"> | null; money: Facts["money"]; tomorrow: Facts["today"] };
/** So many are named; the rest are a number. */
export const MOST_NAMED = 3;

const few = (all: readonly string[], say: Say): string => { const named = all.slice(0, MOST_NAMED).join(", "), more = all.length - MOST_NAMED; return more > 0 ? say("andMore", { what: named, count: more }) : named; };
/** `said` are the evening's own words; `morning` the words of the morning note that it borrows (what was made). */
export function eveningLines(e: Evening, said: Say, morning: Say, money: (n: number) => string): Line[] {
  const out: Line[] = [], put = (text: string, href: string | null) => void out.push({ text, href });
  if (e.done.length) put(said("done", { what: few(e.done, said) }), "/dashboard/assistant");
  if (e.made) {
    const parts = (["documents", "slides", "images", "posts", "sites"] as const).filter((k) => e.made![k] > 0).map((k) => morning(`made.${k}`, { count: e.made![k] }));
    if (parts.length) put(said("made", { what: parts.join(", ") }), "/dashboard/my-stuff");
  }
  if (e.money) put(e.money.income && e.money.expense ? said("moneyBoth", { income: money(e.money.income), expense: money(e.money.expense) }) : e.money.income ? said("moneyIn", { income: money(e.money.income) }) : said("moneyOut", { expense: money(e.money.expense) }), "/dashboard/finance");
  if (e.left.length) put(said("left", { what: few(e.left, said) }), "/dashboard/assistant");
  if (e.tomorrow.length) {
    const all = [...e.tomorrow].sort((a, b) => (a.at ?? "99").localeCompare(b.at ?? "99") || a.what.localeCompare(b.what)).map((t) => (t.at ? `${t.at} ${t.what}` : t.what));
    put(said("tomorrow", { what: few(all, said) }), e.tomorrow.some((t) => t.kind === "booking") && e.tomorrow.every((t) => t.kind === "booking") ? "/dashboard/my-business#desk" : "/dashboard/assistant");
  }
  return out;
}

/** Whether it is their hour and today's has not gone. Never after midnight: late is late. */
export function isEvening(row: { evening: boolean; evening_hour: number; last_evening: string | null }, local: { date: string; time: string }): boolean {
  const now = Number(local.time.slice(0, 2));
  return row.evening && row.last_evening !== local.date && now >= row.evening_hour && now < row.evening_hour + 2;
}
export const readEveningHour = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 17 && (v as number) <= 23 ? (v as number) : null);
