import { NextResponse } from "next/server";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import { isMissingColumn } from "@/lib/assistant/missing-table";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { MONTH, isCategory } from "@/lib/finance/month";
import { loadMonth } from "@/lib/finance/load-month";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** A MONTH OF THE BOOKS (lib/finance/month.ts), behind "finance-month". GET ?month&zone. PATCH { id, category }: what an entry is for, said by the person. No model, no charge. */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
async function asked() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  return (await isFeatureOn("finance-month", user)) ? { supabase, userId: user.id } : no("not_enabled", 404);
}

export async function GET(request: Request) {
  const a = await asked(), q = new URL(request.url).searchParams, month = q.get("month") ?? "", zone = q.get("zone") ?? "";
  if (a instanceof NextResponse) return a;
  if (!MONTH.test(month)) return no("invalid", 400);
  try {
    return NextResponse.json({ ok: true, ...(await loadMonth(a.supabase, a.userId, month, isValidTimeZone(zone) ? zone : "Europe/Athens")) });
  } catch (err) {
    logApiError("/api/finance/month", err, { userId: a.userId });
    return no("failed", 500);
  }
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => null)) as { id?: unknown; category?: unknown } | null;
  if (typeof body?.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const a = await asked();
  if (a instanceof NextResponse) return a;
  const { allowed } = await checkRateLimit({ scope: "finance_month", identifier: a.userId, maxAttempts: 300, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  const { data: entry, error } = await a.supabase.from("finance_entries").select("id, type").eq("id", body.id).eq("user_id", a.userId).maybeSingle();
  if (error) { logApiError("/api/finance/month", error, { userId: a.userId }); return no("failed", 500); }
  if (!entry) return no("not_found", 404);
  if (!isCategory(body.category, entry.type as "income" | "expense")) return no("invalid", 400);
  const { error: wrong } = await a.supabase.from("finance_entries").update({ category: body.category, updated_at: new Date().toISOString() }).eq("id", body.id).eq("user_id", a.userId);
  if (isMissingColumn(wrong)) return no("not_ready", 503);
  if (wrong) { logApiError("/api/finance/month", wrong, { userId: a.userId }); return no("failed", 500); }
  return NextResponse.json({ ok: true });
}
