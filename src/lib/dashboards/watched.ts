import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { localNow } from "@/lib/business/profile";
import { readContent, type DashboardContent } from "@/lib/canvases/saved";
import { liveTable } from "@/lib/dashboards/live";
import { computeTile, type Tile } from "@/lib/dashboards/spec";

/** A big number of a dashboard as it is now: worked out from data read again, never from what was stored with it. Null when the dashboard has no such number, or nothing to read again. */
export async function numberNow(db: SupabaseClient, userId: string, canvasId: string, tileId: string, timezone: string, read?: Map<string, Awaited<ReturnType<typeof liveTable>>>): Promise<{ value: number; tile: Tile; dashboard: string } | null> {
  const { data, error } = await db.from("user_canvases").select("title, content").eq("id", canvasId).eq("user_id", userId).eq("kind", "dashboard").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const c = readContent("dashboard", data.content) as DashboardContent, tile = c.dashboard.tiles.find((x) => x.id === tileId);
  if (!c.from || tile?.kind !== "number") return null;
  const key = `${userId}:${timezone}:${JSON.stringify(c.from)}`;
  const now = read?.has(key) ? read.get(key)! : await liveTable(db, userId, c.from, timezone);
  read?.set(key, now);
  // Nothing left to count is a number too: nothing.
  const made = now ? computeTile(tile, now.table, localNow(new Date(), timezone).date) : ({ kind: "value", value: 0 } as const);
  return made.kind === "value" ? { value: made.value, tile, dashboard: String(data.title ?? "") } : null;
}
