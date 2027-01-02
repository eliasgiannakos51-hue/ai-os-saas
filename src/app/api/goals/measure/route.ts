import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isUuid } from "@/lib/projects/project";
import { isMissingTable } from "@/lib/assistant/missing-table";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import { localNow } from "@/lib/business/profile";
import { readReadings, readWish, standingOf, toMeasure } from "@/lib/goals/measure";
import { countedFor } from "@/lib/goals/measure-store";

export const dynamic = "force-dynamic";

/**
 * THE NUMBER OF A GOAL (lib/goals/measure.ts), behind "goal-measure". GET ?goal: it, and where it stands. PUT: set, or set
 * anew with what was typed until now kept. PATCH { value }: what it is today. DELETE. No model, no charge.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
const failed = (err: unknown) => { logApiError("/api/goals/measure", err); return no("failed", 500); };
async function who(goal: unknown, zone: unknown) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  if (!(await isFeatureOn("goal-measure", user))) return no("not_enabled", 404);
  if (!isUuid(goal)) return no("invalid", 400);
  const { allowed } = await checkRateLimit({ scope: "goal_measure", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  return allowed ? { supabase, user, goal, today: localNow(new Date(), typeof zone === "string" && isValidTimeZone(zone) ? zone : "Europe/Athens").date } : no("rate_limited", 429);
}
async function shown(db: SupabaseClient, userId: string, goal: string, today: string) {
  const { data, error } = await db.from("goal_measures").select("*").eq("goal_id", goal).eq("user_id", userId).maybeSingle();
  // Before 20270201000000_goal_measures.sql has run: a goal is its steps.
  if (error && isMissingTable(error)) return NextResponse.json({ ok: true, ready: false, measure: null });
  if (error) throw error;
  if (!data) return NextResponse.json({ ok: true, ready: true, measure: null });
  const measure = toMeasure(data as Record<string, unknown>);
  return NextResponse.json({ ok: true, ready: true, measure, standing: standingOf(measure, today, await countedFor(db, userId, measure)) });
}

export async function GET(request: Request) {
  try {
    const q = new URL(request.url).searchParams, a = await who(q.get("goal"), q.get("zone"));
    return a instanceof NextResponse ? a : await shown(a.supabase, a.user.id, a.goal, a.today);
  } catch (err) { return failed(err); }
}

export async function PUT(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, a = await who(body?.goal, body?.zone);
    if (a instanceof NextResponse) return a;
    const wish = readWish(body, a.today);
    if (!wish) return no("invalid", 400);
    const { data: goal, error: goalError } = await a.supabase.from("ai_missions").select("id").eq("id", a.goal).eq("user_id", a.user.id).maybeSingle();
    if (goalError) throw goalError;
    if (!goal) return no("not_found", 404);
    const { error } = await a.supabase.from("goal_measures").upsert({ goal_id: a.goal, user_id: a.user.id, name: wish.name, source: wish.source, start_value: wish.start, target_value: wish.target, by_day: wish.by, updated_at: new Date().toISOString() }, { onConflict: "goal_id" });
    if (error) throw error;
    return await shown(a.supabase, a.user.id, a.goal, a.today);
  } catch (err) { return failed(err); }
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, a = await who(body?.goal, body?.zone);
    if (a instanceof NextResponse) return a;
    const one = readReadings([{ day: a.today, value: body?.value }]);
    if (one.length === 0) return no("invalid", 400);
    const { data, error } = await a.supabase.from("goal_measures").select("readings, source").eq("goal_id", a.goal).eq("user_id", a.user.id).maybeSingle();
    if (error) throw error;
    if (!data) return no("not_found", 404);
    // What is counted is not typed over.
    if (data.source !== "typed") return no("counted", 409);
    const { error: writeError } = await a.supabase.from("goal_measures").update({ readings: readReadings([...readReadings(data.readings), ...one]), updated_at: new Date().toISOString() }).eq("goal_id", a.goal).eq("user_id", a.user.id);
    if (writeError) throw writeError;
    return await shown(a.supabase, a.user.id, a.goal, a.today);
  } catch (err) { return failed(err); }
}

export async function DELETE(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, a = await who(body?.goal, null);
    if (a instanceof NextResponse) return a;
    const { error } = await a.supabase.from("goal_measures").delete().eq("goal_id", a.goal).eq("user_id", a.user.id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) { return failed(err); }
}
