import { NextResponse } from "next/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { sendPushToUser } from "@/lib/push/web-push";
import { createPushBatch } from "@/lib/push/delivery";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { hasActiveBetaBypass } from "@/lib/beta";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { hasEnoughCredits, resolveEffectivePlan, getPurchasedPackCreditPriceEur } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import {
  reserveCredits,
  settleReservation,
  releaseReservation,
  releaseExpiredReservations,
} from "@/lib/billing/reservations";
import { diagLog } from "@/lib/diag";
import { MISSION_STEP_MODEL, runMissionStepForUser } from "@/lib/mission-step-runner";
import { buildPriorStepsContext } from "@/lib/mission-context";
import { updateMissionPlanSteps } from "@/lib/mission-plan-steps";
import { computeNextRunAt } from "@/lib/automation-schedule";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { checkCronAuth } from "@/lib/cron-auth";
import { sendScheduledRunCompleteEmail } from "@/lib/email/send-scheduled-run-complete-email";
import { sendStuckGenerationEmail } from "@/lib/email/send-stuck-generation-email";
import { logApiError } from "@/lib/log-error";
import type { Mission } from "@/types/mission";
import type { ScheduledAgentRun } from "@/types/scheduled-agent-run";
import type { UserAutomation } from "@/types/user-automation";
import { suspendedIn, suspendedUserIds } from "@/lib/auth/suspended-accounts";

// AWAITED, NOT FIRED AND FORGOTTEN — all eleven of them, 2026-09-24.
//
// THE SAME SHAPE WAS FOUND AND FIXED ONCE ALREADY, in
// api/websites/[id]/submit-form, whose comment says it in the past
// tense: "the response went back before the send resolved, which on a
// serverless runtime means the function can be frozen mid-flight and the
// email simply never happens." That fix was applied to the one route
// somebody was looking at. This file had ten more of the identical call,
// and nothing pointed at it — shape 35 in the working rules, a defence
// wired in at the one place where somebody once needed it.
//
// IT IS WORSE HERE THAN IT WAS THERE. This is a cron: the invocation ends
// the moment the handler returns, so a promise nobody awaited is not
// racing a response, it is racing the end of the process. Every "your
// scheduled step finished" email and every mission-reminder push was a
// coin flip, and the failure is invisible from both ends — the run row
// says it completed, and the person simply never hears.
//
// Awaiting is affordable because each sender is already best-effort and
// cannot throw; scripts/tests/email-outcome-reported.test.mjs holds this
// route as background, which is about who is WAITING, never about
// whether the send is allowed to vanish.

export const dynamic = "force-dynamic";

// TIMEZONE, confirmed and documented explicitly (re-verified this pass):
// vercel.json's cron schedule ("0 9 * * *") fires this route once per
// calendar day at 09:00 UTC, hard-coded — cron expressions have no
// concept of a per-user timezone, and this app does not collect or store
// one (the signup Country field is used for display/pricing context
// only, never for scheduling). Every user's Automations and Scheduled
// Agent Runs execute at the same absolute UTC instant regardless of
// where they are: 09:00 UTC is late morning in Europe, but the middle of
// the night for US Pacific time (01:00) — a real, disclosed limitation,
// not a bug to silently work around. lib/automation-schedule.ts's
// computeNextRunAt is UTC throughout for the same reason (already
// documented there). Adding real per-user scheduling would mean
// collecting/storing an IANA timezone per account and computing each
// automation's next_run_at against it — a genuine feature addition, out
// of scope for this pass; this comment exists so the behavior is
// explicit rather than silently assumed.
//
// Safety cap, per the brief: at most this many scheduled runs are actually
// EXECUTED per user per cron invocation (once/day). Anything beyond that
// stays 'pending' — created_at ordering means it's simply first in line
// for tomorrow's run, never lost, never executed twice.
const MAX_RUNS_PER_USER_PER_DAY = 5;

/**
 * CLOSE A SCHEDULED RUN, AND SAY SO IF IT DOES NOT CLOSE.
 *
 * Eight sites wrote a terminal status onto scheduled_agent_runs and none
 * of them looked at the result. That matters because the due query at the
 * top of this route is `status = 'pending'` and there is NO claim column
 * here — unlike api/cron/agent-runs, nothing marks a row as being worked
 * on. A terminal write that does not land leaves the row pending, and
 * tomorrow's invocation picks it up again.
 *
 * On the two POST-AI failure branches (`!result.ok`, `!result.matched`)
 * that is a repeat charge: the mission step is not `completed` on those
 * paths, so the guard further up does not catch the rerun, and
 * runMissionStepForUser is called again with a fresh reservation. Once a
 * day, quietly, until the write happens to succeed.
 *
 * There is no compensating write worth attempting — a second update fails
 * for the same reason the first did. What this adds is that the failure is
 * logged with the run id and COUNTED into the response, so a loop is
 * visible from the cron's own output rather than from an Anthropic bill.
 */
