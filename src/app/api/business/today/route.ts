import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isMissingColumn } from "@/lib/assistant/missing-table";
import { localNow, priceText } from "@/lib/business/profile";
import { readFrom, weekOf } from "@/lib/business/today";
import { emailTranslator } from "@/lib/email/email-locale";
import { learnedFrom, toEntry, type Entry, type Row } from "@/lib/finance/month";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { morningFacts } from "@/lib/morning/collect";
import { daysBack, noteLines, readZone, startOf } from "@/lib/morning/note";
import { checkRateLimit } from "@/lib/rate-limit";
import { SUPPORTED_LOCALES } from "@/i18n/constants";

export const dynamic = "force-dynamic";

/** THE DAY OF THE BUSINESS (docs/QUEUE.md FS47.5; lib/business/today.ts), behind "business-today": what today has, what waits for an answer, and this week beside the one before. GET ?zone&locale. Read through the person's own client, by rule; no model, no charge, nothing kept. */
export async function GET(request: Request) {
  const supabase = await createClient(), q = new URL(request.url).searchParams, timezone = readZone(q.get("zone"));
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("business-today", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "business_today", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const locale = SUPPORTED_LOCALES.find((l) => l === q.get("locale")) ?? "en", t = emailTranslator(locale), now = new Date(), { date } = localNow(now, timezone), from = startOf(readFrom(date), timezone), to = startOf(daysBack(date, -1), timezone);
    const say = (key: string, values?: Record<string, string | number>) => { const at = key.startsWith("names.") ? `business.day.${key}` : `morning.note.${key}`; return typeof values?.count === "number" ? t.n(at, values.count, values) : t(at, values); };
    const [facts, { data, error }, said] = await Promise.all([
      morningFacts(supabase, user.id, { now, timezone, locale, say }),
      supabase.from("finance_entries").select("*").eq("user_id", user.id).or(`and(occurred_at.gte.${from},occurred_at.lt.${to}),and(occurred_at.is.null,import_id.is.null,created_at.gte.${from},created_at.lt.${to})`).limit(5_000),
      supabase.from("finance_entries").select("description, type, category").eq("user_id", user.id).not("category", "is", null).is("source_ref", null).order("updated_at", { ascending: false }).limit(1_000),
    ]);
    if (error) throw error;
    if (said.error && !isMissingColumn(said.error)) throw said.error;
    const learned = learnedFrom((said.data ?? []) as Row[]), entries = ((data ?? []) as Row[]).flatMap((r): Entry[] => { const e = toEntry(r, learned, (iso) => localNow(new Date(iso), timezone).date); return e ? [e] : []; });
    // Yesterday's money and Monday's week are the morning's; here the week itself stands under them.
    const lines = noteLines({ ...facts, money: null, week: null, made: null }, say, (n) => priceText(n, "EUR", locale));
    return NextResponse.json({ ok: true, date, lines, week: weekOf(entries, date) });
  } catch (err) {
    logApiError("/api/business/today", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
