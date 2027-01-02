import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { chargedStep } from "@/lib/billing/charged-step";
import { workSignal } from "@/lib/work/stop";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import { localNow } from "@/lib/business/profile";
import { rewriteMissionSteps } from "@/lib/mission-step-edits";
import { GOAL_MODEL, changesFrom } from "@/lib/goals/change";
import { MAX_WORDS, MOST_AHEAD, applyChanges, changeSystem, isDay, planWords, plusDays, readChanges, shift, spread } from "@/lib/goals/dates";
import type { MissionPlan } from "@/types/mission";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

/**
 * A GOAL'S DAYS, AND ITS PLAN CHANGED WITH WORDS (lib/goals/dates.ts), behind "goal-dates".
 *
 * PATCH { id, version, zone, until } deals the open steps until that day; { later: days } moves them all. By rule: no
 * model, no charge. POST { id, zone, words } asks a model which changes a sentence asks for, charged as spent, and
 * WRITES NOTHING: the screen shows them. PUT { id, version, zone, changes } makes the ones the person said yes to, over the plan
 * that they saw and over no other.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Body = { id?: unknown; version?: unknown; zone?: unknown; until?: unknown; later?: unknown; words?: unknown; changes?: unknown };

async function asked(request: Request, most: number) {
  const body = (await request.json().catch(() => null)) as Body | null, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  if (!(await isFeatureOn("goal-dates", user))) return no("not_enabled", 404);
  if (!body || typeof body.id !== "string" || !ID.test(body.id)) return no("invalid", 400);
  const { allowed } = await checkRateLimit({ scope: "goal_plan", identifier: user.id, maxAttempts: most, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  const { data, error } = await supabase.from("ai_missions").select("id, goal, plan_steps, plan_steps_version").eq("id", body.id).eq("user_id", user.id).maybeSingle();
  if (error) throw error;
  const plan = data?.plan_steps as MissionPlan | null | undefined;
  if (!data || !plan?.steps?.length) return no("not_found", 404);
  const zone = typeof body.zone === "string" && isValidTimeZone(body.zone) ? body.zone : "Europe/Athens";
  return { body, supabase, user, id: body.id, goal: String(data.goal), plan, version: Number(data.plan_steps_version) || 0, today: localNow(new Date(), zone).date };
}
/** The plan that is on the screen, written over the one it was read from. */
async function keep(a: { supabase: SupabaseClient; user: { id: string }; id: string; version: number }, next: MissionPlan, from: number[]) {
  const done = await rewriteMissionSteps(a.supabase, a.id, a.user.id, a.version, next, from);
  if (done.ok) return NextResponse.json({ ok: true });
  if (done.conflict) return no("changed", 409);
  throw done.error;
}
const failed = (err: unknown) => { logApiError("/api/goals/plan", err); return no("failed", 500); };

export async function PATCH(request: Request) {
  try {
    const a = await asked(request, 240);
    if (a instanceof NextResponse) return a;
    const { body, plan, today } = a, later = Number(body.later), same = plan.steps.map((_, i) => i);
    if (Number(body.version) !== a.version) return no("changed", 409);
    if (isDay(body.until) && body.until >= today && body.until <= plusDays(today, MOST_AHEAD)) return await keep(a, spread(plan, today, body.until), same);
    if (body.later !== undefined && Number.isInteger(later) && later !== 0 && Math.abs(later) <= 366) return await keep(a, shift(plan, later), same);
    return no("invalid", 400);
  } catch (err) { return failed(err); }
}

export async function POST(request: Request) {
  try {
    const a = await asked(request, 60);
    if (a instanceof NextResponse) return a;
    const words = typeof a.body.words === "string" ? a.body.words.trim().slice(0, MAX_WORDS) : "";
    if (words.length < 2) return no("invalid", 400);
    if (!anyProviderConfigured(process.env)) return no("not_configured", 503);
    const system = changeSystem(a.today), listed = planWords(a.goal, a.plan), signal = await workSignal(request, a.user);
    const step = await chargedStep({
      user: a.user, action: "goalChange", feature: "mission_change", model: GOAL_MODEL, route: "/api/goals/plan",
      inputChars: system.length + listed.length + words.length, fingerprint: JSON.stringify([a.id, a.version, words]), metadata: { goalId: a.id },
      run: (costs) => changesFrom({ system, plan: a.plan, listed, words, today: a.today, userId: a.user.id, signal, costs }),
    });
    if (!step.ok) return step.response;
    return NextResponse.json({ ok: true, version: a.version, changes: step.value, plan: applyChanges(a.plan, step.value).plan, creditsCharged: step.creditsCharged });
  } catch (err) { return failed(err); }
}

export async function PUT(request: Request) {
  try {
    const a = await asked(request, 240);
    if (a instanceof NextResponse) return a;
    if (Number(a.body.version) !== a.version) return no("changed", 409);
    const changes = readChanges(a.body.changes, a.plan, a.today, 0);
    if (!changes.length) return no("invalid", 400);
    const next = applyChanges(a.plan, changes);
    return await keep(a, next.plan, next.from);
  } catch (err) { return failed(err); }
}
