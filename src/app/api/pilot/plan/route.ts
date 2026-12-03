import { NextResponse } from "next/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { runCompletion } from "@/lib/ai/providers/complete";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { hasActiveBetaBypass } from "@/lib/beta";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, resolveEffectivePlan } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { reserveCredits, settleReservation, releaseReservation } from "@/lib/billing/reservations";
import { buildUsageReceipt } from "@/lib/billing/usage-receipt";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { PILOT_AI_TOOL, asksAboutUnreadable, pilotSystemPrompt, pilotUserMessage, readAiPlan, safeWebUrl } from "@/lib/pilot/ai-plan";
import { decodeGreekKeyboard } from "@/lib/text/greek-keyboard";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * PILOT'S FALLBACK: a command the rules (lib/pilot/intent.ts) do not know
 * becomes one address, found by a model (lib/pilot/ai-plan.ts narrows what
 * it may return). Called by components/pilot/pilot-shell.tsx only after
 * the rules said "unsupported", so every command the rules know stays free.
 *
 * Charged like api/text-actions: reserved on an estimate, settled on the
 * measured usage, released when nothing usable came back. Behind the
 * switch "pilot-device-agent", like the page.
 *
 * Answers carry a `code` and no prose: the screen says it in the reader's
 * language (dashboard.pilot.*).
 */
const MODEL = "claude-haiku-4-5";
const MAX_COMMAND = 1000;

export async function POST(request: Request) {
  try {
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "no_provider" }, { status: 500 });

    let command = "";
    let previous: { appLabel: string; url: string } | null = null;
    try {
      const body = await request.json();
      command = typeof body?.command === "string" ? body.command.trim() : "";
      const prevUrl = safeWebUrl(body?.previous?.url);
      if (prevUrl && typeof body?.previous?.appLabel === "string") previous = { appLabel: body.previous.appLabel.slice(0, 60), url: prevUrl };
    } catch {
      return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    }
    if (!command || command.length > MAX_COMMAND) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("pilot-device-agent", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const breaker = await checkAiCallAllowed(user.id, "pilot_plan", fingerprintRequest("pilot", command));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));
    if (bypassCredits) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, bypassCredits && !isAdmin);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "bypass_ceiling" }, { status: 429 });
    }

    const language = resolveLanguage(command, "el");
    const system = pilotSystemPrompt(language);
    const userTurn = pilotUserMessage(command, previous);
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
        return NextResponse.json({ ok: false, code: "insufficient_credits", insufficientCredits: true, needed: estimate.reserveCredits, remaining: check.remaining }, { status: 402 });
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "pilot_plan", {});
      if (!reservation.ok) {
        return NextResponse.json({ ok: false, code: reservation.reason === "insufficient" ? "insufficient_credits" : "reserve_failed", insufficientCredits: reservation.reason === "insufficient" }, { status: 402 });
      }
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    try {
      void recordAiCallForDailySpend(estimate.estimatedCredits);
      const outcome = await runCompletion(
        {
          purpose: "classification",
          model: MODEL,
          maxTokens: 3000,
          system: [{ type: "text", text: system }],
          messages: [{ role: "user", content: userTurn }],
          tools: [PILOT_AI_TOOL],
          toolChoice: { type: "tool", name: PILOT_AI_TOOL.name },
          requires: ["tool_calling"],
        },
        { userId: user.id },
      );
      if (outcome.ok) costs.record("classification", outcome.usage, outcome.reportedModel || outcome.model);
      const call = outcome.ok ? outcome.toolCalls.find((c) => c.name === PILOT_AI_TOOL.name) : undefined;
      if (!call) {
        await releaseReservation(user.id, reservationId);
        return NextResponse.json({ ok: false, code: "no_answer" }, { status: 502 });
      }
      // THE BACKSTOP to the prompt's rule: a note about a video, a page, an
      // email or a file is a note about something nobody here read. It is
      // dropped, and the screen says what is not available yet.
      const read = readAiPlan(call.input);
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
      return NextResponse.json({
        ok: true,
        plan: aiPlan,
        usage: buildUsageReceipt({ creditsCharged: settlement.creditsCharged, bypass: bypassCredits, wouldHaveCharged: null }),
      });
    } catch (err) {
      logApiError("/api/pilot/plan", err, { stage: "model_call" });
      await releaseReservation(user.id, reservationId);
      return NextResponse.json({ ok: false, code: "no_answer" }, { status: 502 });
    }
  } catch (err) {
    logApiError("/api/pilot/plan", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
