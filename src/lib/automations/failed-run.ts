import type { RunStep, StepNote } from "@/lib/automations/run-steps";
import type { StartedBy } from "@/lib/automations/start-run";

/** What stopped a run although there was work to do. «Nothing was found» is not one of them: that is a day with nothing in it. */
const WRONG: readonly StepNote[] = ["not_connected", "no_file", "over_limit", "no_credits", "rate_limited", "provider", "unsafe", "delivery", "failed"];
const last = (steps: readonly Pick<RunStep, "note" | "status">[]) => [...steps].reverse().find((s) => WRONG.includes(s.note));

/** Whether its person has to hear of it: it ran by itself, and it did not do what it was for. Pure: scripts/tests/automations.test.mjs. */
export function worthTelling(startedBy: StartedBy, run: { status: string; steps: readonly Pick<RunStep, "note" | "status">[] }): boolean {
  if (startedBy !== "time" && startedBy !== "event") return false;
  return run.status === "failed" || (run.status === "stopped" && last(run.steps) !== undefined);
}
export const whyItFailed = (steps: readonly Pick<RunStep, "note" | "status">[]): StepNote => last(steps)?.note ?? "failed";
