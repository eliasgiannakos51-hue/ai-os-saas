import "server-only";
import { runCompletion } from "@/lib/ai/providers/complete";
import type { AiToolSpec } from "@/lib/ai/providers/types";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { StepOutcome } from "@/lib/billing/charged-step";
import { POSTS_MODEL } from "@/lib/posts/prompt";

export const MONTH_MAX_TOKENS = 3_500, VERSIONS_MAX_TOKENS = 1_400;

/** ONE FORCED CALL for the plan of a month (lib/posts/month.ts) or for other versions of a post (lib/posts/versions.ts). `read` says what of the answer is of use; an answer with nothing of use is paid, for it was given. */
export async function askForPosts<T>(o: { system: string; ask: string; tool: AiToolSpec; maxTokens: number; read: (raw: unknown) => T | null; userId: string; signal: AbortSignal; costs: CostAccumulator }): Promise<StepOutcome<T>> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: POSTS_MODEL,
      maxTokens: o.maxTokens,
      system: [{ type: "text", text: o.system }],
      messages: [{ role: "user", content: o.ask }],
      tools: [o.tool],
      toolChoice: { type: "tool", name: o.tool.name },
      requires: ["tool_calling"],
    },
    { userId: o.userId, signal: o.signal },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  o.costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const value = o.read(outcome.toolCalls.find((c) => c.name === o.tool.name)?.input);
  return value === null ? { ok: false, kind: "unusable", detail: `nothing of use from ${o.tool.name}` } : { ok: true, value };
}
