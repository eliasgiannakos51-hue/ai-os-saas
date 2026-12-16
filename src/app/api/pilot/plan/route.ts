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
import { isDeviceIdle } from "@/lib/iowork/pairing";

export const dynamic = "force-dynamic";
// 60, not 30 (2026-12-04): a paragraph of sixteen computer steps, in Greek,
// is one long tool call; at 30 s the platform cut it off and the owner saw
// «Pilot could not find an answer» on his first real test.
/** The desktop app asks for work every few seconds while it runs; this is "listening". */
const LISTENING_WITHIN_MS = 90_000;

export const maxDuration = 300; // @function-limit 300

/**
 * PILOT'S FALLBACK: a command the rules (lib/pilot/intent.ts) do not know
 * becomes one address, found by a model (lib/pilot/ai-plan.ts narrows what
 * it may return). Called by components/pilot/pilot-shell.tsx only after
 * the rules said "unsupported", so every command the rules know stays free.
 *
 * Pilot lives inside IOWork since 2026-12-03 (the owner: one tile, IOWork,
 * «σαν το Pilot»), so it reads IOWork's switch. When the account has a
 * connected computer, the model may also answer with one named operation
 * for it, which the screen sends through api/iowork/commands on Confirm.
 *
 * Charged like api/text-actions: reserved on an estimate, settled on the
 * measured usage, released when nothing usable came back. Behind the
 * switch "iowork-tool", like the page.
 *
 * Answers carry a `code` and no prose: the screen says it in the reader's
 * language (dashboard.pilot.*).
 */
const MODEL = "claude-haiku-4-5";
/** The second try when the first brings back no plan (its own rate limits). */
const RETRY_MODEL = "claude-sonnet-4-6";
// 8000, not 1000 (2026-12-05): the owner's first real paragraph of tasks
// was 1116 characters and came back as «could not find an answer» twice —
// refused here, before any model saw it. A paragraph of many computer steps
// is the point of a batch (lib/iowork/commands.ts MAX_BATCH).
export const MAX_COMMAND = 8000;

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
    if (!command) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    if (command.length > MAX_COMMAND) return NextResponse.json({ ok: false, code: "too_long", max: MAX_COMMAND }, { status: 413 });

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const breaker = await checkAiCallAllowed(user.id, "pilot_plan", fingerprintRequest("pilot", command));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));
    if (bypassCredits) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, bypassCredits && !isAdmin);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "bypass_ceiling" }, { status: 429 });
    }

    // The computer Pilot may act on: the most recently seen one that is not
    // past its 30 idle days. The person's own RLS-scoped read.
    const { data: devices } = await supabase
      .from("iowork_devices")
      .select("id, label, last_seen_at")
      .eq("user_id", user.id)
      .order("last_seen_at", { ascending: false })
      .limit(5);
    const device = ((devices ?? []) as { id: string; label: string; last_seen_at: string }[]).find((d) => !isDeviceIdle(d.last_seen_at)) ?? null;

    const language = resolveLanguage(command, "el");
    // The person's own address, for «το email μου» in a sign-up step: their
    // own words about their own account, written into their own task.
    const system = pilotSystemPrompt(language, device?.label ?? null, user.email ?? null);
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
        logApiError("/api/pilot/plan", new Error(firstMiss), { stage: "first_try", model: MODEL });
        if (outcome.ok) costs.record("classification", outcome.usage, outcome.reportedModel || outcome.model);
        await new Promise((r) => setTimeout(r, 3000));
        outcome = await ask(RETRY_MODEL, 130_000);
      }
      if (outcome.ok) costs.record("classification", outcome.usage, outcome.reportedModel || outcome.model);
      const call = outcome.ok ? outcome.toolCalls.find((c) => c.name === PILOT_AI_TOOL.name) : undefined;
      if (!call) {
        const reason = [firstMiss, why(outcome)].filter(Boolean).join(" · then ");
        logApiError("/api/pilot/plan", new Error(reason), { stage: "both_tries" });
        // The screen says «Nothing was charged», so nothing is.
        await releaseReservation(user.id, reservationId);
        return NextResponse.json({ ok: false, code: "no_answer", reason }, { status: 502 });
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
      return NextResponse.json({
        ok: true,
        plan: aiPlan,
        // Only a computer that is LISTENING (asked for work in the last
        // LISTENING_WITHIN_MS): a plan handed a computer last heard from
        // days ago sat untaken for ten minutes, five times (2026-12-07…12).
        // null keeps the plan and tells the page how to connect.
        device: aiPlan.kind === "computer" && device && Date.now() - Date.parse(device.last_seen_at) < LISTENING_WITHIN_MS ? { id: device.id, label: device.label } : null,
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
