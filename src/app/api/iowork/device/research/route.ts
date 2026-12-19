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
import { asksForSeo, pageInTask, pageText, seoBrief, seoFacts } from "@/lib/iowork/seo";
import { readPublicHtml } from "@/lib/rebuild/reference";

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
/** The second try: another model, its own rate limit, fewer searches. */
const RETRY_MODEL = "claude-haiku-4-5";
const RETRY_SEARCHES = 5;
const RETRY_AFTER_MS = 20_000;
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

    // AN SEO CHECK OF A NAMED PAGE (2026-12-18): the page is read here,
    // through the Rebuild tool's guard (public https only), and measured
    // (lib/iowork/seo.ts); the model gets the measurements as facts.
    let question = task;
    const seo = asksForSeo(task);
    // A page to read is one written as an address («https://…», «www.…»);
    // a bare «name.tld» counts only for an SEO check, where a site is the
    // point («node.js» in a question is not a page to fetch).
    const page = seo || /https?:\/\/|www\./i.test(task) ? pageInTask(task) : null;
    if (page && !seo) {
      // A PAGE THE PERSON NAMED, READ WHOLE (2026-12-18, «Ανάγνωση
      // ιστοσελίδων — εξαγωγή πληροφοριών»): its words go to the model with
      // the task, so it answers from the page itself, not from a summary.
      const read = await readPublicHtml(page).catch(() => ({ ok: false as const, reason: "unreachable" as const }));
      question = read.ok
        ? `${task}\n\nTHE PAGE ${read.url}, AS IT READS NOW (read by IONEXA):\n${pageText(read.html)}\n\nAnswer from this page first; search the web only for what it does not say.`
        : `${task}\n\n(The page ${page} could not be read directly: ${read.reason}. Use the web search.)`;
    }
    if (page && seo) {
      const read = await readPublicHtml(page).catch(() => ({ ok: false as const, reason: "unreachable" as const }));
      question = read.ok
        ? `${task}\n\n${seoBrief(seoFacts(read.url, read.html))}\n\nWrite the SEO report from these measurements: what is right, what to fix (each fix concrete — the new title, the new description, the missing H1 text), then the keywords this page should target (search the web for what people search and who ranks), and the 3–5 competitors that rank for them.`
        : `${task}\n\n(The page ${page} could not be read by IONEXA: ${read.reason}. Say so in the report, then do what the web search allows.)`;
    }

    const language = resolveLanguage(task, "el");
    const system = researchSystemPrompt(language, new Date().toISOString().slice(0, 10));
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    // Search results come back as input on every turn of the search loop:
    // sized for a full set of searches, settled on what was really used.
    const estimate = estimateForAction(
      "ioworkResearch",
      { model: MODEL, inputChars: system.length + question.length + 120_000, expectedWebSearches: 8, planSlug: plan?.slug ?? null },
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
      // TWO TRIES, THE SECOND ON ANOTHER MODEL (2026-12-16: of five research
      // steps in a row on the owner's Mac, the first two wrote their files and
      // the last three came back 502 — search results are tens of thousands
      // of input tokens each, and back-to-back steps run into the per-minute
      // input limit). A failed first try waits, then asks Haiku, whose limit
      // is counted apart, with fewer searches. What failed is logged with its
      // provider status, so the next miss names itself.
      const ask = (model: string, searches: number, timeoutMs: number) => runCompletion(
        {
          purpose: "research",
          model: model,
          maxTokens: 8000,
          system: [{ type: "text", text: system }],
          messages: [{ role: "user", content: question }],
          serverWebSearch: { maxUses: searches },
          requires: ["server_web_search"],
        },
        { userId: user.id, timeoutMs },
      );
      // The same 8 the estimate above reserves for (RESEARCH_SEARCHES).
      // 130 + 20 + 120 seconds stays inside the route's 300 and the app's 290.
      let outcome = await ask(MODEL, RESEARCH_SEARCHES, 130_000);
      if (!outcome.ok || !outcome.text.trim()) {
        logApiError("/api/iowork/device/research", new Error(outcome.ok ? "empty answer" : `${outcome.kind}: ${outcome.detail}`), { stage: "first_try", model: MODEL });
        if (outcome.ok) costs.record("web_search", outcome.usage, outcome.reportedModel || outcome.model);
        await new Promise((r) => setTimeout(r, RETRY_AFTER_MS));
        outcome = await ask(RETRY_MODEL, RETRY_SEARCHES, 120_000);
        if (!outcome.ok) logApiError("/api/iowork/device/research", new Error(`${outcome.kind}: ${outcome.detail}`), { stage: "second_try", model: RETRY_MODEL });
      }
      if (outcome.ok) costs.record("web_search", outcome.usage, outcome.reportedModel || outcome.model);
      const text = outcome.ok ? outcome.text.trim() : "";
      if (!text) {
        // Something was spent on a first try that answered empty: settle that, never more.
        if (costs.callCount === 0) await releaseReservation(user.id, reservationId);
        else await settleReservation({ userId: user.id, reservationId, feature: "iowork_research", costs, plan, bypassCharge: bypassCredits, metadata: { failed: true } });
        return NextResponse.json({ ok: false, code: "no_answer", say: "IONEXA δεν βρήκε απάντηση στο web γι' αυτό το βήμα αυτή τη στιγμή — ξαναστείλ' το σε λίγο." }, { status: 502 });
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
