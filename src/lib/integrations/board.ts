import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import type { ReadEvent } from "@/components/integrations/connect-board";

/**
 * WHAT THE APPROVED CONNECT SCREEN READS BESIDES THE CONNECTIONS THEMSELVES
 * (docs/design/approved/02-Connect.png).
 *
 * The switch is read here and not in the page: scripts/tests/google-calendar.test.mjs
 * forbids a switch in the page that could hide every connection from everybody.
 * This one hides none: off, the page draws the list of before.
 */
export async function connectStageOpen(user: Parameters<typeof isFeatureOn>[1]): Promise<boolean> {
  return isFeatureOn("connect-stage", user);
}

const MOST = 120;

/** The last reads of each connection, newest first: how many things and for what, never which ones (integration_sync_log). */
export async function recentReads(userId: string): Promise<Record<string, ReadEvent[]>> {
  const { data, error } = await createAdminClient().from("integration_sync_log").select("integration_id, synced_at, items_synced, status, source").eq("user_id", userId).order("synced_at", { ascending: false }).limit(MOST);
  if (error) {
    logApiError("integrations:reads", error, { userId });
    return {};
  }
  const out: Record<string, ReadEvent[]> = {};
  for (const r of data ?? []) (out[String(r.integration_id)] ??= []).push({ at: String(r.synced_at), items: Number(r.items_synced) || 0, ok: r.status === "success", source: String(r.source ?? "") });
  return out;
}
