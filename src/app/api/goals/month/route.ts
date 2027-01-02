import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import { localNow } from "@/lib/business/profile";
import { isMonth } from "@/lib/goals/dates";
import { monthFor } from "@/lib/goals/load-month";

export const dynamic = "force-dynamic";

/** THE CALENDAR ON GOALS (lib/goals/load-month.ts), behind "goal-dates". GET ?month&zone. Looks only: no model, no charge. */
export async function GET(request: Request) {
  const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  if (!(await isFeatureOn("goal-dates", user))) return no("not_enabled", 404);
  const { allowed } = await checkRateLimit({ scope: "goals_month", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  const q = new URL(request.url).searchParams, asked = q.get("zone") ?? "", zone = isValidTimeZone(asked) ? asked : "Europe/Athens", today = localNow(new Date(), zone).date, month = q.get("month") || today.slice(0, 7);
  if (!isMonth(month)) return no("invalid", 400);
  try {
    return NextResponse.json({ ok: true, month, today, items: await monthFor(supabase, user.id, month, zone) });
  } catch (err) {
    logApiError("/api/goals/month", err, { userId: user.id });
    return no("failed", 500);
  }
}
