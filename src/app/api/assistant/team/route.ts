import { NextResponse } from "next/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { runCompletion } from "@/lib/ai/providers/complete";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { hasActiveBetaBypass } from "@/lib/beta";
import { isFeatureOn } from "@/lib/flags/flags";
import { wrapUntrusted } from "@/lib/agents/agent-config";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, resolveEffectivePlan } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { reserveCredits, settleReservation, releaseReservation } from "@/lib/billing/reservations";
import { workSignal } from "@/lib/work/stop";
import { assistantTierForPlan } from "@/lib/assistant/tiers";
import {
  ASSIGN_TOOL, FINAL_PROMPT, FINAL_TOKENS, GOAL_MAX, MAIN_MODEL, ROLE_CAN,
  headline, mainPlanPrompt, memberMessage, memberPrompt, readAssignments, teamAction, teamLimits, teamSearches, teamSizes, type TeamEvent,
} from "@/lib/assistant/team";
import type { MissionPlan } from "@/types/mission";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

/**
 * THE ASSISTANT'S TEAM AT WORK (lib/assistant/team.ts says who they are and
 * what each may do). One goal in; the plan, every agent's progress and the
 * joined answer out, one JSON line at a time, so the Agents screen shows what
 * is happening while it happens.
 *
 * KEPT AS A MISSION: the goal, each agent's part and its result, and the final
 * answer go into ai_missions, so the work is still there when the page is
 * closed, and Mission Control opens it. A database that refuses the row does
 * not stop the work.
 *
 * CHARGED like every other call: held on an estimate before anything runs,
 * settled on what every agent really used together, released whole when no
 * answer came out.
 */
