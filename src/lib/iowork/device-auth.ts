import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { hashSecret, isDeviceIdle } from "@/lib/iowork/pairing";
import { bearerToken } from "@/lib/iowork/commands";

export type AuthedDevice = { id: string; user_id: string; label: string; platform: string };

/**
 * WHICH COMPUTER IS CALLING. The device token minted once by
 * src/app/api/iowork/pair/token/route.ts, sent as `Authorization: Bearer`,
 * looked up by its SHA-256 (same reasoning as the claim secret there).
 *
 * Plan §3: "expires by itself after 30 days without use" — a token past
 * that is deleted on the spot and the computer has to pair again. A token
 * that is used moves last_seen_at, which is what the device list shows.
 */
export async function authenticateDevice(admin: ReturnType<typeof createAdminClient>, request: Request): Promise<AuthedDevice | null> {
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return null;
  const { data } = await admin
    .from("iowork_devices")
    .select("id, user_id, label, platform, last_seen_at")
    .eq("token_hash", hashSecret(token))
    .maybeSingle();
  const row = data as (AuthedDevice & { last_seen_at: string }) | null;
  if (!row) return null;
  if (isDeviceIdle(row.last_seen_at)) {
    await admin.from("iowork_devices").delete().eq("id", row.id);
    return null;
  }
  await admin.from("iowork_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", row.id);
  return { id: row.id, user_id: row.user_id, label: row.label, platform: row.platform };
}
