import { NextResponse } from "next/server";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import { isMissingTable } from "@/lib/assistant/missing-table";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { MOST_ALERTS, isPast } from "@/lib/dashboards/source";
import { numberNow } from "@/lib/dashboards/watched";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** A NUMBER THAT IS WATCHED (docs/QUEUE.md DB49.4), behind "dashboard-live". GET ?canvas; POST { canvas, tile, above, limit, zone }; DELETE { id }. Through the person's own client: RLS and the user's own number. Who tells: api/cron/dashboard-alerts. */
const UUID = /^[0-9a-f-]{36}$/i, no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
async function asked() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  return (await isFeatureOn("dashboard-live", user)) ? { supabase, userId: user.id } : no("not_enabled", 404);
}

export async function GET(request: Request) {
  const canvas = new URL(request.url).searchParams.get("canvas") ?? "", a = await asked();
  if (a instanceof NextResponse) return a;
  if (!UUID.test(canvas)) return no("invalid", 400);
  const { data, error } = await a.supabase.from("dashboard_alerts").select("id, tile_id, above, limit_value, passed").eq("user_id", a.userId).eq("canvas_id", canvas);
  if (isMissingTable(error)) return NextResponse.json({ ok: true, alerts: [] });
  if (error) { logApiError("/api/dashboards/alerts", error, { userId: a.userId }); return no("failed", 500); }
  return NextResponse.json({ ok: true, alerts: data ?? [] });
}

export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { canvas?: unknown; tile?: unknown; above?: unknown; limit?: unknown; zone?: unknown } | null;
  if (typeof b?.canvas !== "string" || !UUID.test(b.canvas) || typeof b.tile !== "string" || !b.tile || typeof b.above !== "boolean" || typeof b.limit !== "number" || !Number.isFinite(b.limit) || Math.abs(b.limit) > 1e12) return no("invalid", 400);
  const a = await asked(), zone = typeof b.zone === "string" && isValidTimeZone(b.zone) ? b.zone : "Europe/Athens";
  if (a instanceof NextResponse) return a;
  const { allowed } = await checkRateLimit({ scope: "dashboard_alerts", identifier: a.userId, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  try {
    const now = await numberNow(a.supabase, a.userId, b.canvas, b.tile, zone);
    if (!now) return no("not_found", 404);
    const { count, error: counted } = await a.supabase.from("dashboard_alerts").select("id", { count: "exact", head: true }).eq("user_id", a.userId);
    if (isMissingTable(counted)) return no("not_ready", 503);
    if (counted) throw counted;
    if ((count ?? 0) >= MOST_ALERTS) return no("too_many", 409);
    // What is past it already is not news: it is said on the screen, and told the next time it happens.
    const passed = isPast(now.value, b.above, b.limit);
    const { data, error } = await a.supabase.from("dashboard_alerts").upsert({ user_id: a.userId, canvas_id: b.canvas, tile_id: b.tile.slice(0, 40), above: b.above, limit_value: b.limit, timezone: zone, passed, last_value: now.value, checked_at: new Date().toISOString(), told_at: null }, { onConflict: "canvas_id,tile_id" }).select("id, tile_id, above, limit_value, passed").single();
    if (error) throw error;
    return NextResponse.json({ ok: true, alert: data });
  } catch (err) {
    logApiError("/api/dashboards/alerts", err, { userId: a.userId });
    return no("failed", 500);
  }
}

export async function DELETE(request: Request) {
  const b = (await request.json().catch(() => null)) as { id?: unknown } | null;
  if (typeof b?.id !== "string" || !UUID.test(b.id)) return no("invalid", 400);
  const a = await asked();
  if (a instanceof NextResponse) return a;
  const { error } = await a.supabase.from("dashboard_alerts").delete().eq("id", b.id).eq("user_id", a.userId);
  if (error) { logApiError("/api/dashboards/alerts", error, { userId: a.userId }); return no("failed", 500); }
  return NextResponse.json({ ok: true });
}
