import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isMissingColumn, isMissingTable } from "@/lib/assistant/missing-table";
import { emailTranslator } from "@/lib/email/email-locale";
import { readEveningHour } from "@/lib/evening/note";
import { makeEvening } from "@/lib/evening/send";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { readZone } from "@/lib/morning/note";
import { checkRateLimit } from "@/lib/rate-limit";
import { SUPPORTED_LOCALES } from "@/i18n/constants";

export const dynamic = "force-dynamic";

/** «ΒΡΑΔΙΝΟΣ ΑΠΟΛΟΓΙΣΜΟΣ» IN SETTINGS (lib/evening/note.ts), behind "evening-note". GET: what was chosen, and with ?show=1 what this evening's would say now. PUT { evening, hour, timezone, telegram }. No model, no charge. */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
async function asked() {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  return (await isFeatureOn("evening-note", user)) ? { supabase, userId: user.id } : no("not_enabled", 404);
}

export async function GET(request: Request) {
  const a = await asked(), q = new URL(request.url).searchParams;
  if (a instanceof NextResponse) return a;
  try {
    const [{ data, error }, { data: chat }] = await Promise.all([a.supabase.from("morning_notes").select("evening, evening_hour, timezone, telegram").eq("user_id", a.userId).maybeSingle(), a.supabase.from("telegram_links").select("user_id").eq("user_id", a.userId).maybeSingle()]);
    const ready = !isMissingTable(error) && !isMissingColumn(error);
    if (error && ready) throw error;
    const wish = data ?? { evening: false, evening_hour: 20, timezone: null, telegram: false };
    if (q.get("show") !== "1") return NextResponse.json({ ok: true, ready, wish: { evening: wish.evening, hour: wish.evening_hour, telegram: wish.telegram }, hasTelegram: Boolean(chat) });
    const { allowed } = await checkRateLimit({ scope: "evening_show", identifier: a.userId, maxAttempts: 60, windowMinutes: 60 });
    if (!allowed) return no("rate_limited", 429);
    const locale = SUPPORTED_LOCALES.find((l) => l === q.get("locale")) ?? "el";
    return NextResponse.json({ ok: true, lines: await makeEvening(a.supabase, a.userId, { now: new Date(), timezone: readZone(q.get("timezone") ?? wish.timezone), locale, t: emailTranslator(locale) }) });
  } catch (err) {
    logApiError("/api/evening", err, { userId: a.userId });
    return no("failed", 500);
  }
}

export async function PUT(request: Request) {
  const body = (await request.json().catch(() => null)) as { evening?: unknown; hour?: unknown; timezone?: unknown; telegram?: unknown } | null, hour = readEveningHour(body?.hour);
  if (typeof body?.evening !== "boolean" || hour === null || typeof body.telegram !== "boolean") return no("invalid", 400);
  const a = await asked();
  if (a instanceof NextResponse) return a;
  const { allowed } = await checkRateLimit({ scope: "evening_wish", identifier: a.userId, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  const { error } = await a.supabase.from("morning_notes").upsert({ user_id: a.userId, evening: body.evening, evening_hour: hour, timezone: readZone(body.timezone), telegram: body.telegram, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (isMissingTable(error) || isMissingColumn(error)) return no("not_ready", 503);
  if (error) { logApiError("/api/evening", error, { userId: a.userId }); return no("failed", 500); }
  return NextResponse.json({ ok: true });
}
