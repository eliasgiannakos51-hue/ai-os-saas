/**
 * WHAT IT BRINGS UP BY ITSELF (the owner, 2026-12-31: «να σου προτείνει
 * πράγματα από μόνος του»). Each one is read off something the account
 * already holds — a task that is late, two things at one hour, an agent that
 * keeps failing, a letter with no answer — so none is a guess, no model is
 * asked and nothing is spent. What it says is a sentence and one thing it can
 * do about it, and that thing happens only when the person says yes.
 *
 * IT IS NOT A NAG. One at a time, never over somebody, not more often than
 * every EVERY_MS, each of them once a day, and one that was put away stays
 * away for the day.
 *
 * Pure: scripts/tests/assistant-nudges.test.mjs runs it.
 */
import { conflicts, nextThings, type AssistantState } from "./day";
import type { AssistantTask } from "./tasks";

export type NudgeDo =
  | { kind: "open"; href: string }
  | { kind: "view"; view: "day" | "agents" }
  /** Get the person ready for their next appointment. Chat reads the calendar
   *  itself, inside its own fence: an invitation's title is written by whoever
   *  sent it, and is never put into the person's own sentence. */
  | { kind: "prepare" };

export type Nudge = {
  /** The same matter on the same day has the same key. */
  key: string;
  kind: "soon" | "clash" | "late" | "mail" | "failing" | "action" | "stuck" | "credits";
  title: string;
  other?: string;
  count?: number;
  minutes?: number;
  act: NudgeDo;
};

export const EVERY_MS = 15 * 60_000;
const SOON_MIN = 5, SOON_MAX = 45;
const STUCK_AFTER_MS = 3 * 86_400_000, STUCK_UNTIL_MS = 30 * 86_400_000;
const LOW_CREDITS = 0.1;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** Everything worth saying now, the most pressing first. */
export function nudges(state: AssistantState | null, tasks: readonly AssistantTask[], now: Date): Nudge[] {
  const today = dayKey(now), at = now.getTime();
  const out: Nudge[] = [];
  const add = (kind: Nudge["kind"], id: string, n: Omit<Nudge, "key" | "kind">) => out.push({ key: `${today}:${kind}:${id}`, kind, ...n });

  const ahead = nextThings(state, tasks, now, 20).filter((x) => x.kind !== "agent");
  const soon = ahead.find((x) => {
    if (x.allDay || x.kind !== "event") return false;
    const min = (Date.parse(x.at) - at) / 60_000;
    return min >= SOON_MIN && min <= SOON_MAX;
  });
  if (soon) add("soon", `${soon.title}${soon.at}`, { title: soon.title, minutes: Math.round((Date.parse(soon.at) - at) / 60_000), act: { kind: "prepare" } });

  const clash = conflicts(ahead.filter((x) => new Date(x.at).toDateString() === now.toDateString()))[0];
  if (clash) add("clash", `${clash[0].title}${clash[1].title}`, { title: clash[0].title, other: clash[1].title, act: { kind: "view", view: "day" } });

  const late = tasks.filter((t) => !t.done && t.dueAt && Date.parse(t.dueAt) < at).sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
  if (late.length > 0) add("late", String(late.length), { title: late[0].title, count: late.length, act: { kind: "view", view: "day" } });

  const letter = state?.mail?.waiting[0];
  if (letter) add("mail", letter.id, { title: letter.subject, other: letter.from, count: state!.mail!.waiting.length, act: { kind: "open", href: letter.link } });

  const failing = state?.agents?.find((a) => a.status === "failing");
  if (failing) add("failing", failing.id, { title: failing.name, act: { kind: "open", href: "/dashboard/agents" } });

  const due = state?.actions?.filter((a) => a.due && a.due <= isoDay(now)) ?? [];
  if (due.length > 0) add("action", String(due.length), { title: due[0].what, count: due.length, act: { kind: "open", href: "/dashboard/meetings" } });

  const stuck = state?.missions?.find((m) => {
    const age = at - Date.parse(m.updatedAt);
    return !m.team && m.total > 0 && m.done < m.total && !["completed", "failed"].includes(m.status) && age > STUCK_AFTER_MS && age < STUCK_UNTIL_MS;
  });
  if (stuck) add("stuck", stuck.id, { title: stuck.goal, count: stuck.total - stuck.done, act: { kind: "open", href: "/dashboard/mission" } });

  const c = state?.credits;
  if (c && c.total > 0 && c.left / c.total < LOW_CREDITS) add("credits", "low", { title: "", count: Math.max(0, Math.floor(c.left)), act: { kind: "open", href: "/pricing" } });
  return out;
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** What was said or put away, by key, with when. Yesterday's are forgotten. */
export type NudgeLog = { at: number; seen: string[] };
export function readNudgeLog(raw: unknown, now: Date): NudgeLog {
  const r = raw && typeof raw === "object" ? (raw as { at?: unknown; seen?: unknown }) : {};
  const today = `${dayKey(now)}:`;
  return {
    at: typeof r.at === "number" && Number.isFinite(r.at) && r.at <= now.getTime() ? r.at : 0,
    seen: Array.isArray(r.seen) ? r.seen.filter((k): k is string => typeof k === "string" && k.startsWith(today)).slice(-50) : [],
  };
}

/** The one to say aloud now, or null: nothing new, or it spoke up a moment ago. */
export function nextNudge(list: readonly Nudge[], log: NudgeLog, now: Date): Nudge | null {
  if (now.getTime() - log.at < EVERY_MS) return null;
  return list.find((n) => !log.seen.includes(n.key)) ?? null;
}
