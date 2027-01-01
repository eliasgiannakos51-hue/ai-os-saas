/**
 * WHAT THE APP DOES, FUNCTION BY FUNCTION, AND WHEN EACH IS MADE
 * (docs/design/approved/07-Rebuild.png), behind the switch "rebuild-stage".
 *
 * What was ticked is made in two phases: the first is an app that works, the second adds
 * to it. What was not ticked is not lost: it stands as «later», one press away. They are
 * kept inside the plan itself (rebuild_projects.plan), so nothing new is stored anywhere.
 *
 * Pure and safe in a browser: scripts/tests/rebuild-stage.test.mjs runs it.
 */
export type RebuildFunction = { label: string; note: string; /** 1, 2, or 0 for «later». */ phase: 0 | 1 | 2; done: boolean };
export const MAX_FUNCTIONS = 14;
export const MAX_NOTE_CHARS = 90;
/** As many as make an app that already does something on its own. */
export const IN_PHASE_ONE = 4;
const oneLine = (v: unknown, most: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, most) : "");

export function readFunctions(raw: unknown, labelChars = 80): RebuildFunction[] {
  const out: RebuildFunction[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const f = (item ?? {}) as Record<string, unknown>, label = oneLine(f.label, labelChars);
    if (!label || out.some((o) => o.label.toLowerCase() === label.toLowerCase())) continue;
    out.push({ label, note: oneLine(f.note, MAX_NOTE_CHARS), phase: f.phase === 1 || f.phase === 2 ? f.phase : 0, done: f.done === true });
    if (out.length >= MAX_FUNCTIONS) break;
  }
  return out;
}

/** The ticked ones in their order: the first few now, the others next, and what was not ticked later. */
export function inPhases(list: readonly { label: string; note: string; on: boolean }[]): RebuildFunction[] {
  let ticked = 0;
  return list.map((f) => ({ label: f.label, note: f.note, phase: !f.on ? 0 : ++ticked <= IN_PHASE_ONE ? 1 : 2, done: false }));
}
/** Which of them a press makes: those of a phase that are not made yet, or one of «later» by its place. */
export const pending = (fns: readonly RebuildFunction[], phase: 1 | 2): number[] => fns.flatMap((f, i) => (f.phase === phase && !f.done ? [i] : []));
export const madeNow = (fns: readonly RebuildFunction[], which: readonly number[]): RebuildFunction[] => fns.map((f, i) => (which.includes(i) ? { ...f, phase: f.phase === 0 ? 2 : f.phase, done: true } : f));

/** What is asked of the app that is there, so that the new functions join it and the old ones stay. */
export function addWords(fns: readonly RebuildFunction[], which: readonly number[]): string {
  const lines = which.map((i) => fns[i]).filter(Boolean).map((f) => `- ${f.label}${f.note ? `: ${f.note}` : ""}`);
  return `Add these functions to the app, each one complete and working, reached from the screens that are there and keeping to their look. Everything the app does now stays:\n${lines.join("\n")}`;
}

/**
 * Going back to an earlier version takes with it what was added after it, and going forward
 * again brings it back: each version says in its note what it added. `notes` are newest first.
 */
export function afterRestore(fns: readonly RebuildFunction[], notes: readonly string[], chosen: number): RebuildFunction[] {
  const added = (note: string, label: string) => note.split(", ").includes(label);
  return fns.map((f) => (f.phase === 1 ? f : notes.slice(chosen).some((n) => added(n, f.label)) ? { ...f, done: true } : notes.slice(0, chosen).some((n) => added(n, f.label)) ? { ...f, done: false } : f));
}
