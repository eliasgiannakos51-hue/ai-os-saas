import "server-only";
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { CLASSIFIER_MODEL } from "@/lib/ai-models";
import { runCompletion } from "@/lib/ai/providers/complete";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { Plan } from "@/lib/billing/plans";
import { settleReservation } from "@/lib/billing/reservations";
import { JUDGE_TOOL, judgeSystem, readJudgement, readable, type MadeIn } from "@/lib/safety/rules";

/**
 * ASKED BEFORE ANYTHING IS MADE (docs/QUEUE.md CM43.1): the words of a picture, a video, a film, a
 * presenter or a recording are read first, and what docs/MASTER.md 9.3 rules out is refused kindly,
 * with its reason and WITHOUT A CHARGE: it stands before the hold, and its own cost is ours.
 *
 * WHEN IT CANNOT BE ASKED THE WORK GOES ON, and the log has it. The providers refuse on their own
 * too, and a check that closed five tools with one provider would be worse than the thing it prevents.
 *
 * WHAT IS KEPT of a refusal is who, where and for what, and not the words (the owner's list,
 * api/admin/reports). Nothing is closed by it: docs/QUEUE.md CM43.5, «ποτέ αυτόματη διαγραφή».
 */
const WAIT_MS = 8_000;
export const CHECK_MAX_TOKENS = 200;
/** What it is filed under in the cost log: ours, with nothing charged beside it. */
const CHECK_FEATURE = "content_check";

export async function notAllowed(user: User, plan: Plan | null, where: MadeIn, text: string, signal?: AbortSignal): Promise<NextResponse | null> {
  if (!text.trim() || !(await isFeatureOn("content-check", user))) return null;
  // Ours to pay, so it has an end of its own: it is asked before the breaker of each door.
  const { allowed } = await checkRateLimit({ scope: "content_check", identifier: user.id, maxAttempts: 300, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const late = AbortSignal.timeout(WAIT_MS);
  const outcome = await runCompletion(
    {
      purpose: "classification",
      model: CLASSIFIER_MODEL,
      maxTokens: CHECK_MAX_TOKENS,
      system: [{ type: "text", text: judgeSystem(where) }],
      messages: [{ role: "user", content: `<request>\n${readable(text)}\n</request>` }],
      tools: [JUDGE_TOOL],
      toolChoice: { type: "tool", name: JUDGE_TOOL.name },
      requires: ["tool_calling"],
    },
    { userId: user.id, signal: signal ? AbortSignal.any([signal, late]) : late },
  );
  if (!outcome.ok) {
    if (!signal?.aborted) logApiError("safety:content-check", new Error(`not asked: ${outcome.kind}`), { userId: user.id, where });
    return null;
  }
  // Its cost is written down as every other, and nobody pays it: `bypassCharge` settles at nothing.
  const costs = new CostAccumulator();
  costs.record("classification", outcome.usage, outcome.reportedModel || outcome.model);
  await settleReservation({ userId: user.id, reservationId: "", feature: CHECK_FEATURE, costs, plan, bypassCharge: true, metadata: { where } }).catch((err) => logApiError("safety:content-check", err, { userId: user.id, stage: "cost" }));
  const reason = readJudgement(outcome.toolCalls.find((c) => c.name === JUDGE_TOOL.name)?.input);
  if (!reason) return null;
  const { error } = await createAdminClient().from("content_refusals").insert({ user_id: user.id, tool: where, reason });
  if (error && error.code !== "42P01" && error.code !== "PGRST205") logApiError("safety:content-check", error, { userId: user.id });
  return NextResponse.json({ ok: false, code: "not_allowed", reason }, { status: 422 });
}
