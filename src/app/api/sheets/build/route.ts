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
import {
  BUILD_SHEET_TOOL,
  CHANGE_SHEET_TOOL,
  MAX_SAID,
  SHEET_BUILD_MAX_TOKENS,
  SHEET_BUILD_MODEL,
  buildSheetMessage,
  buildSheetSystemPrompt,
  otherSheets,
  readAsked,
  readBuild,
  readSheetBody,
} from "@/lib/sheets/build";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * A SHEET FROM A DESCRIPTION, OR A CHANGE TO ONE IN WORDS (the owner's
 * «28. SHEETS», Κομμάτια 3 and 6; built 2026-12-17), behind "sheets-tool".
 *
 * The pipeline every paid route here runs, in the same order as
 * api/documents/generate: the body before the user, the switch before
 * the breaker, the hold before the model, nothing spent before the last
 * refusal. The answer is CELLS TO SET (lib/sheets/build.ts readBuild);
 * the page applies them and works the formulas out itself
 * (lib/sheets/engine.ts). Nothing is stored here: the sheet lives in the
 * page until it is downloaded (xlsx or csv, lib/sheets/xlsx.ts).
 */
export async function POST(request: Request) {
  if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_body" }, { status: 400 });
  }
  const said = typeof body.said === "string" ? body.said.trim() : "";
  if (!said) return NextResponse.json({ ok: false, code: "empty" }, { status: 400 });
  if (said.length > MAX_SAID) return NextResponse.json({ ok: false, code: "too_long", limit: MAX_SAID }, { status: 400 });
  const sheet = readSheetBody(body.sheet);
  const selected = typeof body.selected === "string" && /^[A-Z]{1,2}\d{1,5}(:[A-Z]{1,2}\d{1,5})?$/.test(body.selected) ? body.selected : null;
  const uiLocale = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("sheets-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  // A Stop, told apart from a closed page (src/lib/work/stop.ts).
  const work = await workSignal(request, user);

  try {
    const breaker = await checkAiCallAllowed(user.id, "sheet_build", fingerprintRequest(said, String(Object.keys(sheet).length)));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    }

    const language = resolveLanguage(said, uiLocale);
    const system = buildSheetSystemPrompt(language);
    // With "sheets-stage" a request may also ask for a chart, and read the other tabs.
    const stage = await isFeatureOn("sheets-stage", user);
    const message = [stage ? otherSheets(body.others) : "", buildSheetMessage(said, sheet, selected)].filter(Boolean).join("\n\n");
    const tool = stage ? CHANGE_SHEET_TOOL : BUILD_SHEET_TOOL;
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "sheetBuild",
      { model: SHEET_BUILD_MODEL, inputChars: system.length + message.length + 12_000, planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
    );

    let reservationId = "";
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!enough.ok) {
        return NextResponse.json({ ok: false, code: "insufficient_credits", detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) }, { status: 402 });
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "sheet_build", { cells: Object.keys(sheet).length });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    const outcome = await runCompletion(
      {
        purpose: "create",
        model: SHEET_BUILD_MODEL,
        maxTokens: SHEET_BUILD_MAX_TOKENS,
        system: [{ type: "text", text: system }],
        messages: [{ role: "user", content: message }],
        tools: [tool],
        toolChoice: { type: "tool", name: BUILD_SHEET_TOOL.name },
        requires: ["tool_calling"],
      },
      { userId: user.id, signal: work },
    );
    if (!outcome.ok) {
      await releaseReservation(user.id, reservationId);
      if (outcome.kind === "aborted") return NextResponse.json({ ok: false, code: "stopped" }, { status: 499 });
      logApiError("/api/sheets/build", new Error(`${outcome.kind}: ${outcome.detail}`));
      return NextResponse.json({ ok: false, code: "ai_unavailable" }, { status: 503 });
    }
    costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
    const input = outcome.toolCalls.find((c) => c.name === BUILD_SHEET_TOOL.name)?.input;
    const built = readBuild(input);
    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "sheet_build",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { cells: built ? Object.keys(built.cells).length : 0, outcome: built ? "built" : "unusable" },
    });
    if (!built) return NextResponse.json({ ok: false, code: "unusable", creditsCharged: settlement.creditsCharged }, { status: 502 });
    return NextResponse.json({ ok: true, reply: built.reply, cells: built.cells, ...(stage ? readAsked(input, 1) : {}), creditsCharged: settlement.creditsCharged });
  } catch (err) {
    logApiError("/api/sheets/build", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
