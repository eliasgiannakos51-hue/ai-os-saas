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
import { checkDailyPlatformCap, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, resolveEffectivePlan } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { reserveCredits, settleReservation, releaseReservation } from "@/lib/billing/reservations";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { authenticateDevice } from "@/lib/iowork/device-auth";
import { RESEARCH_SEARCHES, researchSystemPrompt } from "@/lib/iowork/research";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

// @service-role-justified token-auth — the desktop app has no session; its
// device token (src/lib/iowork/device-auth.ts) is the authorisation, the
// command is looked up by id AND that device's id, and the account charged
// is the device's own.
//
// RESEARCH WITHOUT THE SCREEN (2026-12-15). The owner's price searches on
// Skroutz, Public and Amazon all stopped on the Mac's Screen Recording
// switch, three runs in a row. Finding things out on the web does not need
// the computer's screen: IONEXA searches (Anthropic's server web search)
// and writes the answer, and the computer only saves it as a new file
// (run_research in the desktop app, Worker::save_text in the agent crate).
// The task's words come from what was stored when the person confirmed,
// never from the computer: stepIndex only says which stored step.
//
// Charged like api/iowork/device/step: reserved on an estimate that counts
// the searches, settled on the measured usage, released when nothing came back.
const MODEL = "claude-sonnet-4-6";
/** Research steps one list may ask for, per hour (against a runaway only). */
const RESEARCH_PER_COMMAND = 200;

export async function POST(request: Request) {
  try {
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "no_provider" }, { status: 500 });
    const audiences = await readFlagAudiences();
    if (audiences["iowork-tool"] === "off") return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const admin = createAdminClient();
    const device = await authenticateDevice(admin, request);
    if (!device) return NextResponse.json({ ok: false, code: "not_paired" }, { status: 401 });

    const body = (await request.json().catch(() => ({}))) as { commandId?: unknown; stepIndex?: unknown };
    if (typeof body.commandId !== "string") return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });

    const { data: command } = await admin
      .from("iowork_commands")
      .select("id, user_id, kind, args, status")
      .eq("id", body.commandId)
      .eq("device_id", device.id)
      .in("kind", ["research", "batch"])
      .maybeSingle();
    if (!command || command.status !== "running") return NextResponse.json({ ok: false, code: "not_running" }, { status: 409 });
    const stepIndex = typeof body.stepIndex === "number" && Number.isInteger(body.stepIndex) ? body.stepIndex : null;
    const stored = command.kind === "batch"
      ? (stepIndex !== null ? (command.args as { steps?: { kind?: unknown; args?: { task?: unknown } }[] })?.steps?.[stepIndex] : undefined)
      : { kind: "research", args: command.args as { task?: unknown } };
    const task = stored?.kind === "research" && typeof stored.args?.task === "string" ? stored.args.task : "";
    if (!task) return NextResponse.json({ ok: false, code: "not_running" }, { status: 409 });

    const { allowed } = await checkRateLimit({ scope: "iowork_device_research", identifier: command.id, maxAttempts: RESEARCH_PER_COMMAND, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });

    const { data: account } = await admin.auth.admin.getUserById(device.user_id);
    const user = account?.user;
    if (!user || !(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const daily = await checkDailyPlatformCap();
    if (!daily.allowed) return NextResponse.json({ ok: false, code: daily.code, retryAt: daily.retryAt }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));
    if (bypassCredits) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, bypassCredits && !isAdmin);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "bypass_ceiling" }, { status: 429 });
    }

    const language = resolveLanguage(task, "el");
    const system = researchSystemPrompt(language, new Date().toISOString().slice(0, 10));
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    // Search results come back as input on every turn of the search loop:
    // sized for a full set of searches, settled on what was really used.
    const estimate = estimateForAction(
      "ioworkResearch",
      { model: MODEL, inputChars: system.length + task.length + 120_000, expectedWebSearches: 8, planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
    );

    let reservationId = "";
    if (!bypassCredits && plan) {
      const check = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!check.ok) return NextResponse.json({ ok: false, code: "insufficient_credits", insufficientCredits: true }, { status: 402 });
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "iowork_research", {});
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits", insufficientCredits: true }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    try {
      void recordAiCallForDailySpend(estimate.estimatedCredits);
      const outcome = await runCompletion(
        {
          purpose: "research",
          model: MODEL,
          maxTokens: 8000,
          system: [{ type: "text", text: system }],
          messages: [{ role: "user", content: task }],
          // The same 8 the estimate above reserves for (RESEARCH_SEARCHES).
          serverWebSearch: { maxUses: RESEARCH_SEARCHES },
          requires: ["server_web_search"],
        },
        { userId: user.id, timeoutMs: 240_000 },
      );
      if (outcome.ok) costs.record("web_search", outcome.usage, outcome.reportedModel || outcome.model);
      const text = outcome.ok ? outcome.text.trim() : "";
      if (!text) {
        await releaseReservation(user.id, reservationId);
        return NextResponse.json({ ok: false, code: "no_answer" }, { status: 502 });
      }
      await settleReservation({
        userId: user.id,
        reservationId,
        feature: "iowork_research",
        costs,
        plan,
        bypassCharge: bypassCredits,
        metadata: { searches: outcome.ok ? outcome.usage.server_tool_use?.web_search_requests ?? 0 : 0, estimatedCredits: estimate.estimatedCredits, reservedCredits: bypassCredits ? 0 : estimate.reserveCredits },
      });
      return NextResponse.json({ ok: true, text });
    } catch (err) {
      logApiError("/api/iowork/device/research", err, { stage: "model_call" });
      await releaseReservation(user.id, reservationId);
      return NextResponse.json({ ok: false, code: "no_answer" }, { status: 502 });
    }
  } catch (err) {
    logApiError("/api/iowork/device/research", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
