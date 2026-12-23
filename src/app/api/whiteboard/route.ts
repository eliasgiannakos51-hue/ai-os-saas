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
import { BOARD_MAX_TOKENS, BOARD_MODEL, BOARD_TOOL, MAX_BOARD_ASK, boardForEdit, boardSystemPrompt, layoutBoard, mergeEdit, readBoard, readPlan } from "@/lib/whiteboard/board";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * A WHITEBOARD FROM WORDS, OR CHANGED BY WORDS (2026-12-23), behind
 * "whiteboard-tool". One forced draw_board call, priced before and
 * charged on what it used, like every paid route. The model writes ideas
 * and links; lib/whiteboard/board.ts places them (layoutBoard) or puts an
 * edit back where the person arranged things (mergeEdit). Nothing is
 * saved here: the page saves through api/canvases.
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_body" }, { status: 400 });
  }
  const said = typeof body.said === "string" ? body.said.trim() : "";
  if (!said) return NextResponse.json({ ok: false, code: "empty" }, { status: 400 });
  if (said.length > MAX_BOARD_ASK) return NextResponse.json({ ok: false, code: "too_long" }, { status: 400 });
  const current = body.board ? readBoard(body.board) : null;
  const selected = Array.isArray(body.selected) ? body.selected.filter((x): x is string => typeof x === "string").slice(0, 120) : [];
  const uiLocale = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("whiteboard-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });

  try {
    const work = await workSignal(request, user);
    const breaker = await checkAiCallAllowed(user.id, "whiteboard", fingerprintRequest(said, "whiteboard"));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });
    const isAdmin = isAdminEmail(user.email);
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    }
    const plan = await resolveEffectivePlan(user);
    const system = boardSystemPrompt(resolveLanguage(said, uiLocale));
    const editing = current !== null && current.items.length > 0;
    const message = editing ? `${boardForEdit(current, selected)}\n\nInstruction: ${said}` : `Draw: ${said}`;
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "whiteboard",
      { model: BOARD_MODEL, inputChars: system.length + message.length, planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
    );
    let reservationId = "";
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!enough.ok) {
        return NextResponse.json({ ok: false, code: "insufficient_credits", detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) }, { status: 402 });
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "whiteboard", { editing });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    const outcome = await runCompletion(
      {
        purpose: "create",
        model: BOARD_MODEL,
        maxTokens: BOARD_MAX_TOKENS,
        system: [{ type: "text", text: system }],
        messages: [{ role: "user", content: message }],
        tools: [BOARD_TOOL],
        toolChoice: { type: "tool", name: BOARD_TOOL.name },
        requires: ["tool_calling"],
      },
      { userId: user.id, signal: work },
    );
    if (!outcome.ok) {
      await releaseReservation(user.id, reservationId);
      if (outcome.kind === "aborted") return NextResponse.json({ ok: false, code: "stopped" }, { status: 499 });
      logApiError("/api/whiteboard", new Error(`${outcome.kind}: ${outcome.detail}`));
      return NextResponse.json({ ok: false, code: "ai_unavailable" }, { status: 503 });
    }
    costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
    const drawn = readPlan(outcome.toolCalls.find((c) => c.name === BOARD_TOOL.name)?.input);
    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "whiteboard",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { editing, ideas: drawn?.nodes.length ?? 0 },
    });
    if (!drawn) return NextResponse.json({ ok: false, code: "nothing_drawn", creditsCharged: settlement.creditsCharged }, { status: 422 });
    const board = editing ? mergeEdit(current, drawn) : layoutBoard(drawn);
    return NextResponse.json({ ok: true, board, creditsCharged: settlement.creditsCharged });
  } catch (err) {
    logApiError("/api/whiteboard", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
