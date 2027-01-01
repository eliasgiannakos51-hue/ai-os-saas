import "server-only";
import { runCompletion } from "@/lib/ai/providers/complete";
import type { AiContentBlock } from "@/lib/ai/providers/types";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { StepOutcome } from "@/lib/billing/charged-step";
import { RECEIPT_TOOL, readReceipt, type Receipt } from "@/lib/finance/receipt";

export const RECEIPT_MODEL = "claude-sonnet-4-6";
export const RECEIPT_MAX_TOKENS = 500;
type Image = Extract<AiContentBlock, { type: "image" }>["source"];

/** One photograph, one forced call. What could not be read is left out, and a photograph of something else is «unusable». */
export async function lookAtReceipt(o: { system: string; image: Pick<Image, "media_type" | "data">; today: string; userId: string; signal: AbortSignal; costs: CostAccumulator }): Promise<StepOutcome<Receipt>> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: RECEIPT_MODEL,
      maxTokens: RECEIPT_MAX_TOKENS,
      system: [{ type: "text", text: o.system }],
      messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: o.image.media_type, data: o.image.data } }] }],
      tools: [RECEIPT_TOOL],
      toolChoice: { type: "tool", name: RECEIPT_TOOL.name },
      requires: ["tool_calling", "vision"],
    },
    { userId: o.userId, signal: o.signal },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  o.costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const receipt = readReceipt(outcome.toolCalls.find((c) => c.name === RECEIPT_TOOL.name)?.input, o.today);
  return receipt ? { ok: true, value: receipt } : { ok: false, kind: "unusable", detail: "no receipt in it" };
}
