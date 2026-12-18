/**
 * WHERE A JOB ON THE COMPUTER STANDS, for the IOWork chat
 * (src/components/pilot/pilot-shell.tsx). The owner, 2026-12-12: «να βγάλει
 * τα κυκλάκια με τις δουλειές και από κάτω μια μπάρα … 1%–57%, και να κάνει
 * τσεκ στα κυκλάκια», then a closing message with links to the work.
 *
 * The computer reports after every step of a batch (the desktop app's
 * run_batch → Agent::batch_report "running"), one entry per step in order,
 * and its report budget never cuts that list (agent.rs fit), so entry i is
 * circle i. Run: node scripts/tests/iowork-progress.test.mjs
 */
import type { IoworkCommand } from "@/lib/iowork/commands";

type Result = Record<string, unknown> | null | undefined;
type Step = { kind: string; args: Record<string, unknown> };

function stepsOf(command: IoworkCommand): Step[] {
  const args = command.args as { steps?: unknown };
  return command.kind === "batch" && Array.isArray(args.steps)
    ? (args.steps as Step[])
    : [{ kind: command.kind, args: command.args as Record<string, unknown> }];
}

/** The web pages a command opened, for the closing message's links (https only). */
export function openedPages(command: IoworkCommand): string[] {
  const steps = stepsOf(command);
  const out: string[] = [];
  for (const st of steps) {
    const u = st.kind === "open_url" ? st.args?.url : undefined;
    if (typeof u === "string" && /^https:\/\//.test(u) && !out.includes(u)) out.push(u);
  }
  return out.slice(0, 10);
}

/**
 * WHERE EACH JOB STANDS (the owner, 2026-12-12: «να βγάλει τα κυκλάκια με
 * τις δουλειές και από κάτω μια μπάρα … 1%–57%, και να κάνει τσεκ στα
 * κυκλάκια»). The computer reports after every step of a batch
 * (desktop main.rs run_batch → batch_report "running"), one entry per step
 * in order, so entry i is circle i. A single command has no list: it is
 * done when the command is.
 */
export type StepState = "done" | "missed" | "now" | "waiting";
export function stepStates(status: string, result: Result, count: number): StepState[] {
  const reported = Array.isArray(result?.steps) ? (result!.steps as { status?: unknown }[]) : null;
  return Array.from({ length: count }, (_, i): StepState => {
    if (reported && i < reported.length) return reported[i]?.status === "done" ? "done" : "missed";
    if (!reported && status === "computerDone") return "done";
    if (status === "computerRunning" && i === (reported?.length ?? 0)) return "now";
    return "waiting";
  });
}
/** Jobs finished (done or not) and the share of the whole, 0–100. */
export function progressOf(states: StepState[]): { finished: number; done: number; pct: number } {
  const finished = states.filter((x) => x === "done" || x === "missed").length;
  const done = states.filter((x) => x === "done").length;
  return { finished, done, pct: states.length ? Math.round((100 * finished) / states.length) : 0 };
}
/** A batch that ran to its last step, even if some steps did not happen. */
export function batchFinished(result: Result): boolean {
  return Array.isArray(result?.steps) && typeof result?.of === "number" && (result!.steps as unknown[]).length >= (result!.of as number);
}
/** Steps that really happened (a refused one is not "done"). */
export function stepsDone(result: Result): number {
  return Array.isArray(result?.steps) ? (result!.steps as { status?: unknown }[]).filter((x) => x?.status === "done").length : Number(result?.done ?? 0);
}
/**
 * The steps that did not happen, with the computer's reason. A reason
 * shared by several steps is said ONCE, above them (2026-12-14: one missing
 * Screen Recording switch was printed nine times, each a paragraph long).
 */
export function missedSteps(result: Result): string[] {
  return missedSummary(result).steps;
}
export function missedSummary(result: Result): { steps: string[]; shared: string | null } {
  if (!Array.isArray(result?.steps)) return { steps: [], shared: null };
  const missed = (result!.steps as { summary?: unknown; status?: unknown; say?: unknown }[])
    .filter((x) => x?.status !== "done")
    .map((x) => ({ what: typeof x.summary === "string" ? x.summary : "—", why: typeof x.say === "string" ? x.say : "" }));
  const count = new Map<string, number>();
  for (const m of missed) if (m.why) count.set(m.why, (count.get(m.why) ?? 0) + 1);
  let shared: string | null = null;
  for (const [why, n] of count) if (n >= 2 && (!shared || n > (count.get(shared) ?? 0))) shared = why;
  const steps = missed.map((m) => (m.why && m.why !== shared ? `${m.what} — ${m.why}` : m.what)).slice(0, 50);
  return { steps, shared };
}

/**
 * The files the work made, for the closing message's «Άνοιξε «σύγκριση.txt»»
 * (2026-12-16: «link που το πατάς και σε πάει στον υπολογιστή να δεις τη
 * δουλειά»). A new file or a research answer that was really saved: the
 * name the computer reports it saved under («x (2).txt») when it gives one
 * as a place in the person's words, else the one asked for. Documents only
 * — the computer opens nothing else (core ops is_document).
 */
export function madeFiles(command: IoworkCommand, result: Result): string[] {
  const reported = Array.isArray(result?.steps) ? (result!.steps as { status?: unknown; result?: { saved?: unknown } }[]) : null;
  const out: string[] = [];
  stepsOf(command).forEach((st, i) => {
    if (st.kind !== "write_file" && st.kind !== "research" && st.kind !== "make_file" && st.kind !== "download") return;
    const r = reported ? reported[i] : null;
    if (reported && r?.status !== "done") return;
    const saved = typeof r?.result?.saved === "string" && !r.result.saved.startsWith("/") ? r.result.saved : null;
    const path = saved ?? (typeof st.args?.path === "string" ? st.args.path : null);
    // A download names no path before it runs: only what the computer saved.
    if (path && /\.(txt|md|rtf|csv|json|pdf|png|svg|jpe?g|gif|webp|heic|docx?|xlsx?|pptx?|odt|ods|odp|epub|mp3|m4a|wav|mp4|mov|webm)$/i.test(path) && !out.includes(path)) out.push(path);
  });
  return out.slice(0, 12);
}
