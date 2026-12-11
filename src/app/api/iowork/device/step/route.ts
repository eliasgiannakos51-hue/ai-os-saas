import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { runCompletion } from "@/lib/ai/providers/complete";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { hasActiveBetaBypass } from "@/lib/beta";
import { isFeatureOn, readFlagAudiences } from "@/lib/flags/flags";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkDailyPlatformCap, checkIdenticalRequestBreaker, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, resolveEffectivePlan } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { reserveCredits, settleReservation, releaseReservation } from "@/lib/billing/reservations";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { authenticateDevice } from "@/lib/iowork/device-auth";
import { SCREEN_TOOL, STEP_LIMITS, readHistory, readScreenStep, screenSystemPrompt, screenUserText } from "@/lib/iowork/screen-step";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// @service-role-justified token-auth — the desktop app has no session; its
// device token (src/lib/iowork/device-auth.ts) is the authorisation, the
// command is looked up by id AND that device's id, and the account charged
// is the device's own.
//
// ONE LOOK, ONE ACTION (src/lib/iowork/screen-step.ts). During a screen
// task the person approved ON THE COMPUTER, the app sends a screenshot and
// what it has done; this answers with the next action. The app checks that
// action again (apps/iowork/core, screen.rs) before it moves anything.
//
// Charged per step like api/pilot/plan: reserved on an estimate, settled on
// the measured usage, released when no action came back.
const MODEL = "claude-sonnet-4-6";
/** Steps one task may ask for, per hour. */
// The owner, 2026-12-04: «να μην έχει όριο», and 2026-12-11: work of hours
// in one go. A step every ~3 s is ~1200 an hour; this is there only
// against a runaway, the computer's own ceiling being the step and time
// limits in core screen.rs (2000 steps / 8 hours since 2026-12-11).
const STEPS_PER_TASK = 1500;

