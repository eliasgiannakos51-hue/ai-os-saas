import "server-only";
import { runCompletion } from "@/lib/ai/providers/complete";
import { AI_TRUNCATED_STOP_REASON } from "@/lib/ai/providers/types";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { StepOutcome } from "@/lib/billing/charged-step";
import { CHANGE_TOOL, PROJECT_MAX_TOKENS, applyAnswer, type Applied, type SourceFile } from "@/lib/coding/project";

/**
 * THE ONE CALL OF CODING'S NEW SCREEN: the files that were picked and the words,
 * one forced tool, and what it answered done to those files
 * (lib/coding/project.ts). The usage is recorded before the answer is read, so an
 * answer that cannot be used is paid for and settled; a stop or a provider's
 * failure records nothing and the hold goes back.
 */
export async function changeFiles(p: { model: string; system: string[]; message: string; files: readonly SourceFile[]; costs: CostAccumulator; userId: string; signal?: AbortSignal }): Promise<StepOutcome<Applied>> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: p.model,
      maxTokens: PROJECT_MAX_TOKENS,
      system: p.system.map((text) => ({ type: "text" as const, text })),
      messages: [{ role: "user", content: p.message }],
      tools: [CHANGE_TOOL],
      toolChoice: { type: "tool", name: CHANGE_TOOL.name },
      requires: ["tool_calling"],
    },
    { userId: p.userId, signal: p.signal }
  );
  if (!outcome.ok) return outcome.kind === "aborted" ? { ok: false, kind: "aborted", detail: "stopped by the user" } : { ok: false, kind: "provider", detail: outcome.detail };
  p.costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  // Cut at the ceiling, the last piece is half a piece: none of it is written.
  if (outcome.stopReason === AI_TRUNCATED_STOP_REASON) return { ok: false, kind: "unusable", detail: "truncated at the output ceiling" };
  const applied = applyAnswer(outcome.toolCalls.find((c) => c.name === CHANGE_TOOL.name)?.input, p.files);
  return applied ? { ok: true, value: applied } : { ok: false, kind: "unusable", detail: "the model returned neither words nor changes" };
}
