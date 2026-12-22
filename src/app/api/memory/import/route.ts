import { NextResponse } from "next/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { runCompletion } from "@/lib/ai/providers/complete";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { hasActiveBetaBypass } from "@/lib/beta";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, insufficientCreditsMessage, resolveEffectivePlan } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { releaseReservation, reserveCredits, settleReservation } from "@/lib/billing/reservations";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { workSignal } from "@/lib/work/stop";
import { memoryActiveFor } from "@/lib/memory/memory-policy";
import { memoryWindowFor } from "@/lib/memory/memory-window";
import { recordMemory } from "@/lib/memory/store";
import { IMPORT_MAX_TOKENS, IMPORT_MODEL, IMPORT_TOOL, MAX_IMPORT_CHARS, importSystemPrompt, readChosen, readImport } from "@/lib/memory/import";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * A MEMORY FROM ANOTHER ASSISTANT (2026-12-22), behind "memory-import".
 *
 *   mode "read": the pasted text goes to the model once, charged on what
 *                it used, and comes back as lines (lib/memory/import.ts
 *                readImport) — NOTHING IS SAVED;
 *   mode "save": the lines the person ticked are checked again in code
 *                and written through memory_record() under "chat", free.
 *                "chat" because the memory is one memory read by every
 *                feature (lib/memory/store.ts), and a surface of its own
 *                would need the database's surface list changed.
 *
 * Neither runs where the memory is off: the plan has no memory, or the
 * person switched it off — a saved line nothing reads would be a lie.
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_body" }, { status: 400 });
  }
  const mode = body.mode === "save" ? "save" : "read";
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (mode === "read" && !text) return NextResponse.json({ ok: false, code: "empty" }, { status: 400 });
  if (text.length > MAX_IMPORT_CHARS) return NextResponse.json({ ok: false, code: "too_long", limit: MAX_IMPORT_CHARS }, { status: 400 });
  const uiLocale = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("memory-import", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });

  try {
    const isAdmin = isAdminEmail(user.email);
    const plan = await resolveEffectivePlan(user);
    const window = memoryWindowFor(plan?.capabilities.chatMemoryLimit ?? 0, isAdmin);
    if (!memoryActiveFor({ surface: "chat", user, planLimit: window })) return NextResponse.json({ ok: false, code: "memory_off" }, { status: 409 });

    if (mode === "save") {
      const chosen = readChosen(body.facts);
      if (chosen.length === 0) return NextResponse.json({ ok: false, code: "empty" }, { status: 400 });
      let saved = 0;
      for (const f of chosen) if (await recordMemory(supabase, { text: f.text, surface: "chat", kind: f.kind })) saved++;
      return NextResponse.json({ ok: true, saved });
    }

    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
    const work = await workSignal(request, user);
    const breaker = await checkAiCallAllowed(user.id, "memory_import", fingerprintRequest(text, "memory-import"));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    }

    const system = importSystemPrompt(resolveLanguage(text, uiLocale));
    const message = `The text to read:\n${text}`;
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "memoryImport",
      { model: IMPORT_MODEL, inputChars: system.length + message.length, planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
    );
    let reservationId = "";
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!enough.ok) {
        return NextResponse.json({ ok: false, code: "insufficient_credits", detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) }, { status: 402 });
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "memory_import", { chars: text.length });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    const outcome = await runCompletion(
      {
        purpose: "create",
        model: IMPORT_MODEL,
        maxTokens: IMPORT_MAX_TOKENS,
        system: [{ type: "text", text: system }],
        messages: [{ role: "user", content: message }],
        tools: [IMPORT_TOOL],
        toolChoice: { type: "tool", name: IMPORT_TOOL.name },
        requires: ["tool_calling"],
      },
      { userId: user.id, signal: work },
    );
    if (!outcome.ok) {
      await releaseReservation(user.id, reservationId);
      if (outcome.kind === "aborted") return NextResponse.json({ ok: false, code: "stopped" }, { status: 499 });
      logApiError("/api/memory/import", new Error(`${outcome.kind}: ${outcome.detail}`));
      return NextResponse.json({ ok: false, code: "ai_unavailable" }, { status: 503 });
    }
    costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
    const facts = readImport(outcome.toolCalls.find((c) => c.name === IMPORT_TOOL.name)?.input);
    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "memory_import",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { facts: facts.length },
    });
    return NextResponse.json({ ok: true, facts, creditsCharged: settlement.creditsCharged });
  } catch (err) {
    logApiError("/api/memory/import", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