async function closeRun(
  admin: ReturnType<typeof createAdminClient>,
  runId: string,
  patch: Record<string, unknown>,
  stage: string
): Promise<boolean> {
  const { error } = await admin.from("scheduled_agent_runs").update(patch).eq("id", runId);
  if (error) {
    logApiError("/api/cron/scheduled-runs", error, { stage, runId });
    return false;
  }
  return true;
}

// Scheduled Agent Runs — executes whatever the user explicitly approved
// via "Schedule for tomorrow" (mission-card.tsx / api/mission/schedule-step)
// once its scheduled day has arrived. This is NOT an autonomous agent
// deciding what to do — every row here is a specific action a human
// already picked; this route's only job is running it a day later than
// they clicked it, with a credit check first.
//
// Callers must send CRON_SECRET as `Authorization: Bearer <CRON_SECRET>`
// (the header Vercel Cron sends automatically when a cron job has a secret
// configured) or as `x-cron-secret` — same convention as
// api/cron/reset-credits and api/weekly-digest. Without CRON_SECRET
// configured the route refuses to run on any deployment: this one spends
// real money per invocation, so an unauthenticated caller could run up an
// Anthropic bill on every user's behalf. See lib/cron-auth.ts.
/** How long a run waits at the end for pushes still in flight; each send
 *  is bounded on its own (lib/push/delivery.ts). */
const PUSH_SETTLE_MS = 30_000;

