/**
 * YOUR WEEK (docs/BUILD-SPECS.md 3Γ Εβδομάδα, scenarios 1 to 4), behind the switch "week-note": what these seven days had, from
 * the account's own rows, and three things for the next ones, the goals' first. By rule: no model, no charge, and nothing said
 * that is not in a row.
 *
 * A WEEK WITH NOTHING IN IT IS ONE LINE, and one thing to begin from. Never a reproach.
 *
 * Pure: scripts/tests/week-note.test.mjs runs it.
 */
import type { Say } from "@/lib/morning/note";

export type GoalWeek = {
  id: string; goal: string; done: number; steps: number; next: string | null; /** Steps whose day has gone. */ late: number;
  measure: { name: string; percent: number; behind: boolean; over: boolean; done: boolean; look: boolean; aWeek: number | null; by: string | null } | null;
};
export type Week = {
  made: { documents: number; slides: number; images: number; posts: number; sites: number };
  money: { income: number; expense: number; /** What came in the seven days before. */ before: number } | null;
  contacts: { added: number; won: number; quiet: number };
  meetings: { count: number; /** The first thing that one of them left open, and which one. */ open: { what: string; id: string } | null };
  goals: GoalWeek[];
  /** They write posts, and have none for the next seven days. */ noPosts: boolean;
};
export const NO_WEEK: Week = { made: { documents: 0, slides: 0, images: 0, posts: 0, sites: 0 }, money: null, contacts: { added: 0, won: 0, quiet: 0 }, meetings: { count: 0, open: null }, goals: [], noPosts: false };
export type Said = { text: string; href: string | null };
/** And where something waits, so many of them are of the goals. */
const OF_GOALS = 2;
export const MOST_NEXT = 3, MOST_GOALS = 4;

/** What the week had. Goals are said only when there is a number or a step done to say. */
export function weekLines(w: Week, say: Say, made: Say, money: (n: number) => string, number: (n: number) => string): Said[] {
  const out: Said[] = [], put = (text: string, href: string | null) => void out.push({ text, href });
  const parts = (["documents", "slides", "images", "posts", "sites"] as const).filter((k) => w.made[k] > 0).map((k) => made(`made.${k}`, { count: w.made[k] }));
  if (parts.length) put(say("made", { what: parts.join(", ") }), "/dashboard/my-stuff");
  if (w.money) {
    const { income, expense, before } = w.money, change = before > 0 && income > 0 ? Math.round(((income - before) / before) * 100) : null;
    put(`${say("money", { income: money(income), expense: money(expense) })}${change ? ` ${say(change > 0 ? "moneyUp" : "moneyDown", { percent: number(Math.abs(change)) })}` : ""}`, "/dashboard/finance");
  }
  if (w.contacts.won) put(say("won", { count: w.contacts.won }), "/dashboard/sales");
  if (w.contacts.added) put(say("added", { count: w.contacts.added }), "/dashboard/sales");
  if (w.meetings.count) put(say("meetings", { count: w.meetings.count }), "/dashboard/meetings");
  return out;
}
export function goalLines(w: Week, say: Say, number: (n: number) => string): Said[] {
  return w.goals.filter((g) => g.measure || g.done > 0).slice(0, MOST_GOALS).map((g) => ({ text: g.measure ? (g.measure.done ? say("goalDone", { goal: g.goal, name: g.measure.name }) : say("goalAt", { goal: g.goal, name: g.measure.name, percent: number(g.measure.percent) })) : say("goalSteps", { goal: g.goal, done: number(g.done), steps: number(g.steps) }), href: `/dashboard/mission?mission=${g.id}` }));
}
/**
 * Three for the next week. What holds a goal back comes first, then what somebody waits for, then the next step of the goals that
 * are well; and never two for one goal before every other has had its own.
 */
