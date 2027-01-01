import "server-only";
import { CLASSIFIER_MODEL } from "@/lib/ai-models";
import { runCompletion } from "@/lib/ai/providers/complete";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { StepOutcome } from "@/lib/billing/charged-step";
import type { Profile } from "@/lib/business/profile";
import { modelTextFrom } from "@/lib/verification/truncation";
import { readAnswer, type Said } from "@/lib/business/desk";

/** One short answer from a page of facts: the smallest model does it, and a visitor does not wait. */
export const DESK_MODEL = CLASSIFIER_MODEL;
export const DESK_MAX_TOKENS = 400;
const WAIT_MS = 20_000;

/** One question of a customer, answered from what the business wrote (lib/business/desk.ts). `null`: it is not written there. */
export async function answerFrom(o: { system: string; question: string; before: readonly Said[]; profile: Profile; userId: string; costs: CostAccumulator }): Promise<StepOutcome<string | null>> {
  const outcome = await runCompletion(
    {
      purpose: "chat",
      model: DESK_MODEL,
      maxTokens: DESK_MAX_TOKENS,
      system: [{ type: "text", text: o.system }],
      messages: [...o.before.flatMap((b) => [{ role: "user" as const, content: b.q }, { role: "assistant" as const, content: b.a }]), { role: "user", content: `<question>\n${o.question}\n</question>` }],
    },
    { userId: o.userId, signal: AbortSignal.timeout(WAIT_MS) },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  o.costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const answer = modelTextFrom(outcome);
  return { ok: true, value: readAnswer(answer.text, o.profile, answer.truncated) };
}
