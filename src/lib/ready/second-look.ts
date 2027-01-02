import "server-only";
import { CLASSIFIER_MODEL } from "@/lib/ai-models";
import { runCompletion } from "@/lib/ai/providers/complete";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { settleReservation } from "@/lib/billing/reservations";
import { logApiError } from "@/lib/log-error";
import { SECOND_LOOK_TOOL, readSecondLook, secondLookSystem, type SecondLook } from "@/lib/ready/second-look-words";

/**
 * THE SECOND LAYER (docs/BUILD-SPECS.md 2.14 Β): a small model reads what the rules (lib/ready/personal.ts) let through, for a person or a business that no rule knows.
 * At our cost. Not asked, not answered, not sure: «somebody may be in it». Used where something of one account is about to be seen by others
 * (api/templates/offer); nothing else of anybody's is given to others today.
 */
const WAIT_MS = 12_000;
/** Ours to pay, and on the same line of the cost log as the other questions that nobody is charged for. */
const LOOK_FEATURE = "content_check";
export async function secondLook(userId: string, text: string): Promise<SecondLook> {
  try {
    const outcome = await runCompletion(
      {
        purpose: "classification",
        model: CLASSIFIER_MODEL,
        maxTokens: 200,
        system: [{ type: "text", text: secondLookSystem() }],
        messages: [{ role: "user", content: text.slice(0, 12_000) }],
        tools: [SECOND_LOOK_TOOL],
        toolChoice: { type: "tool", name: SECOND_LOOK_TOOL.name },
        requires: ["tool_calling"],
      },
      { userId, signal: AbortSignal.timeout(WAIT_MS) },
    );
    if (!outcome.ok) { logApiError("ready:second_look", new Error(outcome.kind), { userId }); return { answer: "not_asked", what: [] }; }
    const costs = new CostAccumulator();
    costs.record("classification", outcome.usage, outcome.reportedModel || outcome.model);
    await settleReservation({ userId, reservationId: "", feature: LOOK_FEATURE, costs, plan: null, bypassCharge: true, metadata: { where: "personal" } }).catch((err) => logApiError("ready:second_look", err, { stage: "settle", userId }));
    return readSecondLook(outcome.toolCalls.find((c) => c.name === SECOND_LOOK_TOOL.name)?.input);
  } catch (err) {
    logApiError("ready:second_look", err, { userId });
    return { answer: "not_asked", what: [] };
  }
}