export function nextOf(w: Week, say: Say, number: (n: number) => string, day: (d: string) => string): Said[] {
  const href = (g: GoalWeek) => `/dashboard/mission?mission=${g.id}`, going = w.goals.filter((g) => !g.measure?.done), held: Said[] = [], waits: Said[] = [], steps: Said[] = [], more: Said[] = [];
  for (const g of going) {
    const m = g.measure;
    const first = m && (m.behind || m.over) ? { text: m.over || m.aWeek === null || !m.by ? say("next.over", { goal: g.goal, name: m.name }) : say("next.behind", { goal: g.goal, name: m.name, amount: number(m.aWeek), day: day(m.by) }), href: href(g) } : g.late > 0 ? { text: say("next.late", { goal: g.goal, count: g.late }), href: href(g) } : m?.look ? { text: say("next.look", { goal: g.goal, name: m.name }), href: href(g) } : null;
    const step = g.next ? { text: say("next.step", { goal: g.goal, step: g.next }), href: href(g) } : null;
    if (first) { held.push(first); if (step) more.push(step); } else if (step) steps.push(step);
  }
  if (w.contacts.quiet) waits.push({ text: say("next.quiet", { count: w.contacts.quiet }), href: "/dashboard/sales" });
  if (w.meetings.open) waits.push({ text: say("next.open", { what: w.meetings.open.what }), href: `/dashboard/meetings?record=${w.meetings.open.id}` });
  if (w.noPosts) waits.push({ text: say("next.posts"), href: "/dashboard/posts" });
  // Two places are the goals' when there are so many, and the third is for what waits.
  const goals = [...held, ...steps], lead = waits.length > 0 ? goals.slice(0, OF_GOALS) : goals;
  return [...lead, ...waits, ...goals.slice(lead.length), ...more].slice(0, MOST_NEXT);
}
export const isQuiet = (w: Week): boolean => Object.values(w.made).every((n) => n === 0) && !w.money && !w.contacts.added && !w.contacts.won && !w.meetings.count;

const safe = (s: string) => s.replace(/[\r\n]+/g, " ").replace(/([\\[\]*_`<>])/g, "\\$1");
/** As a message of Chat: its words are the person's own rows, so nothing in them is a mark or a link of its own. `site` is left out: Chat opens its own addresses. */
export function weekMessage(w: Week, o: { say: Say; made: Say; money: (n: number) => string; number: (n: number) => string; day: (d: string) => string }): string {
  const { say } = o, line = (s: Said) => `- ${s.href ? `[${safe(s.text)}](${s.href})` : safe(s.text)}`, next = nextOf(w, say, o.number, o.day), goals = goalLines(w, say, o.number);
  if (isQuiet(w)) return [say("quiet"), ...(next.length ? [`**${say("begin")}**\n\n${line(next[0]!)}`] : [])].join("\n\n");
  return [`**${say("had")}**\n\n${weekLines(w, say, o.made, o.money, o.number).map(line).join("\n")}`, ...(goals.length ? [`**${say("goals")}**\n\n${goals.map(line).join("\n")}`] : []), ...(next.length ? [`**${say("ahead")}**\n\n${next.map(line).join("\n")}`] : [])].join("\n\n");
}

export type WeekRow = { user_id: string; weekly: boolean; weekly_day: number; weekly_hour: number; timezone: string; telegram: boolean; last_week: string | null; week_talk: string | null };
/** Their day and their hour, and this week's has not gone; up to two hours late, and then not at all. */
export function isWeek(row: Pick<WeekRow, "weekly" | "weekly_day" | "weekly_hour" | "last_week">, local: { date: string; time: string }): boolean {
  const now = Number(local.time.slice(0, 2)), weekday = new Date(`${local.date}T12:00:00Z`).getUTCDay();
  return row.weekly && weekday === row.weekly_day && row.last_week !== local.date && now >= row.weekly_hour && now < row.weekly_hour + 2;
}
export const readWeekday = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 6 ? (v as number) : null);
export const readWeekHour = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 5 && (v as number) <= 22 ? (v as number) : null);
