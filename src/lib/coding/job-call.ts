import "server-only";
import { runCompletion } from "@/lib/ai/providers/complete";
import { AI_TRUNCATED_STOP_REASON, type AiToolSpec } from "@/lib/ai/providers/types";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { StepOutcome } from "@/lib/billing/charged-step";
import { PLAN_JOB_TOOL, REVIEW_TOOL, readFindings, readJobPlan, type Finding, type Piece } from "@/lib/coding/job";
import type { SourceFile } from "@/lib/coding/project";

/** THE TWO CALLS ROUND THE HELPERS (lib/coding/job.ts): the plan, before anybody starts, and the look of somebody who wrote none of it, after. A helper's own work is lib/coding/change-call.ts, as every change is. Nothing here writes a file. */
export const JOB_MAX_TOKENS = 4_000;
type Call = { model: string; system: string; message: string; costs: CostAccumulator; userId: string; signal?: AbortSignal };

async function forced<T>(p: Call, tool: AiToolSpec, read: (input: unknown) => T | null): Promise<StepOutcome<T>> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: p.model,
      maxTokens: JOB_MAX_TOKENS,
      system: [{ type: "text", text: p.system }],
      messages: [{ role: "user", content: p.message }],
      tools: [tool],
      toolChoice: { type: "tool", name: tool.name },
      requires: ["tool_calling"],
    },
    { userId: p.userId, signal: p.signal }
  );
  if (!outcome.ok) return outcome.kind === "aborted" ? { ok: false, kind: "aborted", detail: "stopped by the user" } : { ok: false, kind: "provider", detail: outcome.detail };
  p.costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  // Half a plan is a plan with a piece missing, and half a review says that the rest is fine.
  if (outcome.stopReason === AI_TRUNCATED_STOP_REASON) return { ok: false, kind: "unusable", detail: "truncated at the output ceiling" };
  const value = read(outcome.toolCalls.find((c) => c.name === tool.name)?.input);
  return value === null ? { ok: false, kind: "unusable", detail: `nothing to use in ${tool.name}` } : { ok: true, value };
}
export const planJob = (p: Call): Promise<StepOutcome<{ say: string; pieces: Piece[] }>> => forced(p, PLAN_JOB_TOOL, readJobPlan);
export const reviewJob = (p: Call & { files: readonly SourceFile[] }): Promise<StepOutcome<Finding[]>> => forced(p, REVIEW_TOOL, (input) => readFindings(input, p.files));