export async function GET(request: Request) {
  const pushes = createPushBatch();
  try {
    const auth = checkCronAuth(request);
    if (!auth.ok) {
      return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
    }

    // NOT "is the Anthropic key set" any more: the call below goes
    // through the router, which can be served by any configured
    // provider (lib/ai/providers/registry.ts).
    if (!anyProviderConfigured(process.env)) {
      return NextResponse.json(
        { ok: false, error: "No AI provider is configured on the server." },
        { status: 500 }
      );
    }

    const admin = createAdminClient();
    const today = new Date().toISOString().slice(0, 10);
    // A SUSPENDED ACCOUNT'S WORK DOES NOT RUN (2026-11-05 review, A1;
    // lib/auth/suspended-accounts.ts). Excluded in the query, not after it.
    const suspended = await suspendedUserIds(admin, "/api/cron/scheduled-runs");

    const { data: dueRuns, error: dueError } = await admin
      .from("scheduled_agent_runs")
      .select("*")
      .eq("status", "pending")
      .lte("scheduled_for", today)
      .not("user_id", "in", suspendedIn(suspended))
      .order("created_at", { ascending: true });

    if (dueError) {
      logApiError("/api/cron/scheduled-runs", dueError, { stage: "load_due_runs" });
      return NextResponse.json({ ok: false, error: "Could not load the runs that are due." }, { status: 500 });
    }

    const runsByUser = new Map<string, ScheduledAgentRun[]>();
    for (const run of (dueRuns as ScheduledAgentRun[] | null) ?? []) {
      const list = runsByUser.get(run.user_id) ?? [];
      list.push(run);
      runsByUser.set(run.user_id, list);
    }

    let completed = 0;
    let failed = 0;
    let deferred = 0;
    // A run whose terminal status did not land, so it is still 'pending'
    // and tomorrow's invocation will pick it up again. Reported
    // separately from failed, which is a normal outcome — this one is a
    // repeat charge waiting to happen (see closeRun).
    let unclosed = 0;

    for (const [userId, allDueForUser] of runsByUser) {
      // The safety cap: only the first MAX_RUNS_PER_USER_PER_DAY (oldest
      // first) are processed this invocation — the rest stay untouched
      // ('pending', scheduled_for unchanged), so tomorrow's run picks them
      // up first again, same FIFO fairness for every user regardless of
      // how many they've queued up.
      const toProcess = allDueForUser.slice(0, MAX_RUNS_PER_USER_PER_DAY);
      deferred += allDueForUser.length - toProcess.length;
      if (toProcess.length === 0) continue;

      const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(userId);
      if (authUserError || !authUser?.user) {
        logApiError("/api/cron/scheduled-runs", authUserError, { stage: "load_auth_user", userId });
        continue;
      }
      const user = authUser.user;
      const isAdmin = isAdminEmail(user.email);
      const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));
      // THE BYPASS EUR CEILING. This is a per-USER cron loop, not a
      // request — refusing here means SKIP this user's due job on this
      // tick (same shape as the load-failure `continue` right above),
      // not an HTTP error nobody is listening for. The job stays queued
      // and is picked up again once the account's spend resets next
      // month, exactly like a live request would be told to retry
      // later.
      if (bypassCredits) {
        const ceiling = await checkBypassCeiling(userId, isAdmin, bypassCredits && !isAdmin);
        if (!ceiling.allowed) continue;
      }
      const plan = await resolveEffectivePlan(user);
      // Sized from the step/automation text, at this account's own
      // per-credit rate — the flat CREDIT_COSTS.createAnything charged
      // one number regardless of how much work the step described.
      const pricingConfig = resolvePricingConfig();
      const accountCreditPriceEur = bypassCredits
        ? pricingConfig.creditPriceEur
        : effectiveCreditPriceEurForAccount(
            plan,
            await getPurchasedPackCreditPriceEur(userId),
            pricingConfig
          );
      const stepEstimate = (text: string) =>
        estimateForAction(
          "createAnything",
          { model: MISSION_STEP_MODEL, inputChars: text.length, planSlug: plan?.slug ?? null },
          pricingConfig,
          accountCreditPriceEur
        );

      for (const run of toProcess) {
        // Read-only check first — never call the AI, never touch the
        // mission, if there obviously isn't enough balance. Same
        // check-then-call-then-deduct shape as every other AI-calling
        // endpoint in this app.
        if (!bypassCredits && plan) {
          const check = await hasEnoughCredits(userId, stepEstimate(run.step_text).reserveCredits, plan);
          if (!check.ok) {
            if (!(await closeRun(admin, run.id, { status: "failed", result: "insufficient_credits", executed_at: new Date().toISOString() }, "close_insufficient_credits"))) unclosed++;
            failed++;
            await sendScheduledRunCompleteEmail({
              userId: user.id,
              email: user.email ?? "",
              stepText: run.step_text,
              succeeded: false,
              detail: "Not enough credits — top up or upgrade your plan, then schedule it again.",
              detailKey: "email.scheduledRun.details.noCreditsOnce",
            });
            continue;
          }
        }

        const { data: mission, error: missionError } = await admin
          .from("ai_missions")
          .select("*")
          .eq("id", run.mission_id)
          .maybeSingle();

        // THE MISSION MUST BE THE RUN'S OWN (ownership check, 2026-10-05).
        // This client is the admin one, so the check is made here; a
        // mismatch is treated exactly like a mission that no longer exists.
        if (missionError || !mission || (mission as { user_id?: string }).user_id !== run.user_id) {
          if (!(await closeRun(admin, run.id, { status: "failed", result: "Mission no longer exists.", executed_at: new Date().toISOString() }, "close_mission_gone"))) unclosed++;
          failed++;
          continue;
        }

        const typedMission = mission as Mission;
        const steps = typedMission.plan_steps?.steps ?? [];
        const step = steps[run.step_index];
        // The step may have already been completed manually (or its own
        // scheduled run already ran) between scheduling and today — a
        // no-op, not a re-run, same idempotency-guard spirit as
        // api/websites/generate/process's status check.
        if (!step || step.status === "completed") {
          if (!(await closeRun(admin, run.id, { status: "completed", result: "Already completed.", executed_at: new Date().toISOString() }, "close_already_done"))) unclosed++;
          completed++;
          continue;
        }

        // Circuit breaker: independent of credits (see lib/ai-circuit-breaker.ts)
        // — a cron-triggered AI call is just as capable of runaway volume
        // as a live user request, so it's gated the same way.
        const breakerCheck = await checkAiCallAllowed(
          userId,
          "scheduled_run",
          fingerprintRequest(run.mission_id, run.step_index, run.step_text)
        );
        if (!breakerCheck.allowed) {
          if (!(await closeRun(admin, run.id, { status: "failed", result: breakerCheck.reason, executed_at: new Date().toISOString() }, "close_circuit_breaker"))) unclosed++;
          failed++;
          await sendScheduledRunCompleteEmail({
            userId: user.id,
            email: user.email ?? "",
            stepText: run.step_text,
            succeeded: false,
            detail: breakerCheck.reason,
          });
          continue;
        }

        const priorContext = buildPriorStepsContext(steps, run.step_index);
        const runCosts = new CostAccumulator();
        const runEstimate = stepEstimate(run.step_text + priorContext);
        let runReservationId = "";
        if (!bypassCredits && plan) {
          const reservation = await reserveCredits(userId, runEstimate.reserveCredits, "scheduled_agent_run", {
            runId: run.id,
            estimatedCredits: runEstimate.estimatedCredits,
          });
          if (!reservation.ok) {
            if (
              !(await closeRun(
                admin,
                run.id,
                {
                  status: "failed",
                  result: "Not enough credits for this scheduled run. No credits were charged.",
                  executed_at: new Date().toISOString(),
                },
                "close_reserve_failed"
              ))
            )
              unclosed++;
            failed++;
            continue;
          }
          runReservationId = reservation.reservationId;
        }
        void recordAiCallForDailySpend(runEstimate.estimatedCredits);
        const result = await runMissionStepForUser(
          admin,
          userId,
          run.step_text,
          run.agent_role,
          priorContext,
          runCosts
        );

        if (!result.ok) {
          await releaseReservation(userId, runReservationId);
          if (!(await closeRun(admin, run.id, { status: "failed", result: result.error, executed_at: new Date().toISOString() }, "close_run_failed"))) unclosed++;
          failed++;
          await sendScheduledRunCompleteEmail({
            userId: user.id,
            email: user.email ?? "",
            stepText: run.step_text,
            succeeded: false,
            detail: result.error,
          });
          continue;
        }

        if (!result.matched) {
          // RELEASED, LIKE THE PATH FOUR LINES ABOVE — and it was not.
          //
          // `!result.ok` released the hold; `!result.matched` marked the
          // run failed and moved on, leaving the reservation in place. The
          // AI call HAS happened here, so this is not a free path: the
          // user watched their balance drop for a run that produced no
          // record, and it came back only when the daily sweep
          // (releaseExpiredReservations, below) got to it.
          //
          // The automations loop in section 2 of this same file decides
          // it correctly, in one branch — `if (!result.ok ||
          // !result.matched)` — and releases for both. Two loops, one
          // decision, and only one of them was making it.
          //
          // RELEASE RATHER THAN SETTLE is this route's own standard,
          // stated at the success path below: credits are deducted only
          // after the durable save succeeded. Nothing was saved here.
          await releaseReservation(userId, runReservationId);
          if (!(await closeRun(admin, run.id, { status: "failed", result: result.message, executed_at: new Date().toISOString() }, "close_run_unmatched"))) unclosed++;
          failed++;
          await sendScheduledRunCompleteEmail({
            userId: user.id,
            email: user.email ?? "",
            stepText: run.step_text,
            succeeded: false,
            detail: result.message,
          });
          continue;
        }

        // Confirmed success (a real record was inserted) — write the
        // completed step back into the mission first, THEN deduct
        // credits, same "deduct only after the durable save succeeded"
        // standard as every other AI-calling route in this app.
        //
        // Uses updateMissionPlanSteps rather than a blind overwrite of
        // the plan_steps read at the top of this loop: runMissionStepForUser
        // above is a real AI call that can take many seconds, during which
        // a user could complete a DIFFERENT step of this same mission live
        // in another tab — a blind overwrite here would silently erase
        // that. This re-reads plan_steps immediately before writing and
        // guards on its version, so a lost race surfaces instead of
        // corrupting data.
        await updateMissionPlanSteps(admin, run.mission_id, ({ planSteps, status }) => ({
          planSteps: {
            ...planSteps,
            steps: (planSteps.steps ?? []).map((s, i) =>
              i === run.step_index
                ? {
                    ...s,
                    status: "completed" as const,
                    module: result.module,
                    moduleTitleKey: result.moduleTitleKey,
                    href: result.href,
                    agentRole: run.agent_role,
                    output: result.outputSummary,
                  }
                : s
            ),
          },
          extraFields: { status: status === "planning" ? "in_progress" : status },
        }));

        const runSettlement = await settleReservation({
          userId,
          reservationId: runReservationId,
          feature: "scheduled_agent_run",
          costs: runCosts,
          plan,
          bypassCharge: bypassCredits || !plan,
          metadata: { runId: run.id, estimatedCredits: runEstimate.estimatedCredits },
        });
        diagLog(
          `[billing] scheduled_agent_run settled: ${JSON.stringify({
            userId,
            runId: run.id,
            creditsCharged: runSettlement.creditsCharged,
            achievedMargin: runSettlement.achievedMargin,
          })}`
        );

        if (!(await closeRun(admin, run.id, { status: "completed", result: result.outputSummary, executed_at: new Date().toISOString() }, "close_run_completed"))) unclosed++;
        completed++;
        await sendScheduledRunCompleteEmail({
          userId: user.id,
          email: user.email ?? "",
          stepText: run.step_text,
          succeeded: true,
          detail: result.outputSummary,
        });
        // Mission reminder push — a scheduled step running is exactly the
        // moment the user wanted to be reminded of it. The step text is
        // the user's own words, truncated so a long step does not overflow
        // a lock-screen notification.
        // THE RESULT IS READ, and it is not decoration: sendPushToUser
        // returns `{ sent, failed, revoked, skipped }` and answers
        // `skipped: "unconfigured"` when VAPID is not set. Thrown away,
        // that is a deployment where no mission reminder has ever been
        // delivered and no line anywhere says so — the cron completes,
        // the run row says done, and the person simply never hears.
        // Nobody is waiting on a cron's response, so this is a log and
        // not a third state on a screen.
        // QUEUED ON THE RUN'S BATCH, not awaited here: one person's slow
        // push service must not hold the next person's run. The batch is
        // settled in the `finally` below, on every way out of GET.
        const pushUserId = user.id;
        const pushStep = run.step_text.slice(0, 120);
        const pushTag = `mission-${run.mission_id}`;
        pushes.add(async () => {
          const pushResult = await sendPushToUser(pushUserId, "mission_reminders", {
            title: "Mission step done",
            body: pushStep,
            url: "/dashboard/mission",
            tag: pushTag,
          });
          if (pushResult.skipped || pushResult.failed > 0) {
            logApiError(
              "/api/cron/scheduled-runs",
              new Error(
                pushResult.skipped
                  ? `mission reminder not delivered: ${pushResult.skipped}`
                  : `mission reminder failed for ${pushResult.failed} subscription(s)`
              ),
              { stage: "push", userId: pushUserId }
            );
          }
        });
      }
    }

    // Phase 2 — Real Automations (user_automations). Same cron invocation,
    // deliberately not a separate cron job (the brief is explicit: extend
    // the existing one). Unlike scheduled_agent_runs, these are recurring —
    // every automation ends this loop with a fresh next_run_at instead of
    // being consumed, whatever the outcome, so it always re-enters next
    // cycle rather than getting stuck retrying the same day.
    const nowIso = new Date().toISOString();
    const { data: dueAutomations, error: dueAutomationsError } = await admin
      .from("user_automations")
      .select("*")
      .eq("is_active", true)
      .lte("next_run_at", nowIso)
      .not("user_id", "in", suspendedIn(suspended))
      .order("created_at", { ascending: true });

    if (dueAutomationsError) {
      logApiError("/api/cron/scheduled-runs", dueAutomationsError, { stage: "load_due_automations" });
      return NextResponse.json({ ok: true, completed, failed, deferred });
    }

    const automationsByUser = new Map<string, UserAutomation[]>();
    for (const automation of (dueAutomations as UserAutomation[] | null) ?? []) {
      const list = automationsByUser.get(automation.user_id) ?? [];
      list.push(automation);
      automationsByUser.set(automation.user_id, list);
    }

    let automationsCompleted = 0;
    let automationsFailed = 0;

    for (const [userId, dueForUser] of automationsByUser) {
      const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(userId);
      if (authUserError || !authUser?.user) {
        logApiError("/api/cron/scheduled-runs", authUserError, { stage: "load_auth_user_automation", userId });
        continue;
      }
      const user = authUser.user;
      const isAdmin = isAdminEmail(user.email);
      const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));
      // THE BYPASS EUR CEILING. This is a per-USER cron loop, not a
      // request — refusing here means SKIP this user's due job on this
      // tick (same shape as the load-failure `continue` right above),
      // not an HTTP error nobody is listening for. The job stays queued
      // and is picked up again once the account's spend resets next
      // month, exactly like a live request would be told to retry
      // later.
      if (bypassCredits) {
        const ceiling = await checkBypassCeiling(userId, isAdmin, bypassCredits && !isAdmin);
        if (!ceiling.allowed) continue;
      }
      const plan = await resolveEffectivePlan(user);
      // Sized from the step/automation text, at this account's own
      // per-credit rate — the flat CREDIT_COSTS.createAnything charged
      // one number regardless of how much work the step described.
      const pricingConfig = resolvePricingConfig();
      const accountCreditPriceEur = bypassCredits
        ? pricingConfig.creditPriceEur
        : effectiveCreditPriceEurForAccount(
            plan,
            await getPurchasedPackCreditPriceEur(userId),
            pricingConfig
          );
      const stepEstimate = (text: string) =>
        estimateForAction(
          "createAnything",
          { model: MISSION_STEP_MODEL, inputChars: text.length, planSlug: plan?.slug ?? null },
          pricingConfig,
          accountCreditPriceEur
        );

      for (const automation of dueForUser) {
        // Atomic claim (see supabase_schema.sql's processing_started_at
        // comment) — guards against two overlapping cron invocations
        // both running the SAME due automation before next_run_at is
        // advanced. A 10-minute stale window is generous relative to
        // this route's own maxDuration, so a genuinely still-running
        // claim is never stolen out from under it, while a crashed
        // invocation's claim still self-expires instead of sticking
        // forever.
        const staleClaimCutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
        const { data: claimedAutomationRows } = await admin
          .from("user_automations")
          .update({ processing_started_at: new Date().toISOString() })
          .eq("id", automation.id)
          .or(`processing_started_at.is.null,processing_started_at.lt.${staleClaimCutoff}`)
          .select("id");
        if (!claimedAutomationRows || claimedAutomationRows.length === 0) {
          continue; // another concurrent invocation already claimed this one
        }

        try {
        const advancedNextRunAt = computeNextRunAt(
          automation.frequency,
          new Date(),
          automation.day_of_week,
          automation.day_of_month
        ).toISOString();

        if (!bypassCredits && plan) {
          const check = await hasEnoughCredits(userId, stepEstimate(automation.description).reserveCredits, plan);
          if (!check.ok) {
            await admin
              .from("user_automations")
              .update({ next_run_at: advancedNextRunAt })
              .eq("id", automation.id);
            automationsFailed++;
            await sendScheduledRunCompleteEmail({
              userId: user.id,
              email: user.email ?? "",
              stepText: automation.description,
              succeeded: false,
              detail: "Not enough credits — top up or upgrade your plan. This automation will try again next cycle.",
              detailKey: "email.scheduledRun.details.noCreditsRecurring",
            });
            continue;
          }
        }

        // Circuit breaker: independent of credits (see lib/ai-circuit-breaker.ts).
        const breakerCheck = await checkAiCallAllowed(
          userId,
          "automation_run",
          fingerprintRequest(automation.id, automation.description)
        );
        if (!breakerCheck.allowed) {
          await admin
            .from("user_automations")
            .update({ next_run_at: advancedNextRunAt })
            .eq("id", automation.id);
          automationsFailed++;
          await sendScheduledRunCompleteEmail({
            userId: user.id,
            email: user.email ?? "",
            stepText: automation.description,
            succeeded: false,
            detail: breakerCheck.reason,
          });
          continue;
        }

        const autoCosts = new CostAccumulator();
        const autoEstimate = stepEstimate(automation.description);
        let autoReservationId = "";
        if (!bypassCredits && plan) {
          const reservation = await reserveCredits(userId, autoEstimate.reserveCredits, "automation_run", {
            automationId: automation.id,
            estimatedCredits: autoEstimate.estimatedCredits,
          });
          if (!reservation.ok) {
            await admin
              .from("user_automations")
              .update({ next_run_at: advancedNextRunAt })
              .eq("id", automation.id);
            automationsFailed++;
            continue;
          }
          autoReservationId = reservation.reservationId;
        }
        void recordAiCallForDailySpend(autoEstimate.estimatedCredits);
        const result = await runMissionStepForUser(
          admin,
          userId,
          automation.description,
          "general",
          "",
          autoCosts
        );

        if (!result.ok || !result.matched) {
          await releaseReservation(userId, autoReservationId);
          await admin
            .from("user_automations")
            .update({ next_run_at: advancedNextRunAt })
            .eq("id", automation.id);
          automationsFailed++;
          await sendScheduledRunCompleteEmail({
            userId: user.id,
            email: user.email ?? "",
            stepText: automation.description,
            succeeded: false,
            detail: result.ok ? result.message : result.error,
          });
          continue;
        }

        // Confirmed success — runMissionStepForUser already durably saved
        // the record, so credits are deducted after that, then the
        // automation is advanced to its next cycle.
        const autoSettlement = await settleReservation({
          userId,
          reservationId: autoReservationId,
          feature: "automation_run",
          costs: autoCosts,
          plan,
          bypassCharge: bypassCredits || !plan,
          metadata: { automationId: automation.id, estimatedCredits: autoEstimate.estimatedCredits },
        });
        diagLog(
          `[billing] automation_run settled: ${JSON.stringify({
            userId,
            automationId: automation.id,
            creditsCharged: autoSettlement.creditsCharged,
            achievedMargin: autoSettlement.achievedMargin,
          })}`
        );

        await admin
          .from("user_automations")
          .update({ last_run_at: new Date().toISOString(), next_run_at: advancedNextRunAt })
          .eq("id", automation.id);
        automationsCompleted++;
        await sendScheduledRunCompleteEmail({
          userId: user.id,
          email: user.email ?? "",
          stepText: automation.description,
          succeeded: true,
          detail: result.outputSummary,
        });
        } finally {
          // Release the claim regardless of outcome — every exit path
          // above (early `continue` or the success fall-through) still
          // runs this. Best-effort: if this update itself fails, the
          // claim still self-expires after 10 minutes via the
          // staleClaimCutoff check above.
          const { error: releaseAutomationClaimError } = await admin
            .from("user_automations")
            .update({ processing_started_at: null })
            .eq("id", automation.id);
          if (releaseAutomationClaimError) {
            logApiError("/api/cron/scheduled-runs", releaseAutomationClaimError, {
              stage: "release_automation_claim",
              automationId: automation.id,
            });
          }
        }
      }
    }

    // Phase 3 — "Stuck work" detection. Website Builder is the only V2
    // feature with a genuine background-job architecture (pending ->
    // processing -> completed/failed, running independently of whether
    // anyone is watching) that can actually get stuck: Mission Control
    // steps only ever change state synchronously from a user click
    // (never "stuck" — there's no background job to lose), and
    // Automations always advance next_run_at regardless of outcome (see
    // Phase 2 above), so a failed run reschedules itself rather than
    // getting stuck. A row still pending/processing after 24h is almost
    // certainly dead (the serverless function that was running it got
    // killed without ever reaching a terminal status) — email the owner
    // once (stuck_notified_at guards against re-notifying on every
    // subsequent daily run for the same stuck row).
    let stuckNotified = 0;
    const stuckCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: stuckWebsites, error: stuckWebsitesError } = await admin
      .from("user_websites")
      .select("id, user_id, name")
      .in("status", ["pending", "processing"])
      .lt("created_at", stuckCutoff)
      .is("stuck_notified_at", null);

    if (stuckWebsitesError) {
      logApiError("/api/cron/scheduled-runs", stuckWebsitesError, { stage: "load_stuck_websites" });
    } else {
      for (const website of stuckWebsites ?? []) {
        // THE MARKER IS CLAIMED BEFORE THE EMAIL IS SENT, and a marker
        // that does not land skips the email entirely.
        //
        // stuck_notified_at exists for exactly one purpose — the query
        // above filters on `is null`, so this column is the only thing
        // between one notification and one every single day. The write
        // used to run AFTER the send and its result was never read, so
        // the one failure mode the column was created to prevent was the
        // one nothing checked: a user whose generation is stuck gets the
        // same email daily, forever, and the more of them arrive the less
        // any of them is read.
        //
        // Claiming first can lose a notification (marked, then the send
        // fails). That is the better direction: sendStuckGenerationEmail
        // is itself best-effort and logs its own failures, and one
        // missed courtesy email beats an unbounded daily repeat.
        const { error: markError } = await admin
          .from("user_websites")
          .update({ stuck_notified_at: new Date().toISOString() })
          .eq("id", website.id)
          .is("stuck_notified_at", null);
        if (markError) {
          logApiError("/api/cron/scheduled-runs", markError, {
            stage: "mark_stuck_notified",
            websiteId: website.id,
          });
          continue;
        }
        const { data: ownerAuth } = await admin.auth.admin.getUserById(website.user_id);
        const ownerEmail = ownerAuth?.user?.email;
        if (ownerEmail) {
          await sendStuckGenerationEmail({ email: ownerEmail, userId: website.user_id, websiteName: website.name });
        }
        stuckNotified++;
      }
    }

    // Housekeeping — rate_limit_log has no foreign key to auth.users
    // (identifier is a generic text field: sometimes an IP, sometimes a
    // user id, see lib/rate-limit.ts and api/auth/login/route.ts), so it
    // can never be cleaned up via ON DELETE CASCADE the way every other
    // user-scoped table is. A row referencing a since-deleted user's id
    // would otherwise sit in this table indefinitely — harmless (no real
    // PII, just a scope+identifier+timestamp) but genuinely orphaned, and
    // the table itself would grow unbounded regardless. Every rate-limit
    // window this app uses is well under an hour, so a 24h retention
    // window is always safe to delete past.
    const rateLimitCleanupCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { error: rateLimitCleanupError } = await admin
      .from("rate_limit_log")
      .delete()
      .lt("created_at", rateLimitCleanupCutoff);
    if (rateLimitCleanupError) {
      logApiError("/api/cron/scheduled-runs", rateLimitCleanupError, { stage: "cleanup_rate_limit_log" });
    }

    // Housekeeping — iowork pairings, for the same reason one line up and
    // on a much shorter clock. A pairing is good for ten minutes
    // (PAIRING_TTL_MINUTES, src/lib/iowork/pairing.ts) and most are never
    // completed at all: the person starts the app, does not type the code,
    // and the row is dead but still holding its code in a unique index.
    // An hour is far past any live pairing, so deleting past it can never
    // take one somebody is still using, and it is what makes
    // iowork_pairings honest as a NON_PERSONAL_TABLES entry — nothing in
    // it survives long enough to be anybody's data to export or erase.
    const ioworkPairingCutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { error: ioworkPairingError } = await admin
      .from("iowork_pairings")
      .delete()
      .lt("created_at", ioworkPairingCutoff);
    if (ioworkPairingError) {
      logApiError("/api/cron/scheduled-runs", ioworkPairingError, { stage: "cleanup_iowork_pairings" });
    }

    // Housekeeping — Telegram pairings, the same rule for the same reason
    // (the owner's directive 24, κομμάτι 1). Ten minutes of life
    // (TELEGRAM_PAIRING_TTL_MINUTES, src/lib/telegram/pairing.ts) and most
    // are abandoned: the person presses Connect, never opens Telegram, and
    // a dead row keeps holding its code in a unique index. This delete is
    // what makes telegram_pairings honest as a NON_PERSONAL_TABLES entry
    // in src/lib/gdpr/user-data-registry.ts — that entry's whole argument
    // is "nothing here survives long enough to be anybody's data", and
    // without this line the argument would be false.
    const telegramPairingCutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { error: telegramPairingError } = await admin
      .from("telegram_pairings")
      .delete()
      .lt("created_at", telegramPairingCutoff);
    if (telegramPairingError) {
      logApiError("/api/cron/scheduled-runs", telegramPairingError, { stage: "cleanup_telegram_pairings" });
    }
    // What the bot has answered, and the buttons it showed (src/lib/telegram/talk.ts): Telegram sends
    // again for a day at most, and a press counts for a day. The same argument holds telegram_asks out
    // of the export. Before 20270106000000_telegram_talk.sql is run there is nothing to sweep.
    for (const table of ["telegram_seen", "telegram_asks"] as const) {
      const { error: sweepError } = await admin.from(table).delete().lt("created_at", new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString());
      if (sweepError && sweepError.code !== "42P01" && sweepError.code !== "PGRST205") logApiError("/api/cron/scheduled-runs", sweepError, { stage: `cleanup_${table}` });
    }

    // Housekeeping — the integrations audit trail.
    //
    // integration_sync_log records every read the AI makes of a user's
    // mail, files or Slack, and it is append-only by nature. 90 days is
    // long enough to answer "what did it look at last quarter" and short
    // enough that the table stays small.
    //
    // Wired HERE, in the same commit as the function, on purpose: this
    // repo has already shipped a maintenance function documented as
    // "called by the daily cron" that had zero callers
    // (releaseExpiredReservations, below), and section 4 of
    // scripts/tests/security-posture.test.mjs exists because of it.
    // Documentation is not wiring.
    let syncLogRowsPruned = 0;
    try {
      const { data: pruned, error: pruneError } = await admin.rpc("prune_integration_sync_log");
      if (pruneError) {
        logApiError("/api/cron/scheduled-runs", pruneError, { stage: "prune_integration_sync_log" });
      } else {
        syncLogRowsPruned = Number(pruned ?? 0);
      }
    } catch (err) {
      // Never let housekeeping fail the cron: real, billable work has
      // already happened above by this point.
      logApiError("/api/cron/scheduled-runs", err, { stage: "prune_integration_sync_log" });
    }

    // Phase 3 — sweep abandoned credit holds.
    //
    // DEFECT this fixes (found in the V1+V2 audit): releaseExpiredReservations
    // was documented in BOTH lib/billing/reservations.ts and the SQL function
    // itself as "called by the daily cron" — and had ZERO callers anywhere in
    // the repo. Nothing swept, ever.
    //
    // It is not a lockout (reserve_credits already ignores holds whose
    // expires_at has passed, so no user ever lost access to their balance),
    // which is why it went unnoticed. What it does mean is that
    // credit_reservations accumulates 'active' rows forever, and every single
    // reserve makes a sum() over that growing set — a slow, permanent
    // degradation on the hottest path in the billing system, plus a status
    // column that lies to anything reading it.
    let expiredReservationsSwept = 0;
    try {
      expiredReservationsSwept = await releaseExpiredReservations();
    } catch (err) {
      // Never let housekeeping fail the cron: the scheduled runs and
      // automations above have already done real, billable work by now.
      logApiError("/api/cron/scheduled-runs", err, { stage: "sweep_reservations" });
    }

    return NextResponse.json({
      ok: true,
      completed,
      failed,
      deferred,
      unclosed,
      automationsCompleted,
      automationsFailed,
      stuckNotified,
      expiredReservationsSwept,
      syncLogRowsPruned,
    });
  } catch (err) {
    logApiError("/api/cron/scheduled-runs", err);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  } finally {
    const pushed = await pushes.settle(PUSH_SETTLE_MS);
    if (pushed.abandoned > 0) {
      logApiError("/api/cron/scheduled-runs", new Error(`${pushed.abandoned} push(es) still in flight at the deadline`), { stage: "push" });
    }
  }
}
