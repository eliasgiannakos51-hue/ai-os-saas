import { NextResponse } from "next/server";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { liveTable } from "@/lib/dashboards/live";
import { readSource } from "@/lib/dashboards/source";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** A DASHBOARD'S DATA AS IT IS NOW (docs/QUEUE.md DB49.2), behind "dashboard-live": a saved sheet, Finances or Sales, read through the person's own client. GET ?kind&id&locale&zone. No model, no charge, nothing stored. */
export async function GET(request: Request) {
  const supabase = await createClient(), q = new URL(request.url).searchParams, zone = q.get("zone") ?? "";
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("dashboard-live", user)) || !(await isFeatureOn("dashboards-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const from = readSource({ kind: q.get("kind"), id: q.get("id"), locale: q.get("locale") });
  if (!from) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const { allowed } = await checkRateLimit({ scope: "dashboards_live", identifier: user.id, maxAttempts: 240, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const now = await liveTable(supabase, user.id, from, isValidTimeZone(zone) ? zone : "Europe/Athens");
    return now ? NextResponse.json({ ok: true, ...now, from }) : NextResponse.json({ ok: false, code: "nothing" }, { status: 404 });
  } catch (err) {
    logApiError("/api/dashboards/live", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
