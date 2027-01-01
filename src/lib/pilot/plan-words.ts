import "server-only";
import type { User } from "@supabase/supabase-js";
import { runCompletion } from "@/lib/ai/providers/complete";
import { logApiError } from "@/lib/log-error";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { hasActiveBetaBypass } from "@/lib/beta";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, resolveEffectivePlan } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { reserveCredits, settleReservation, releaseReservation } from "@/lib/billing/reservations";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { PILOT_AI_TOOL, asksAboutUnreadable, pilotSystemPrompt, pilotUserMessage, readAiPlan, type PilotAiPlan } from "@/lib/pilot/ai-plan";
import { decodeGreekKeyboard } from "@/lib/text/greek-keyboard";

/**
 * WORDS INTO A PLAN, one for both doors: the page (api/pilot/plan, the person's session) and
 * the app on the computer (api/iowork/device/ask, the device's own token). The same model,
 * hold, settlement and reading of the answer, moved out of the first on 2027-01-01 when the
 * second came. Nothing runs here: what comes back is what the person is asked about.
 */
const MODEL = "claude-haiku-4-5";
/** The second try when the first brings back no plan (its own rate limits). */
const RETRY_MODEL = "claude-sonnet-4-6";
// 8000, not 1000 (2026-12-05): the owner's first real paragraph of tasks
// was 1116 characters and came back as «could not find an answer» twice —
// refused here, before any model saw it. A paragraph of many computer steps
// is the point of a batch (lib/iowork/commands.ts MAX_BATCH).

export type WordsPlanned =
  | { ok: true; plan: PilotAiPlan; /** What was really charged, for the door's own receipt. */ settlement: { creditsCharged: number }; bypass: boolean }
  | { ok: false; status: number; body: { code: string } & Record<string, unknown> };
const refused = (status: number, body: { code: string } & Record<string, unknown>): WordsPlanned => ({ ok: false, status, body });

