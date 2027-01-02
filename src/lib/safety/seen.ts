import "server-only";
import type { User } from "@supabase/supabase-js";
import { CLASSIFIER_MODEL } from "@/lib/ai-models";
import { runCompletion } from "@/lib/ai/providers/complete";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { settleReservation } from "@/lib/billing/reservations";
import { isFeatureOn } from "@/lib/flags/flags";
import type { ImageOutcome } from "@/lib/images/image-answer";
import { makePicture } from "@/lib/images/make-picture";
import { forModel } from "@/lib/images/picture-pixels";
import { logApiError } from "@/lib/log-error";
import { SEEN_TOOL, readSeen, seenSystem, type MadeIn } from "@/lib/safety/rules";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * LOOKED AT BEFORE IT IS SHOWN (docs/QUEUE.md CM43.2; the switch "made-check"). The words may have been fine (content-check.ts)
 * and the picture not: a model puts in what nobody asked for. What is wrong is not kept, not shown and not charged; the others of
 * the same four are.
 *
 * IT SAYS NOTHING OF THE PERSON. They did not ask for it, so it is not on the list of refusals that the owner reads
 * (content_refusals): the cost log has what was seen, and for which tool.
 *
 * WHEN IT CANNOT BE LOOKED AT IT IS SHOWN, and the log has it, for the reason that content-check.ts gives.
 */
const WAIT_MS = 10_000;
const LOOK_SIDE = 768;
export const SEEN_MAX_TOKENS = 120;
/** Ours to pay, as the question before the picture is: what the look cost, and what a picture that nobody gets had cost. */
const SEEN_FEATURE = "content_check";

/** What came back from a model, or that it was refused: as the provider's own refusals are, so that every caller already knows what to do with it. `spent` is what the picture had cost, which is not the person's when they do not get it. */
export async function seen<T extends { ok: true; data: Buffer }>(who: User | string, where: MadeIn, made: T | Extract<ImageOutcome, { ok: false }>, spent?: CostAccumulator): Promise<T | Extract<ImageOutcome, { ok: false }>> {
  if (!made.ok) return made;
  const userId = typeof who === "string" ? who : who.id;
  try {
    const user = typeof who === "string" ? (await createAdminClient().auth.admin.getUserById(who)).data.user : who;
    if (!user || !(await isFeatureOn("made-check", user))) return made;
    const small = await forModel(made.data, LOOK_SIDE);
    const outcome = await runCompletion(
      {
        purpose: "classification",
        model: CLASSIFIER_MODEL,
        maxTokens: SEEN_MAX_TOKENS,
        system: [{ type: "text", text: seenSystem() }],
        messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: small.mime as "image/jpeg", data: small.data.toString("base64") } }] }],
        tools: [SEEN_TOOL],
        toolChoice: { type: "tool", name: SEEN_TOOL.name },
        requires: ["tool_calling", "vision"],
      },
      { userId, signal: AbortSignal.timeout(WAIT_MS) },
    );
    if (!outcome.ok) {
      logApiError("safety:seen", new Error(`not looked at: ${outcome.kind}`), { userId, where });
      return made;
    }
    const wrong = readSeen(outcome.toolCalls.find((c) => c.name === SEEN_TOOL.name)?.input);
    const costs = new CostAccumulator();
    costs.record("classification", outcome.usage, outcome.reportedModel || outcome.model);
    if (wrong && spent) for (const e of spent.snapshot()) costs.addBreakdown(e.stage, e.model, e.usage);
    // A cost that could not be written down is no reason to show what was held back.
    await settleReservation({ userId, reservationId: "", feature: SEEN_FEATURE, costs, plan: null, bypassCharge: true, metadata: { where, seen: true, ...(wrong ? { wrong } : {}) } }).catch((err) => logApiError("safety:seen", err, { userId, stage: "cost" }));
    return wrong ? { ok: false, kind: "refused", detail: `seen: ${wrong}` } : made;
  } catch (err) {
    logApiError("safety:seen", err, { userId, where });
    return made;
  }
}

/** A picture made, and looked at before anybody has it. What it cost goes on the person's side only when they get it. */
export async function madeAndSeen(user: User, where: MadeIn, steps: Parameters<typeof makePicture>[0], ask: Parameters<typeof makePicture>[1], costs: CostAccumulator): ReturnType<typeof makePicture> {
  const spent = new CostAccumulator();
  const out = await seen(user, where, await makePicture(steps, ask, spent), spent);
  if (out.ok) for (const e of spent.snapshot()) costs.addBreakdown(e.stage, e.model, e.usage);
  return out;
}
