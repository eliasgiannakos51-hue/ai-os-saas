import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import { todayFor } from "@/lib/goals/load-today";
import { stepDone } from "@/lib/goals/today";
import { updateMissionPlanSteps } from "@/lib/mission-plan-steps";

export const dynamic = "force-dynamic";

/**
 * TODAY (lib/goals/today.ts), behind "goals-today". GET ?zone: what the day has. PATCH { kind, id, part, what, done }:
 * done, or not done after all, in the table it came from, and through the person's own client. A goal's
 * step is ticked only while it still says what was on the screen. No model, no charge.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function asked() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  return (await isFeatureOn("goals-today", user)) ? { supabase, userId: user.id } : no("not_enabled", 404);
}

export async function GET(request: Request) {
  const a = await asked(), zone = new URL(request.url).searchParams.get("zone") ?? "";
  if (a instanceof NextResponse) return a;
  return NextResponse.json({ ok: true, ...(await todayFor(a.supabase, a.userId, isValidTimeZone(zone) ? zone : "Europe/Athens")) });
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => null)) as { kind?: unknown; id?: unknown; part?: unknown; what?: unknown; done?: unknown } | null;
  if (typeof body?.id !== "string" || !ID.test(body.id) || typeof body.done !== "boolean") return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const a = await asked();
  if (a instanceof NextResponse) return a;
  const { allowed } = await checkRateLimit({ scope: "goals_today", identifier: a.userId, maxAttempts: 240, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  const { id, done } = body, now = new Date().toISOString();
  try {
    if (body.kind === "step") {
      const part = Number(body.part), { data: goal, error } = await a.supabase.from("ai_missions").select("id, plan_steps").eq("id", id).eq("user_id", a.userId).maybeSingle();
      if (error) throw error;
      if (!goal || !Number.isInteger(part)) return no("not_found", 404);
      let changed = false;
      const result = await updateMissionPlanSteps(a.supabase, id, ({ planSteps, status }) => {
        const next = planSteps.steps[part]?.text?.trim() === body.what ? stepDone(planSteps, status, part, done) : null;
        changed = next !== null;
        return next ? { planSteps: next.planSteps, extraFields: { status: next.status } } : { planSteps };
      });
      if (!result.ok) return result.conflict ? no("changed", 409) : no("failed", 500);
      return changed ? NextResponse.json({ ok: true }) : no("changed", 409);
    }
    const write = body.kind === "task" ? a.supabase.from("assistant_tasks").update({ done, done_at: done ? now : null })
      : body.kind === "meeting" ? a.supabase.from("meeting_actions").update({ done })
        // A contact is not «done»: the reminder is, and where they stand is said in Sales.
        : body.kind === "contact" && done ? a.supabase.from("leads").update({ remind_at: null, reminded_at: now }) : null;
    if (!write) return no("invalid", 400);
    const { data, error } = await write.eq("id", id).eq("user_id", a.userId).select("id");
    if (error) throw error;
    return data?.length ? NextResponse.json({ ok: true }) : no("not_found", 404);
  } catch (err) {
    logApiError("/api/goals/today", err, { userId: a.userId });
    return no("failed", 500);
  }
}