export async function POST(request: Request) {
  try {
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "no_provider" }, { status: 500 });
    const audiences = await readFlagAudiences();
    if (audiences["iowork-tool"] === "off") return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const admin = createAdminClient();
    const device = await authenticateDevice(admin, request);
    if (!device) return NextResponse.json({ ok: false, code: "not_paired" }, { status: 401 });

    const body = (await request.json().catch(() => ({}))) as { commandId?: unknown; stepIndex?: unknown; screenshot?: unknown; width?: unknown; height?: unknown; history?: unknown };
    const width = typeof body.width === "number" ? Math.round(body.width) : 0;
    const height = typeof body.height === "number" ? Math.round(body.height) : 0;
    const shot = typeof body.screenshot === "string" ? body.screenshot : "";
    if (typeof body.commandId !== "string" || !shot || shot.length > STEP_LIMITS.screenshotBytes || !/^[A-Za-z0-9+/=]+$/.test(shot) || width < 100 || height < 100 || width > 4000 || height > 4000) {
      return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    }

    // Only a screen task of THIS device that the person approved and that is
    // still running — on its own, or as one step of a batch. The task's
    // words come from what was stored when the person confirmed, never from
    // the computer: stepIndex only says which stored step.
    const { data: command } = await admin
      .from("iowork_commands")
      .select("id, user_id, kind, args, status")
      .eq("id", body.commandId)
      .eq("device_id", device.id)
      .in("kind", ["screen_task", "batch"])
      .maybeSingle();
    if (!command || command.status !== "running") return NextResponse.json({ ok: false, code: "not_running" }, { status: 409 });
    const stepIndex = typeof body.stepIndex === "number" && Number.isInteger(body.stepIndex) ? body.stepIndex : null;
    const stored = command.kind === "batch"
      ? (stepIndex !== null ? (command.args as { steps?: { kind?: unknown; args?: { task?: unknown } }[] })?.steps?.[stepIndex] : undefined)
      : { kind: "screen_task", args: command.args as { task?: unknown } };
    const task = stored?.kind === "screen_task" && typeof stored.args?.task === "string" ? stored.args.task : "";
    if (!task) return NextResponse.json({ ok: false, code: "not_running" }, { status: 409 });

    const { allowed } = await checkRateLimit({ scope: "iowork_device_step", identifier: `${command.id}:${stepIndex ?? 0}`, maxAttempts: STEPS_PER_TASK, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });

    const { data: account } = await admin.auth.admin.getUserById(device.user_id);
    const user = account?.user;
    if (!user || !(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    // NOT checkAiCallAllowed's 20-calls-an-hour per person: one screen task
    // is hundreds of looks, so that cap would end every real task at step 20
    // (found 2026-12-04, before anyone ran one). What bounds a task instead:
    // the platform's daily cap, STEPS_PER_TASK above, the computer's own
    // ceiling (MAX_STEPS, MAX_DURATION in core screen.rs), and the credits
    // reserved for every step below. The identical-request
    // breaker stays, keyed on WHICH step of WHICH task this is, so a task
    // stuck repeating one step trips it and nothing else does.
    const daily = await checkDailyPlatformCap();
    if (!daily.allowed) return NextResponse.json({ ok: false, code: daily.code, retryAt: daily.retryAt }, { status: 429 });
    const history0 = readHistory(body.history);
    // The step number is the computer's WHOLE history length, not the
    // trimmed one: readHistory keeps the last STEP_LIMITS.history, so from
    // step 20 on every look had the same number and ten "scroll down" in a
    // row tripped the breaker. And the batch step is part of it: every
    // screen step of a batch starts at history 0, so the eleventh screen
    // step of one list was refused (both found in the 2026-12-06 review).
    const stepNumber = Array.isArray(body.history) ? body.history.length : 0;
    const breaker = await checkIdenticalRequestBreaker(user.id, "iowork_step", fingerprintRequest("iowork_step", command.id, stepIndex ?? -1, stepNumber, history0[history0.length - 1] ?? ""));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));
    if (bypassCredits) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, bypassCredits && !isAdmin);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "bypass_ceiling" }, { status: 429 });
    }

    const history = history0;
    const language = resolveLanguage(task, "el");
    const system = screenSystemPrompt(language, device.platform === "mac" ? "mac" : "windows");
    const userText = screenUserText(task, history);
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "textAction",
      { model: MODEL, inputChars: system.length + userText.length, imageCount: 1, planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
    );

    let reservationId = "";
    if (!bypassCredits && plan) {
      const check = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!check.ok) return NextResponse.json({ ok: false, code: "insufficient_credits", insufficientCredits: true }, { status: 402 });
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "iowork_step", {});
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits", insufficientCredits: true }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    try {
      void recordAiCallForDailySpend(estimate.estimatedCredits);
      const outcome = await runCompletion(
        {
          purpose: "classification",
          model: MODEL,
          maxTokens: 1000,
          system: [{ type: "text", text: system }],
          messages: [{
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: "image/jpeg", data: shot } },
              { type: "text", text: userText },
            ],
          }],
          tools: [SCREEN_TOOL],
          toolChoice: { type: "tool", name: SCREEN_TOOL.name },
          requires: ["vision", "tool_calling"],
        },
        { userId: user.id },
      );
      if (outcome.ok) costs.record("classification", outcome.usage, outcome.reportedModel || outcome.model);
      const call = outcome.ok ? outcome.toolCalls.find((c) => c.name === SCREEN_TOOL.name) : undefined;
      if (!call) {
        await releaseReservation(user.id, reservationId);
        return NextResponse.json({ ok: false, code: "no_answer" }, { status: 502 });
      }
      const step = readScreenStep(call.input, width, height);
      await settleReservation({
        userId: user.id,
        reservationId,
        feature: "iowork_step",
        costs,
        plan,
        bypassCharge: bypassCredits,
        metadata: { action: step.action, estimatedCredits: estimate.estimatedCredits, reservedCredits: bypassCredits ? 0 : estimate.reserveCredits },
      });
      return NextResponse.json({ ok: true, step });
    } catch (err) {
      logApiError("/api/iowork/device/step", err, { stage: "model_call" });
      await releaseReservation(user.id, reservationId);
      return NextResponse.json({ ok: false, code: "no_answer" }, { status: 502 });
    }
  } catch (err) {
    logApiError("/api/iowork/device/step", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
