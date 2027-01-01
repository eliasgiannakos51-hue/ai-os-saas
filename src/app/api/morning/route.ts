import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { emailTranslator } from "@/lib/email/email-locale";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { readHour, readZone } from "@/lib/morning/note";
import { makeNote } from "@/lib/morning/send";

export const dynamic = "force-dynamic";

/**
 * «ΠΡΩΙΝΗ ΕΝΗΜΕΡΩΣΗ» IN SETTINGS (lib/morning/note.ts). GET: what was chosen, and with ?show=1 what this
 * morning's note says now. PUT { wanted, hour, timezone, telegram }. No model, no charge.
 */
export async function GET(request: Request) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("morning", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const q = new URL(request.url).searchParams;
  try {
    const [{ data, error }, { data: chat }] = await Promise.all([supabase.from("morning_notes").select("wanted, hour, timezone, telegram").eq("user_id", user.id).maybeSingle(), supabase.from("telegram_links").select("user_id").eq("user_id", user.id).maybeSingle()]);
    const ready = error?.code !== "42P01" && error?.code !== "PGRST205";
    if (error && ready) throw error;
    const wish = data ?? { wanted: false, hour: 8, timezone: null, telegram: false };
    if (q.get("show") !== "1") return NextResponse.json({ ok: true, ready, wish, hasTelegram: Boolean(chat) });
    const { allowed } = await checkRateLimit({ scope: "morning_show", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    const locale = (SUPPORTED_LOCALES as readonly (string | null)[]).includes(q.get("locale")) ? q.get("locale")! : "el";
    return NextResponse.json({ ok: true, lines: await makeNote(supabase, user.id, { now: new Date(), timezone: readZone(q.get("timezone") ?? wish.timezone), locale, t: emailTranslator(locale) }) });
  } catch (err) {
    logApiError("/api/morning", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("morning", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { wanted?: unknown; hour?: unknown; timezone?: unknown; telegram?: unknown } | null, hour = readHour(body?.hour);
  if (typeof body?.wanted !== "boolean" || hour === null || typeof body.telegram !== "boolean") return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const { allowed } = await checkRateLimit({ scope: "morning_wish", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const { error } = await supabase.from("morning_notes").upsert({ user_id: user.id, wanted: body.wanted, hour, timezone: readZone(body.timezone), telegram: body.telegram, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error?.code === "42P01" || error?.code === "PGRST205") return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
  if (error) { logApiError("/api/morning", error, { userId: user.id }); return NextResponse.json({ ok: false, code: "failed" }, { status: 500 }); }
  return NextResponse.json({ ok: true });
}
