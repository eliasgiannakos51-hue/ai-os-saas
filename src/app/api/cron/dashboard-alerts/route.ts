import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkCronAuth } from "@/lib/cron-auth";
import { logApiError } from "@/lib/log-error";
import { isMissingTable } from "@/lib/assistant/missing-table";
import { suspendedIn, suspendedUserIds } from "@/lib/auth/suspended-accounts";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";
import { isFeatureOn } from "@/lib/flags/flags";
import { createNotification } from "@/lib/notifications/store";
import { createPushBatch } from "@/lib/push/delivery";
import { sendPushToUser } from "@/lib/push/web-push";
import { checkAlert } from "@/lib/dashboards/source";
import { numberNow } from "@/lib/dashboards/watched";
import type { liveTable } from "@/lib/dashboards/live";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 300; // @function-limit 300

const MOST_ROWS = 1_000, STOP_MS = 240_000, PUSH_SETTLE_MS = 20_000;
type Alert = { id: string; user_id: string; canvas_id: string; tile_id: string; above: boolean; limit_value: number | string; timezone: string; passed: boolean; told_at: string | null };

/**
 * THE NUMBERS THAT ARE WATCHED, EVERY QUARTER OF AN HOUR (docs/QUEUE.md DB49.4): each is worked out again from
 * data read now (lib/dashboards/watched.ts), and when it has gone past its limit since the last time,
 * its person is told once, in the bell and by push. What one run has no time for comes first in the next.
 *
 * Auth: CRON_SECRET, fail-closed. No model, no charge.
 */
export async function GET(request: Request) {
  const auth = checkCronAuth(request);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  const started = Date.now();
  try {
    const admin = createAdminClient();
    const suspended = await suspendedUserIds(admin, "/api/cron/dashboard-alerts");
    const { data, error } = await admin.from("dashboard_alerts").select("id, user_id, canvas_id, tile_id, above, limit_value, timezone, passed, told_at").not("user_id", "in", suspendedIn(suspended)).order("checked_at", { ascending: true, nullsFirst: true }).limit(MOST_ROWS);
    if (isMissingTable(error)) return NextResponse.json({ ok: true, code: "not_ready", checked: 0, told: 0 });
    if (error) throw error;
    const pushes = createPushBatch();
    const may = new Map<string, boolean>(), read = new Map<string, Awaited<ReturnType<typeof liveTable>>>();
    let checked = 0, told = 0;
    for (const a of (data ?? []) as Alert[]) {
      if (Date.now() - started > STOP_MS) break;
      try {
        if (!may.has(a.user_id)) {
          const { data: who } = await admin.auth.admin.getUserById(a.user_id);
          may.set(a.user_id, Boolean(who?.user) && (await isFeatureOn("dashboard-live", who!.user as User)));
        }
        const now = may.get(a.user_id) ? await numberNow(admin, a.user_id, a.canvas_id, a.tile_id, a.timezone, read) : null, at = new Date().toISOString();
        // A number that was taken off the dashboard is looked at, and nobody is told.
        if (!now) { await admin.from("dashboard_alerts").update({ checked_at: at }).eq("id", a.id); continue; }
        checked++;
        const limit = Number(a.limit_value), { passed, tell } = checkAlert(a, now.value, a.above, limit, Date.now());
        // Marked before it is told, and only if nobody else marked it: two runs at once tell once.
        const { data: mine, error: marked } = await admin.from("dashboard_alerts").update({ passed, last_value: now.value, checked_at: at, ...(tell ? { told_at: at } : {}) }).eq("id", a.id).eq("passed", a.passed).select("id").maybeSingle();
        if (marked) throw marked;
        if (!tell || !mine) continue;
        const locale = await emailLocaleFor(a.user_id), t = emailTranslator(locale), number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
        const title = t(a.above ? "dashboardLive.told.above" : "dashboardLive.told.below", { what: now.tile.title || now.dashboard, limit: number.format(limit) }), body = t("dashboardLive.told.now", { value: number.format(now.value), name: now.dashboard }), url = `/dashboard/dashboards?record=${a.canvas_id}`;
        await createNotification({ userId: a.user_id, source: "dashboards", title, body, url });
        pushes.add(() => sendPushToUser(a.user_id, "mission_reminders", { title, body, url, tag: `dashboard-${a.id}` }));
        told++;
      } catch (err) {
        logApiError("/api/cron/dashboard-alerts", err, { userId: a.user_id });
      }
    }
    await pushes.settle(PUSH_SETTLE_MS);
    return NextResponse.json({ ok: true, checked, told });
  } catch (err) {
    logApiError("/api/cron/dashboard-alerts", err);
    return NextResponse.json({ ok: false, error: "failed" }, { status: 500 });
  }
}
