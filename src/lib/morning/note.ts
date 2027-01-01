/**
 * THE MORNING NOTE (docs/MASTER.md, Part 18 §5.11: «Κάθε πρωί: τι έχει σήμερα, τι περιμένει απάντηση, τι
 * άλλαξε στα νούμερα, και μία πρόταση»; and §5.12, what was made, on the first of a month). Written by
 * code from the account's own rows: no model, no charge, and nothing in it that is not in them.
 *
 * A MORNING WITH NOTHING IN IT SENDS NOTHING. A note that says «nothing today» every day is a note
 * nobody opens on the day that it matters.
 *
 * Pure: scripts/tests/morning.test.mjs runs it.
 */
import { localNow } from "@/lib/business/profile";

export type Facts = {
  /** What is due today: a task or a promise of a meeting with its hour when it has one (HH:MM), somebody to call, a post that goes out, somebody who comes. */
  today: { kind: "task" | "meeting" | "lead" | "post" | "booking"; what: string; at: string | null }[];
  /** What waits for an answer. */
  waiting: { comments: number; /** The newest of them, where it is answered. */ commentsAt: string | null; posts: number; forms: number; /** People who asked to come. */ bookings: number };
  /** Yesterday's money, as it was written down; null when nothing was. */
  money: { income: number; expense: number } | null;
  /** On Mondays: the week that ended and the one before it. */
  week: { income: number; before: number } | null;
  /** On the first of a month: what was made in the one that ended. */
  made: { month: string; documents: number; images: number; posts: number; slides: number; sites: number } | null;
  /** A day of the calendar that is coming, already in words. */
  idea: { says: string; href: string } | null;
};
export const NOTHING: Facts = { today: [], waiting: { comments: 0, commentsAt: null, posts: 0, forms: 0, bookings: 0 }, money: null, week: null, made: null, idea: null };
export type Line = { text: string; href: string | null };
/** A key of `morning.note` in the messages, said in the person's language. */
export type Say = (key: string, values?: Record<string, string | number>) => string;

const HREF = { task: "/dashboard/assistant", meeting: "/dashboard/meetings", lead: "/dashboard/sales", post: "/dashboard/posts", booking: "/dashboard/my-business#desk" } as const;
/** The mornings on which a day that is coming is worth a word. Every one of eight would be a nag. */
export const IDEA_DAYS: readonly number[] = [7, 3, 1];
/** More than this is a list, and the page it opens has all of it. */
export const MOST_TODAY = 6;

export function noteLines(f: Facts, say: Say, money: (n: number) => string): Line[] {
  const out: Line[] = [], put = (text: string, href: string | null) => void out.push({ text, href });
  const today = [...f.today].sort((a, b) => (a.at ?? "99").localeCompare(b.at ?? "99") || a.what.localeCompare(b.what));
  for (const t of today.slice(0, MOST_TODAY)) put(t.at ? say("at", { time: t.at, what: t.what }) : say(t.kind === "lead" ? "call" : "due", { what: t.what }), HREF[t.kind]);
  if (today.length > MOST_TODAY) put(say("more", { count: today.length - MOST_TODAY }), HREF.task);
  if (f.waiting.bookings) put(say("bookings", { count: f.waiting.bookings }), HREF.booking);
  if (f.waiting.comments) put(say("comments", { count: f.waiting.comments }), f.waiting.commentsAt);
  if (f.waiting.posts) put(say("posts", { count: f.waiting.posts }), HREF.post);
  if (f.waiting.forms) put(say("forms", { count: f.waiting.forms }), "/dashboard/form-submissions");
  if (f.money) put(f.money.income && f.money.expense ? say("moneyBoth", { income: money(f.money.income), expense: money(f.money.expense) }) : f.money.income ? say("moneyIn", { income: money(f.money.income) }) : say("moneyOut", { expense: money(f.money.expense) }), "/dashboard/finance");
  if (f.week && f.week.income && f.week.before) {
    const change = Math.round(((f.week.income - f.week.before) / f.week.before) * 100);
    put(change === 0 ? say("weekSame", { income: money(f.week.income) }) : say(change > 0 ? "weekUp" : "weekDown", { income: money(f.week.income), percent: Math.abs(change) }), "/dashboard/finance");
  }
  if (f.made) {
    const parts = (["documents", "slides", "images", "posts", "sites"] as const).filter((k) => f.made![k] > 0).map((k) => say(`made.${k}`, { count: f.made![k] }));
    if (parts.length) put(say("made.said", { month: f.made.month, what: parts.join(", ") }), "/dashboard/my-stuff");
  }
  // One idea, and only beside something else or by itself when it is a real day that is coming.
  if (f.idea) put(f.idea.says, f.idea.href);
  return out;
}

/** Whether it is their hour and today's has not gone. Two hours late is late: after an outage nobody wants the morning at noon. */
export function isDue(row: { wanted: boolean; hour: number; last_day: string | null }, local: { date: string; time: string }): boolean {
  const now = Number(local.time.slice(0, 2));
  return row.wanted && row.last_day !== local.date && now >= row.hour && now < row.hour + 2;
}
export const readHour = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 5 && (v as number) <= 11 ? (v as number) : null);
export const daysBack = (date: string, days = 1): string => new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** A clock that exists, or Greece's. */
export function readZone(v: unknown): string {
  try { return typeof v === "string" && v.length <= 60 ? new Intl.DateTimeFormat("en", { timeZone: v }).resolvedOptions().timeZone : "Europe/Athens"; } catch { return "Europe/Athens"; }
}

/** Midnight of a day where the person is, in the clock of the database. */
export function startOf(date: string, timezone: string): string {
  const guess = Date.parse(`${date}T00:00:00Z`), there = localNow(new Date(guess), timezone);
  const off = Date.parse(`${there.date}T${there.time}:00Z`) - guess, at = guess - off, again = localNow(new Date(at), timezone);
  // A day on which the clock changes: what is off by the hour is put right once.
  return new Date(at - (Date.parse(`${again.date}T${again.time}:00Z`) - guess)).toISOString();
}
