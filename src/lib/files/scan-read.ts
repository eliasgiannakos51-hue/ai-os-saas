import "server-only";
import { runCompletion } from "@/lib/ai/providers/complete";
import type { AiContentBlock } from "@/lib/ai/providers/types";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { StepOutcome } from "@/lib/billing/charged-step";
import { SCAN_SYSTEM, SCAN_TOOL, readWritten, type Read } from "@/lib/files/scan";

export const SCAN_MODEL = "claude-sonnet-4-6";
export const SCAN_MAX_TOKENS = 7_500;

/** Up to three pages of a scan, one forced call. A page that the model left out comes back empty, and is said to be. */
export async function readScan(o: { pages: readonly { page: number; data: string }[]; userId: string; signal: AbortSignal; costs: CostAccumulator }): Promise<StepOutcome<Read[]>> {
  const content = o.pages.flatMap((p): AiContentBlock[] => [{ type: "text", text: `Page ${p.page}:` }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.data } }]);
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: SCAN_MODEL,
      maxTokens: SCAN_MAX_TOKENS,
      system: [{ type: "text", text: SCAN_SYSTEM }],
      messages: [{ role: "user", content }],
      tools: [SCAN_TOOL],
      toolChoice: { type: "tool", name: SCAN_TOOL.name },
      requires: ["tool_calling", "vision"],
    },
    { userId: o.userId, signal: o.signal },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  o.costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const read = readWritten(outcome.toolCalls.find((c) => c.name === SCAN_TOOL.name)?.input, o.pages.map((p) => p.page));
  return read ? { ok: true, value: read } : { ok: false, kind: "unusable", detail: "no page in it" };
}
