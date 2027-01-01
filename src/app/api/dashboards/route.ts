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
import { DASH_MAX_TOKENS, DASH_MODEL, DASH_TOOL, LIVE_DASH_TOOL, LIVE_RULE, MAX_DASH_ASK, dashSystemPrompt, profileText, readDashboard, type ColumnProfile } from "@/lib/dashboards/spec";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * A DASHBOARD FROM WORDS, OR ONE TILE CHANGED BY WORDS (2026-12-23),
 * behind "dashboards-tool". The model reads only the PROFILE of the data
 * (column names, kinds, a few samples: lib/dashboards/spec.ts
 * profileTable, made on the page) and returns which tiles to draw. It
 * never sees the rows and never writes a figure; the page computes every
 * number from the whole table. One forced plan_dashboard call, priced
 * before and charged on what it used. Nothing is saved here: the page
 * saves through api/canvases.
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
  if (said.length > MAX_DASH_ASK) return NextResponse.json({ ok: false, code: "too_long" }, { status: 400 });
  // The profile, re-read: names and kinds the page measured, a few short samples, nothing else of the data.
  const profile: ColumnProfile[] = (Array.isArray(body.profile) ? body.profile : []).slice(0, 200).flatMap((p): ColumnProfile[] => {
    if (!p || typeof p !== "object") return [];
    const o = p as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name.slice(0, 120) : "";
    const kind = o.kind === "number" || o.kind === "date" ? o.kind : "text";
    if (!name) return [];
    return [{ name, kind, distinct: Math.max(0, Math.round(Number(o.distinct) || 0)), samples: (Array.isArray(o.samples) ? o.samples : []).slice(0, 5).map((x) => String(x).slice(0, 40)) }];
  });
  if (profile.length === 0) return NextResponse.json({ ok: false, code: "no_data" }, { status: 400 });
  const rows = Math.max(0, Math.round(Number(body.rows) || 0));
  const tile = body.tile && typeof body.tile === "object" ? readDashboard({ tiles: [body.tile] }, profile).tiles[0] ?? null : null;
  const uiLocale = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("dashboards-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });

  try {
    const work = await workSignal(request, user);
    const breaker = await checkAiCallAllowed(user.id, "dashboards", fingerprintRequest(said, "dashboards"));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });
    const isAdmin = isAdminEmail(user.email);
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    }
    const plan = await resolveEffectivePlan(user);
    // «This month» as part of a tile, where the data is read again (the switch "dashboard-live").
    const live = body.live === true && (await isFeatureOn("dashboard-live", user));
    const system = `${dashSystemPrompt(resolveLanguage(said, uiLocale))}${live ? `\n${LIVE_RULE}` : ""}`;
    const editing = tile !== null;
    const message = `${profileText(profile, rows)}\n\n${editing ? `The tile: ${JSON.stringify(tile)}\nInstruction: ${said}` : `The dashboard asked for: ${said}`}`;
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      "dashboards",
      { model: DASH_MODEL, inputChars: system.length + message.length, planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined,
    );
    let reservationId = "";
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!enough.ok) {
        return NextResponse.json({ ok: false, code: "insufficient_credits", detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) }, { status: 402 });
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "dashboards", { editing });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    const outcome = await runCompletion(
      {
        purpose: "create",
        model: DASH_MODEL,
        maxTokens: DASH_MAX_TOKENS,
        system: [{ type: "text", text: system }],
        messages: [{ role: "user", content: message }],
        tools: [live ? LIVE_DASH_TOOL : DASH_TOOL],
        toolChoice: { type: "tool", name: DASH_TOOL.name },
        requires: ["tool_calling"],
      },
      { userId: user.id, signal: work },
    );
    if (!outcome.ok) {
      await releaseReservation(user.id, reservationId);
      if (outcome.kind === "aborted") return NextResponse.json({ ok: false, code: "stopped" }, { status: 499 });
      logApiError("/api/dashboards", new Error(`${outcome.kind}: ${outcome.detail}`));
      return NextResponse.json({ ok: false, code: "ai_unavailable" }, { status: 503 });
    }
    costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
    const dashboard = readDashboard(outcome.toolCalls.find((c) => c.name === DASH_TOOL.name)?.input, profile);
    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "dashboards",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { editing, tiles: dashboard.tiles.length },
    });
    if (dashboard.tiles.length === 0) return NextResponse.json({ ok: false, code: "nothing_drawn", creditsCharged: settlement.creditsCharged }, { status: 422 });
    // An edited tile keeps its place: its id is the one the page sent.
    if (editing) dashboard.tiles = [{ ...dashboard.tiles[0], id: tile.id }];
    return NextResponse.json({ ok: true, dashboard, creditsCharged: settlement.creditsCharged });
  } catch (err) {
    logApiError("/api/dashboards", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
