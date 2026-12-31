/**
 * WHAT THE ASSISTANT'S SCREENS SHOW, in one shape, and what it says about it.
 *
 * app/api/assistant/state/route.ts fills it from the account's own rows. A
 * part whose table is not there, or that could not be read, is null and its
 * card is not drawn: the screen never shows a number nobody counted.
 *
 * Pure: scripts/tests/assistant-day.test.mjs runs it.
 */
import type { WaitingMail } from "./mail";
import type { AssistantTask } from "./tasks";

export type DayEvent = { title: string; start: string; allDay: boolean; place: string | null; link: string | null };
export type DayMission = { id: string; goal: string; status: string; done: number; total: number; updatedAt: string; team: boolean };
export type DayAgent = { id: string; name: string; status: "working" | "active" | "paused" | "failing"; lastRunAt: string | null; nextRunAt: string | null; lastOutput: string | null };
export type DayLog = { at: string; kind: "agent" | "mission" | "job" | "note"; title: string; ok: boolean | null; href: string | null };
export type AssistantState = {
  plan: string;
  credits: { left: number; total: number } | null;
  projects: { id: string; name: string }[] | null;
  missions: DayMission[] | null;
  agents: DayAgent[] | null;
  log: DayLog[] | null;
  actions: { id: string; what: string; due: string | null; meeting: string }[] | null;
  events: { connected: boolean; list: DayEvent[] } | null;
  /** Letters with no answer yet; null between the slow looks and when Gmail is not connected. */
  mail: { waiting: WaitingMail[] } | null;
  memory: { count: number; latest: { id: string; text: string }[] } | null;
  unread: number | null;
  week: { chats: number; missions: number; meetings: number; runs: number } | null;
};

/** One mission's plan as progress: steps finished, of how many. */
export function missionProgress(plan: unknown): { done: number; total: number; team: boolean } {
  const p = plan && typeof plan === "object" ? (plan as { steps?: unknown; team?: unknown }) : {};
  const steps = Array.isArray(p.steps) ? (p.steps as { status?: unknown }[]) : [];
  return { done: steps.filter((s) => s?.status === "completed").length, total: steps.length, team: p.team === true };
}

/** Google's "start → end" and "at: place", read back into an event (lib/integrations/read.ts writes them). */
export function readEvent(item: { title?: unknown; date?: unknown; snippet?: unknown; link?: unknown }): DayEvent | null {
  const start = typeof item.date === "string" ? item.date.split("→")[0].trim() : "";
  if (typeof item.title !== "string" || !Number.isFinite(Date.parse(start))) return null;
  const place = typeof item.snippet === "string" ? item.snippet.replace(/^at:\s*/, "").trim() : "";
  return { title: item.title, start, allDay: !start.includes("T"), place: place || null, link: typeof item.link === "string" ? item.link : null };
}

export type NextThing = { at: string; title: string; kind: "event" | "task" | "action" | "agent"; allDay: boolean; href: string | null };

/** What is ahead, soonest first: calendar, timed tasks, meeting actions with a day, the next agent runs. */
export function nextThings(state: AssistantState | null, tasks: readonly AssistantTask[], now: Date, limit: number): NextThing[] {
  const from = now.getTime();
  const all: NextThing[] = [
    ...(state?.events?.list ?? []).map((e) => ({ at: e.start, title: e.title, kind: "event" as const, allDay: e.allDay, href: e.link })),
    ...tasks.filter((t) => !t.done && t.dueAt).map((t) => ({ at: t.dueAt as string, title: t.title, kind: "task" as const, allDay: !t.timed, href: null })),
    ...(state?.actions ?? []).filter((a) => a.due).map((a) => ({ at: `${a.due}T23:59:00`, title: a.what, kind: "action" as const, allDay: true, href: "/dashboard/meetings" })),
    ...(state?.agents ?? []).filter((a) => a.nextRunAt && a.status !== "paused").map((a) => ({ at: a.nextRunAt as string, title: a.name, kind: "agent" as const, allDay: false, href: "/dashboard/agents" })),
  ];
  const ends = (x: NextThing) => Date.parse(x.at) + (x.allDay ? 86_400_000 : 0);
  return all.filter((x) => Number.isFinite(Date.parse(x.at)) && ends(x) >= from).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(0, limit);
}

/** Two things at the same hour: the pairs that start within `minutes` of each other. */
export function conflicts(things: readonly NextThing[], minutes = 30): [NextThing, NextThing][] {
  const timed = things.filter((x) => !x.allDay && x.kind !== "agent");
  return timed.slice(1).flatMap((b, i) => (Date.parse(b.at) - Date.parse(timed[i].at) < minutes * 60_000 ? [[timed[i], b] as [NextThing, NextThing]] : []));
}

/** Morning, afternoon, evening, night: which greeting fits the hour. */
export function partOfDay(now: Date): "morning" | "afternoon" | "evening" {
  const h = now.getHours();
  return h >= 5 && h < 12 ? "morning" : h >= 12 && h < 18 ? "afternoon" : "evening";
}
