import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { readCommand } from "@/lib/iowork/commands";
import { MAX_SCHEDULES, knownTimeZone, nextRun, readSchedule } from "@/lib/iowork/schedule";

export const dynamic = "force-dynamic";

/**
 * IOWORK WORK ON A SCHEDULE (2026-12-18, the owner's list «Αυτοματισμοί»:
 * «προγραμματισμένες εργασίες», «καθημερινές αναφορές»).
 *
 * POST makes a schedule FROM A COMMAND THE PERSON ALREADY CONFIRMED — the
 * steps are copied from their own iowork_commands row (read under RLS), so
 * a schedule can only ever repeat what they pressed Confirm on, on the
 * same computer. GET lists theirs; DELETE removes one (RLS delete policy).
 * The admin client writes the row because iowork_schedules has no insert
 * policy on purpose (supabase/migrations/20261218000000_iowork_schedules.sql).
 * Each run is stored by src/app/api/cron/iowork-schedules/route.ts.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const body = (await request.json().catch(() => ({}))) as { commandId?: unknown; days?: unknown; time?: unknown; timeZone?: unknown };
    const when = readSchedule(body.days, body.time);
    const tz = knownTimeZone(body.timeZone) ?? "Europe/Athens";
    if (typeof body.commandId !== "string" || !when) return NextResponse.json({ ok: false, code: "bad_schedule" }, { status: 400 });

    const { allowed } = await checkRateLimit({ scope: "iowork_schedule", identifier: user.id, maxAttempts: 30, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });

    // The person's own command, under RLS: another account's id is simply not found.
    const { data: command } = await supabase.from("iowork_commands").select("id, device_id, kind, args").eq("id", body.commandId).eq("user_id", user.id).maybeSingle();
    if (!command) return NextResponse.json({ ok: false, code: "no_command" }, { status: 404 });
    const checked = readCommand(command.kind, command.args);
    if (!checked) return NextResponse.json({ ok: false, code: "bad_command" }, { status: 400 });

    const { count } = await supabase.from("iowork_schedules").select("id", { count: "exact", head: true }).eq("user_id", user.id);
    if ((count ?? 0) >= MAX_SCHEDULES) return NextResponse.json({ ok: false, code: "too_many" }, { status: 409 });

    const admin = createAdminClient();
    const next = nextRun(when.days, when.atMinute, tz, new Date());
    const { data, error } = await admin
      .from("iowork_schedules")
      .insert({ user_id: user.id, device_id: command.device_id, kind: checked.kind, args: checked.args, summary: checked.summary, days: when.days, at_minute: when.atMinute, time_zone: tz, next_run_at: next.toISOString() })
      .select("id")
      .single();
    if (error || !data) {
      logApiError("/api/iowork/schedules", error, { stage: "insert" });
      const missing = error && (error.code === "PGRST205" || error.code === "42P01" || /does not exist|schema cache/i.test(error.message ?? ""));
      return NextResponse.json({ ok: false, code: missing ? "migration_missing" : "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, id: data.id, nextRunAt: next.toISOString() });
  } catch (err) {
    logApiError("/api/iowork/schedules", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });
    const { data, error } = await supabase
      .from("iowork_schedules")
      .select("id, summary, days, at_minute, time_zone, next_run_at, last_run_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(MAX_SCHEDULES);
    if (error) return NextResponse.json({ ok: true, schedules: [] });
    return NextResponse.json({ ok: true, schedules: data ?? [] });
  } catch (err) {
    logApiError("/api/iowork/schedules", err, { stage: "list" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    const { error } = await supabase.from("iowork_schedules").delete().eq("id", id).eq("user_id", user.id);
    if (error) return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/iowork/schedules", err, { stage: "delete" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
