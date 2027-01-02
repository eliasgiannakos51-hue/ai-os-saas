import type { MissionPlan, MissionStatus } from "@/types/mission";

/**
 * «ΤΙ ΝΑ ΚΑΝΩ ΣΗΜΕΡΑ;» (docs/QUEUE.md GO45.1 and GO45.3; the switch "goals-today"): two to four things on top of
 * Goals, from what the account already has: reminders, what was agreed in a meeting, a contact to call,
 * and the next step of each goal. Chosen by rule and by nobody's model: what is late comes first, then
 * what has an hour today, then today, and then one step from each goal, the one that waits longest first.
 *
 * FOUR, AND NOT ALL OF THEM. Everything that waits is a list one page further; a day with fourteen things on
 * top of it is a day with none.
 *
 * Pure: scripts/tests/goals-today.test.mjs runs it.
 */
export const MOST_TODAY = 4;
/** Said by a link on Goals to a goal of the same page (components/goals/today-band.tsx, goal-calendar.tsx): the address is read only when the page opens (components/mission/mission-list.tsx). */
export const OPEN_GOAL = "ionexa:open-goal";
export type TodayKind = "task" | "meeting" | "contact" | "step";
/** `at`: the moment it is for, or null for a goal's step, which has none. `part`: which step of its goal. */
export type TodayItem = { kind: TodayKind; id: string; part: number | null; what: string; about: string; at: string | null; timed: boolean; href: string; /** A step's own day (lib/goals/dates.ts), when it has one. */ due?: string };
export type Goal = { id: string; goal: string; status: MissionStatus; plan_steps: MissionPlan | null; created_at: string };

/** The next step of a goal that is going on: the first that is not done. */
export function nextStep(goal: Goal): TodayItem | null {
  if (goal.status !== "planning" && goal.status !== "in_progress") return null;
  const steps = goal.plan_steps?.steps ?? [], i = steps.findIndex((s) => s.status !== "completed");
  return i < 0 || !steps[i].text?.trim() ? null : { kind: "step", id: goal.id, part: i, what: steps[i].text.trim(), about: goal.goal, at: null, timed: false, href: `/dashboard/mission?mission=${goal.id}`, ...(steps[i].due ? { due: steps[i].due } : {}) };
}

export const isLate = (item: Pick<TodayItem, "at">, from: string): boolean => item.at !== null && item.at < from;

/** What the day is made of. `from` is when the person's own day began. */
export function pickToday(dated: readonly TodayItem[], goals: readonly Goal[], from: string): { items: TodayItem[]; left: number } {
  const rank = (x: TodayItem) => (isLate(x, from) ? 0 : x.timed ? 1 : 2);
  const due = [...dated].sort((a, b) => rank(a) - rank(b) || (a.at ?? "").localeCompare(b.at ?? ""));
  // The step whose day comes first, and then, among those with no day, the one that waits longest.
  const steps = [...goals].sort((a, b) => a.created_at.localeCompare(b.created_at)).flatMap((g) => nextStep(g) ?? []).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  // A goal is never pushed out of the day by reminders: if there is one, one of its steps is there.
  const room = steps.length > 0 ? MOST_TODAY - 1 : MOST_TODAY, first = due.slice(0, room);
  return { items: [...first, ...steps.slice(0, MOST_TODAY - first.length)], left: due.length - first.length };
}

/** A goal's plan with one step done, or not done, and where the goal then stands. Null when there is no such step. */
export function stepDone(plan: MissionPlan, status: MissionStatus, part: number, done: boolean): { planSteps: MissionPlan; status: MissionStatus } | null {
  if (!plan.steps[part]) return null;
  const steps = plan.steps.map((s, i) => (i === part ? { ...s, status: done ? ("completed" as const) : ("pending" as const) } : s));
  return { planSteps: { ...plan, steps }, status: steps.every((s) => s.status === "completed") ? "completed" : status === "failed" ? status : "in_progress" };
}