export async function planWords({ user, command, previous = null, device, files = null, route }: {
  user: User;
  command: string;
  previous?: { appLabel: string; url: string } | null;
  /** The computer it may be about. */
  device: { label: string } | null;
  /** The NAMES of what is in the folders the person allowed, when they ask from the computer itself. */
  files?: string[] | null;
  /** Whose log a failure goes to. */
  route: string;
}): Promise<WordsPlanned> {
  const breaker = await checkAiCallAllowed(user.id, "pilot_plan", fingerprintRequest("pilot", command));
  if (!breaker.allowed) return refused(429, { code: breaker.code, retryAt: breaker.retryAt });

  const isAdmin = isAdminEmail(user.email);
  const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));
  if (bypassCredits) {
    const ceiling = await checkBypassCeiling(user.id, isAdmin, bypassCredits && !isAdmin);
    if (!ceiling.allowed) return refused(429, { code: "bypass_ceiling" });
  }

  const language = resolveLanguage(command, "el");
  // The person's own address, for «το email μου» in a sign-up step: their
  // own words about their own account, written into their own task.
  const system = pilotSystemPrompt(language, device?.label ?? null, user.email ?? null);
  const userTurn = pilotUserMessage(command, previous, files);
  const plan = await resolveEffectivePlan(user);
  const pricingConfig = resolvePricingConfig();
  const estimate = estimateForAction(
    "textAction",
    { model: MODEL, inputChars: system.length + userTurn.length, planSlug: plan?.slug ?? null },
    pricingConfig,
    plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
  );

  let reservationId = "";
  if (!bypassCredits && plan) {
    const check = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
    if (!check.ok) {
      return refused(402, { code: "insufficient_credits", insufficientCredits: true, needed: estimate.reserveCredits, remaining: check.remaining });
    }
    const reservation = await reserveCredits(user.id, estimate.reserveCredits, "pilot_plan", {});
    if (!reservation.ok) {
      return refused(402, { code: reservation.reason === "insufficient" ? "insufficient_credits" : "reserve_failed", insufficientCredits: reservation.reason === "insufficient" });
    }
    reservationId = reservation.reservationId;
  }

  const costs = new CostAccumulator();
  try {
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    // TWO TRIES (2026-12-16: «could not find an answer» on the owner's
    // 14-part paragraph, after it had planned the same paragraph an hour
    // earlier). A first try that brings back no plan — an overloaded or
    // rate-limited provider, or an answer cut at its token limit — is
    // logged with what happened, and asked once more of Sonnet, which
    // has its own limits and a longer reach. The reason goes back with
    // a 502, so the next miss names itself on the screen.
    const ask = (model: string, timeoutMs: number) => runCompletion(
      {
        purpose: "classification",
        model: model,
        // A batch of up to MAX_BATCH steps (lib/iowork/commands.ts) with a
        // line of Greek for each: 3000 ran out on a 16-step paragraph
        // (2026-12-04), and a cut tool call is no call at all.
        // 2026-12-12: the owner asks for lists of up to a thousand jobs.
        // 12000 tokens is about 150 steps with their lines, and 60 seconds
        // of route cut a long plan before it ended; a long list is now
        // given the room (and the 300-second route) it needs.
        maxTokens: 32000,
        system: [{ type: "text", text: system }],
        messages: [{ role: "user", content: userTurn }],
        tools: [PILOT_AI_TOOL],
        toolChoice: { type: "tool", name: PILOT_AI_TOOL.name },
        requires: ["tool_calling"],
      },
      { userId: user.id, timeoutMs },
    );
    const why = (o: Awaited<ReturnType<typeof ask>>) =>
      o.ok ? `no plan (stop: ${o.stopReason ?? "?"}, ${o.usage.output_tokens ?? "?"} tokens out)` : `${o.kind}: ${o.detail}`.slice(0, 300);
    let outcome = await ask(MODEL, 150_000);
    let firstMiss = "";
    if (!outcome.ok || !outcome.toolCalls.some((c) => c.name === PILOT_AI_TOOL.name)) {
      firstMiss = why(outcome);
      logApiError(route, new Error(firstMiss), { stage: "first_try", model: MODEL });
      if (outcome.ok) costs.record("classification", outcome.usage, outcome.reportedModel || outcome.model);
      await new Promise((r) => setTimeout(r, 3000));
      outcome = await ask(RETRY_MODEL, 130_000);
    }
    if (outcome.ok) costs.record("classification", outcome.usage, outcome.reportedModel || outcome.model);
    const call = outcome.ok ? outcome.toolCalls.find((c) => c.name === PILOT_AI_TOOL.name) : undefined;
    if (!call) {
      const reason = [firstMiss, why(outcome)].filter(Boolean).join(" · then ");
      logApiError(route, new Error(reason), { stage: "both_tries" });
      // The screen says «Nothing was charged», so nothing is.
      await releaseReservation(user.id, reservationId);
      return refused(502, { code: "no_answer", reason });
    }
    // THE BACKSTOP to the prompt's rule: a note about a video, a page, an
    // email or a file is a note about something nobody here read. It is
    // dropped, and the screen says what is not available yet.
    const read = readAiPlan(call.input);
    // A computer plan with no computer connected is KEPT (2026-12-05: the
    // owner saw «connect it first» instead of his plan): it goes back with
    // device null, and the screen holds it until one is connected.
    const aiPlan = read.kind === "note" && asksAboutUnreadable(command, decodeGreekKeyboard(command))
      ? { kind: "unsupported" as const, reason: "content_not_readable" as const }
      : read;
    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "pilot_plan",
      costs,
      plan,
      bypassCharge: bypassCredits,
      metadata: { kind: aiPlan.kind, estimatedCredits: estimate.estimatedCredits, reservedCredits: bypassCredits ? 0 : estimate.reserveCredits },
    });
    return { ok: true, plan: aiPlan, settlement, bypass: bypassCredits };
  } catch (err) {
    logApiError(route, err, { stage: "model_call" });
    await releaseReservation(user.id, reservationId);
    return refused(502, { code: "no_answer" });
  }
}
