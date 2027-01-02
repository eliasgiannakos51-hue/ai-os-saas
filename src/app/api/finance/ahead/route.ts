import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import { localNow } from "@/lib/business/profile";
import { aheadOf, type Dated } from "@/lib/finance/next-months";

export const dynamic = "force-dynamic";

const PAGE = 1_000, MOST_PAGES = 20;

/** THE NEXT THREE MONTHS (lib/finance/next-months.ts), behind "next-months": worked out from the person's own entries of the last two years and a little, by arithmetic. No model, no charge, and nothing is kept. */
export async function GET(request: Request) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("next-months", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "finance_ahead", identifier: user.id, maxAttempts: 240, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const asked = new URL(request.url).searchParams.get("zone"), zone = asked && isValidTimeZone(asked) ? asked : "Europe/Athens", day = (iso: string) => localNow(new Date(iso), zone).date;
    const since = new Date(Date.now() - 26 * 31 * 86_400_000).toISOString(), entries: Dated[] = [];
    // EVERY ONE OF THEM: a month that is missing half its entries would be read as a fall.
    for (let page = 0; page < MOST_PAGES; page++) {
      const { data, error } = await supabase.from("finance_entries").select("type, amount, occurred_at, created_at").eq("user_id", user.id).or(`occurred_at.gte.${since},and(occurred_at.is.null,created_at.gte.${since})`).order("id", { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) throw error;
      for (const r of data ?? []) { const amount = Math.abs(Number(r.amount)); if ((r.type === "income" || r.type === "expense") && Number.isFinite(amount)) entries.push({ day: day(String(r.occurred_at ?? r.created_at)), type: r.type, amount }); }
      if ((data ?? []).length < PAGE) return NextResponse.json({ ok: true, ahead: aheadOf(entries, day(new Date().toISOString())) });
    }
    return NextResponse.json({ ok: false, code: "too_many" }, { status: 422 });
  } catch (err) {
    logApiError("/api/finance/ahead", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
