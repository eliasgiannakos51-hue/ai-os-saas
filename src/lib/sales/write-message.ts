import "server-only";
import { runCompletion } from "@/lib/ai/providers/complete";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { StepOutcome } from "@/lib/billing/charged-step";
import { MESSAGE_TOOL, readDraft, type Draft, type Shape } from "@/lib/sales/message";

export const MESSAGE_MODEL = "claude-sonnet-4-6";
export const MESSAGE_MAX_TOKENS = 900;

/** One contact, one forced call, one draft. Nothing is kept and nothing is sent. */
export async function writeMessage(o: { system: string; ask: string; shape: Shape; userId: string; signal: AbortSignal; costs: CostAccumulator }): Promise<StepOutcome<Draft>> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: MESSAGE_MODEL,
      maxTokens: MESSAGE_MAX_TOKENS,
      system: [{ type: "text", text: o.system }],
      messages: [{ role: "user", content: o.ask }],
      tools: [MESSAGE_TOOL],
      toolChoice: { type: "tool", name: MESSAGE_TOOL.name },
      requires: ["tool_calling"],
    },
    { userId: o.userId, signal: o.signal },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  o.costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const draft = readDraft(outcome.toolCalls.find((c) => c.name === MESSAGE_TOOL.name)?.input, o.shape);
  return draft ? { ok: true, value: draft } : { ok: false, kind: "unusable", detail: "no message in it" };
}
