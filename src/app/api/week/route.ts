import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isMissingColumn, isMissingTable } from "@/lib/assistant/missing-table";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { readZone } from "@/lib/morning/note";
import { checkRateLimit } from "@/lib/rate-limit";
import { readWeekHour, readWeekday } from "@/lib/week/note";
import { showWeek } from "@/lib/week/send";
import { SUPPORTED_LOCALES } from "@/i18n/constants";

export const dynamic = "force-dynamic";

/** «Η ΕΒΔΟΜΑΔΑ ΣΟΥ» IN SETTINGS (lib/week/note.ts), behind "week-note". GET: what was chosen, and with ?show=1 what it would say now. PUT { weekly, day, hour, timezone, telegram }. No model, no charge. */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
async function asked() {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  return (await isFeatureOn("week-note", user)) ? { supabase, userId: user.id } : no("not_enabled", 404);
}

export async function GET(request: Request) {
  const a = await asked(), q = new URL(request.url).searchParams;
  if (a instanceof NextResponse) return a;
  try {
    const [{ data, error }, { data: chat }] = await Promise.all([a.supabase.from("morning_notes").select("weekly, weekly_day, weekly_hour, timezone, telegram").eq("user_id", a.userId).maybeSingle(), a.supabase.from("telegram_links").select("user_id").eq("user_id", a.userId).maybeSingle()]);
    const ready = !isMissingTable(error) && !isMissingColumn(error);
    if (error && ready) throw error;
    const wish = data ?? { weekly: false, weekly_day: 1, weekly_hour: 9, timezone: null, telegram: false };
    if (q.get("show") !== "1") return NextResponse.json({ ok: true, ready, wish: { weekly: wish.weekly, day: wish.weekly_day, hour: wish.weekly_hour, telegram: wish.telegram }, hasTelegram: Boolean(chat) });
    const { allowed } = await checkRateLimit({ scope: "week_show", identifier: a.userId, maxAttempts: 60, windowMinutes: 60 });
    if (!allowed) return no("rate_limited", 429);
    const locale = SUPPORTED_LOCALES.find((l) => l === q.get("locale")) ?? "el";
    return NextResponse.json({ ok: true, ...(await showWeek(a.supabase, a.userId, { now: new Date(), timezone: readZone(q.get("timezone") ?? wish.timezone), locale })) });
  } catch (err) {
    logApiError("/api/week", err, { userId: a.userId });
    return no("failed", 500);
  }
}

export async function PUT(request: Request) {
  const body = (await request.json().catch(() => null)) as { weekly?: unknown; day?: unknown; hour?: unknown; timezone?: unknown; telegram?: unknown } | null, hour = readWeekHour(body?.hour), day = readWeekday(body?.day);
  if (typeof body?.weekly !== "boolean" || hour === null || day === null || typeof body.telegram !== "boolean") return no("invalid", 400);
  const a = await asked();
  if (a instanceof NextResponse) return a;
  const { allowed } = await checkRateLimit({ scope: "week_wish", identifier: a.userId, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  const { error } = await a.supabase.from("morning_notes").upsert({ user_id: a.userId, weekly: body.weekly, weekly_day: day, weekly_hour: hour, timezone: readZone(body.timezone), telegram: body.telegram, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (isMissingTable(error) || isMissingColumn(error)) return no("not_ready", 503);
  if (error) { logApiError("/api/week", error, { userId: a.userId }); return no("failed", 500); }
  return NextResponse.json({ ok: true });
}
