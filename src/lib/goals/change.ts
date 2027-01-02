import "server-only";
import { runCompletion } from "@/lib/ai/providers/complete";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { StepOutcome } from "@/lib/billing/charged-step";
import { CHANGE_TOOL, readChanges, type Change } from "@/lib/goals/dates";
import type { MissionPlan } from "@/types/mission";

export const GOAL_MODEL = "claude-sonnet-4-6";
export const GOAL_MAX_TOKENS = 1_800;

/** One sentence and one plan, one forced call: the changes it asks for, or «unusable» when it asks for none that can be made. Nothing is written. */
export async function changesFrom(o: { system: string; plan: MissionPlan; listed: string; words: string; today: string; userId: string; signal: AbortSignal; costs: CostAccumulator }): Promise<StepOutcome<Change[]>> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: GOAL_MODEL,
      maxTokens: GOAL_MAX_TOKENS,
      system: [{ type: "text", text: o.system }],
      messages: [{ role: "user", content: `${o.listed}\n\nTHE SENTENCE:\n${o.words}` }],
      tools: [CHANGE_TOOL],
      toolChoice: { type: "tool", name: CHANGE_TOOL.name },
      requires: ["tool_calling"],
    },
    { userId: o.userId, signal: o.signal },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  o.costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const said = outcome.toolCalls.find((c) => c.name === CHANGE_TOOL.name)?.input as { changes?: unknown } | undefined, changes = readChanges(said?.changes, o.plan, o.today, 1);
  return changes.length ? { ok: true, value: changes } : { ok: false, kind: "unusable", detail: "no change of this plan in it" };
}
