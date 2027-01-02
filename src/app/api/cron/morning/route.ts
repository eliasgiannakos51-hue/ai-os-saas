import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkCronAuth } from "@/lib/cron-auth";
import { logApiError } from "@/lib/log-error";
import { suspendedIn, suspendedUserIds } from "@/lib/auth/suspended-accounts";
import { sendMorning, type Row, type Went } from "@/lib/morning/send";
import { sendEvening, type EveningRow } from "@/lib/evening/send";
import { sendWeek } from "@/lib/week/send";
import type { WeekRow } from "@/lib/week/note";
import { isMissingColumn } from "@/lib/assistant/missing-table";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 300; // @function-limit 300

/** Everybody who wants one, in pieces; and how many are made at once. */
const MOST_ROWS = 2_000, AT_ONCE = 8, STOP_MS = 240_000;

/** THE MORNING NOTES, EVERY QUARTER (lib/morning/send.ts): each goes once a day, at the hour its person chose in their own clock. What one run has no time for, the next one a quarter later takes. */
export async function GET(request: Request) {
  const auth = checkCronAuth(request);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  const started = Date.now(), now = new Date();
  try {
    const admin = createAdminClient();
    const suspended = await suspendedUserIds(admin, "/api/cron/morning");
    const { data, error } = await admin.from("morning_notes").select("user_id, wanted, hour, timezone, telegram, last_day").eq("wanted", true).not("user_id", "in", suspendedIn(suspended)).order("last_day", { ascending: true, nullsFirst: true }).limit(MOST_ROWS);
    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") return NextResponse.json({ ok: true, code: "not_ready", sent: 0 });
      throw error;
    }
    const rows = (data ?? []) as Row[], went: Record<Went | "failed", number> = { sent: 0, nothing: 0, not_due: 0, taken: 0, failed: 0 };
    let next = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (next < rows.length && Date.now() - started < STOP_MS) {
        const row = rows[next++];
        went[await sendMorning(row, now).catch((err): "failed" => { logApiError("/api/cron/morning", err, { userId: row.user_id }); return "failed"; })]++;
      }
    }));
    return NextResponse.json({ ok: true, ...went, evenings: await evenings(admin, suspended, now, started), weeks: await weeks(admin, suspended, now, started) });
  } catch (err) {
    logApiError("/api/cron/morning", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

/** And the evenings (lib/evening/send.ts), in the time that is left: before 20270118000000_evening_note.sql has been run there are none. */
async function evenings(admin: ReturnType<typeof createAdminClient>, suspended: Awaited<ReturnType<typeof suspendedUserIds>>, now: Date, started: number): Promise<number> {
  const { data, error } = await admin.from("morning_notes").select("user_id, evening, evening_hour, timezone, telegram, last_evening").eq("evening", true).not("user_id", "in", suspendedIn(suspended)).order("last_evening", { ascending: true, nullsFirst: true }).limit(MOST_ROWS);
  if (isMissingColumn(error)) return 0;
  if (error) throw error;
  const rows = (data ?? []) as EveningRow[];
  let next = 0, sent = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < rows.length && Date.now() - started < STOP_MS) {
      const row = rows[next++];
      if ((await sendEvening(row, now).catch((err) => { logApiError("/api/cron/morning", err, { userId: row.user_id, stage: "evening" }); return "failed" as const; })) === "sent") sent++;
    }
  }));
  return sent;
}

/** And the weeks (lib/week/send.ts), last: before 20270202000000_week_note.sql has been run there are none. Only those whose day it is somewhere on earth are read. */
async function weeks(admin: ReturnType<typeof createAdminClient>, suspended: Awaited<ReturnType<typeof suspendedUserIds>>, now: Date, started: number): Promise<number> {
  const today = now.getUTCDay();
  const { data, error } = await admin.from("morning_notes").select("user_id, weekly, weekly_day, weekly_hour, timezone, telegram, last_week, week_talk").eq("weekly", true).in("weekly_day", [(today + 6) % 7, today, (today + 1) % 7]).not("user_id", "in", suspendedIn(suspended)).order("last_week", { ascending: true, nullsFirst: true }).limit(MOST_ROWS);
  if (isMissingColumn(error)) return 0;
  if (error) throw error;
  const rows = (data ?? []) as WeekRow[];
  let next = 0, sent = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < rows.length && Date.now() - started < STOP_MS) {
      const row = rows[next++];
      if ((await sendWeek(row, now).catch((err) => { logApiError("/api/cron/morning", err, { userId: row.user_id, stage: "week" }); return "failed" as const; })) === "sent") sent++;
    }
  }));
  return sent;
}
