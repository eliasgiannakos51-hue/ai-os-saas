import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkCronAuth } from "@/lib/cron-auth";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { readCommand } from "@/lib/iowork/commands";
import { nextRun } from "@/lib/iowork/schedule";
import { suspendedIn, suspendedUserIds } from "@/lib/auth/suspended-accounts";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60; // @function-limit 60

const BATCH = 100;

/**
 * RUN THE IOWORK SCHEDULES THAT ARE DUE (2026-12-18). Every 15 minutes
 * (vercel.json): each enabled iowork_schedules row whose next_run_at has
 * come becomes a NEW iowork_commands row for the same computer — exactly
 * what pressing Confirm in IOWork stores (api/iowork/commands) — and its
 * next_run_at moves on (lib/iowork/schedule.ts). The steps are checked
 * again first (readCommand), the account must still have IOWork, and the
 * computer checks every step once more, as always. A computer that is
 * asleep at that moment lets the command expire, like any other.
 *
 * Nothing is charged here: a step that costs (research, a made file) is
 * charged by its own route when the computer runs it.
 *
 * Auth: CRON_SECRET, fail-closed, same as every other cron route.
 */
export async function GET(request: Request) {
  const auth = checkCronAuth(request);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });

  try {
    const admin = createAdminClient();
    const now = new Date();
    // A SUSPENDED ACCOUNT'S WORK DOES NOT RUN (lib/auth/suspended-accounts.ts).
    // Excluded in the query, not after it.
    const suspended = await suspendedUserIds(admin, "/api/cron/iowork-schedules");
    const { data, error } = await admin
      .from("iowork_schedules")
      .select("id, user_id, device_id, kind, args, days, at_minute, time_zone, next_run_at")
      .eq("enabled", true)
      .lte("next_run_at", now.toISOString())
      .not("user_id", "in", suspendedIn(suspended))
      .order("next_run_at", { ascending: true })
      .limit(BATCH);
    if (error) {
      logApiError("/api/cron/iowork-schedules", error, { stage: "select" });
      return NextResponse.json({ ok: false, error: "select_failed" }, { status: 500 });
    }
    let started = 0;
    for (const row of data ?? []) {
      const next = nextRun(row.days as number[], row.at_minute as number, row.time_zone as string, now);
      // Moved on FIRST, so a slow or failed insert never runs the same slot twice.
      const { data: claimed } = await admin
        .from("iowork_schedules")
        .update({ next_run_at: next.toISOString(), last_run_at: now.toISOString() })
        .eq("id", row.id)
        .eq("user_id", row.user_id)
        .eq("next_run_at", row.next_run_at)
        .select("id");
      if (!claimed || claimed.length === 0) continue;
      const command = readCommand(row.kind, row.args);
      const { data: account } = await admin.auth.admin.getUserById(row.user_id as string);
      if (!command || !account?.user || !(await isFeatureOn("iowork-tool", account.user))) {
        await admin.from("iowork_schedules").update({ enabled: false }).eq("id", row.id).eq("user_id", row.user_id);
        continue;
      }
      const { error: insertError } = await admin
        .from("iowork_commands")
        .insert({ user_id: row.user_id, device_id: row.device_id, kind: command.kind, args: command.args, summary: `⏰ ${command.summary}`.slice(0, 500) });
      if (insertError) logApiError("/api/cron/iowork-schedules", insertError, { stage: "insert", schedule: row.id });
      else started++;
    }
    return NextResponse.json({ ok: true, due: data?.length ?? 0, started });
  } catch (err) {
    logApiError("/api/cron/iowork-schedules", err);
    return NextResponse.json({ ok: false, error: "failed" }, { status: 500 });
  }
}