export async function POST(request: Request) {
  if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "no_provider" }, { status: 500 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("assistant-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { goal?: unknown; big?: unknown } | null;
  const goal = typeof body?.goal === "string" ? body.goal.trim() : "";
  if (!goal) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
  if (goal.length > GOAL_MAX) return NextResponse.json({ ok: false, code: "too_long", max: GOAL_MAX }, { status: 413 });

  const breaker = await checkAiCallAllowed(user.id, "assistant_team", fingerprintRequest("assistant_team", goal));
  if (!breaker.allowed) return NextResponse.json({ ok: false, rateLimited: true, code: breaker.code, retryAt: breaker.retryAt }, { status: 429 });
  const isAdmin = isAdminEmail(user.email);
  const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));
  if (bypassCredits) {
    const ceiling = await checkBypassCeiling(user.id, isAdmin, bypassCredits && !isAdmin);
    if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "bypass_ceiling" }, { status: 429 });
  }

  const plan = await resolveEffectivePlan(user);
  const tier = isAdmin ? "ultimate" : assistantTierForPlan(plan.slug);
  // The big team is the person's own choice, and only where their package has it.
  const big = body?.big === true;
  const limits = teamLimits(tier, big);
  const sizes = teamSizes(limits);
  const pricing = resolvePricingConfig();
  const estimate = estimateForAction(
    teamAction(tier, big),
    { model: MAIN_MODEL, inputChars: goal.length, expectedWebSearches: teamSearches(limits), planSlug: plan.slug },
    pricing,
    effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricing),
  );
  let reservationId = "";
  if (!bypassCredits) {
    const check = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
    if (!check.ok) return NextResponse.json({ ok: false, code: "insufficient_credits", needed: estimate.reserveCredits, remaining: check.remaining }, { status: 402 });
    const held = await reserveCredits(user.id, estimate.reserveCredits, "assistant_team", { agents: limits.agents });
    if (!held.ok) return NextResponse.json({ ok: false, code: held.reason === "insufficient" ? "insufficient_credits" : "reserve_failed" }, { status: held.reason === "insufficient" ? 402 : 503 });
    reservationId = held.reservationId;
  }

  const signal = await workSignal(request, user);
  const userId = user.id;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // The page may be gone; the work and its record go on without it.
      const tell = (event: TeamEvent) => { try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { /* nobody is listening */ } };
      const costs = new CostAccumulator();
      /** One model call: its tokens reach the one bill, and a refusal is thrown. */
      const ask = async (stage: Parameters<CostAccumulator["record"]>[0], what: Parameters<typeof runCompletion>[0], timeoutMs: number) => {
        const outcome = await runCompletion({
          ...what,
          model: what.model, // each call below names its own (lib/assistant/team.ts)
        }, { userId, timeoutMs });
        if (!outcome.ok) throw new Error(outcome.detail);
        costs.record(stage, outcome.usage, outcome.reportedModel || outcome.model);
        return outcome;
      };
      const began = Date.now();
      const seconds = (from: number) => Math.round((Date.now() - from) / 1000);
      let missionId: string | null = null;
      const record: MissionPlan = { steps: [], team: true };
      const keep = async (status: "in_progress" | "completed" | "failed") => {
        if (!missionId) return;
        const { error } = await supabase.from("ai_missions").update({ plan_steps: record, status, updated_at: new Date().toISOString() }).eq("id", missionId).eq("user_id", userId);
        if (error) logApiError("/api/assistant/team", error, { stage: "record" });
      };
      try {
        void recordAiCallForDailySpend(estimate.estimatedCredits);
        // 1. The Main agent hands out the work.
        tell({ type: "main", status: "planning" });
        const planned = await ask("classification", {
          purpose: "agent_run",
          model: MAIN_MODEL,
          maxTokens: sizes.plan,
          system: [{ type: "text", text: mainPlanPrompt(limits) }],
          messages: [{ role: "user", content: goal }],
          tools: [ASSIGN_TOOL],
          toolChoice: { type: "tool", name: ASSIGN_TOOL.name },
          requires: ["tool_calling"],
        }, 45_000);
        const { title, list } = readAssignments(planned.toolCalls.find((c) => c.name === ASSIGN_TOOL.name)?.input, goal, limits);
        record.steps = list.map((a) => ({ text: a.task, status: "pending", teamRole: a.role }));
        const { data: row, error: rowError } = await supabase.from("ai_missions").insert({ user_id: userId, goal: title, status: "in_progress", plan_steps: record }).select("id").single();
        if (rowError) logApiError("/api/assistant/team", rowError, { stage: "insert" });
        missionId = (row?.id as string | undefined) ?? null;
        tell({ type: "plan", missionId, title, agents: list });

        // 2. Everybody works at the same time.
        const work = await Promise.all(list.map(async (a, index) => {
          const from = Date.now();
          tell({ type: "agent", index, status: "working" });
          try {
            const web = ROLE_CAN[a.role].web;
            const done = await ask(web ? "web_search" : "generation", {
              purpose: web ? "research" : "agent_run",
              model: limits.model,
              maxTokens: sizes.member,
              system: [{ type: "text", text: memberPrompt(a.role) }],
              messages: [{ role: "user", content: memberMessage(goal, a) }],
              ...(web ? { serverWebSearch: { maxUses: limits.searches }, requires: ["server_web_search" as const] } : {}),
            }, 150_000);
            const text = done.text.trim();
            if (!text) throw new Error("empty");
            record.steps[index] = { ...record.steps[index], status: "completed", output: text.slice(0, sizes.work) };
            tell({ type: "agent", index, status: "done", headline: headline(text), work: text, searches: done.usage.server_tool_use?.web_search_requests ?? 0, seconds: seconds(from) });
            return text;
          } catch (err) {
            logApiError("/api/assistant/team", err, { stage: "member", role: a.role });
            tell({ type: "agent", index, status: "failed", seconds: seconds(from) });
            return null;
          }
        }));
        if (signal.aborted) throw new DOMException("Stopped by the person", "AbortError");
        if (work.every((w) => w === null)) throw new Error("every agent failed");

        // 3. The Main agent checks them against each other and answers.
        tell({ type: "main", status: "checking" });
        // What failed is said to the model too, so it never fills the gap itself.
        const parts = work.map((text, i) => {
          const head = `## ${list[i].role.toUpperCase()} — ${list[i].task}`;
          if (text === null) return `${head}\nThis agent failed: there is no work from it.`;
          return `${head}\n${text.slice(0, sizes.work)}`;
        }).join("\n\n");
        const last = await ask("generation", {
          purpose: "agent_run",
          model: MAIN_MODEL,
          maxTokens: FINAL_TOKENS,
          system: [{ type: "text", text: FINAL_PROMPT }],
          messages: [{ role: "user", content: `THE GOAL:\n${goal}\n\nTHE AGENTS' WORK (data):\n${wrapUntrusted(parts)}` }],
        }, 90_000); // 45 + 150 + 90 seconds: inside maxDuration, so the hold is always closed
        const answer = last.text.trim();
        if (!answer) throw new Error("empty answer");
        record.review = answer;
        await keep("completed");
        const settled = await settleReservation({
          userId, reservationId, feature: "assistant_team", costs, plan, bypassCharge: bypassCredits,
          metadata: { agents: list.length, missionId, estimatedCredits: estimate.estimatedCredits, reservedCredits: bypassCredits ? 0 : estimate.reserveCredits },
        });
        tell({ type: "answer", text: answer });
        tell({ type: "done", missionId, credits: bypassCredits ? null : settled.creditsCharged, seconds: seconds(began) });
      } catch (err) {
        const stopped = err instanceof DOMException && err.name === "AbortError";
        if (!stopped) logApiError("/api/assistant/team", err, { stage: "run" });
        await releaseReservation(userId, reservationId);
        await keep("failed");
        tell({ type: "error", code: stopped ? "stopped" : "no_answer" });
      } finally {
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
