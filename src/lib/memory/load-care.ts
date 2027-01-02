import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SCHEMA_MISSING } from "@/lib/health/classify";
import { logApiError } from "@/lib/log-error";
import type { TellingSurface } from "@/lib/memory/settle";

/** What the Memory page says beside each line (docs/QUEUE.md 1.2; the switch "memory-care"). `ready` is false before the migration: the page is then the page that it was. */
export type PastLine = { id: string; text: string; asideAt: string; /** What took its place, while that is there. */ by: string | null };
export type Care = { ready: boolean; past: PastLine[]; told: Record<string, TellingSurface[]> };

export async function loadCare(supabase: SupabaseClient, userId: string): Promise<Care> {
  const none: Care = { ready: false, past: [], told: {} };
  const [past, uses] = await Promise.all([
    supabase.from("chat_memory_past").select("id, memory_text, put_aside_at, replaced_by").eq("user_id", userId).order("put_aside_at", { ascending: false }).limit(50),
    supabase.from("chat_memory_uses").select("memory_id, surface, last_used_at").eq("user_id", userId).order("last_used_at", { ascending: false }).limit(2_000),
  ]);
  const wrong = past.error ?? uses.error;
  if (wrong) {
    if (!SCHEMA_MISSING.has(String(wrong.code))) logApiError("memory:loadCare", wrong, { userId });
    return none;
  }
  const newer = [...new Set((past.data ?? []).map((r) => r.replaced_by).filter((v): v is string => typeof v === "string"))], texts = new Map<string, string>();
  if (newer.length > 0) for (const r of (await supabase.from("chat_memory").select("id, memory_text").eq("user_id", userId).in("id", newer)).data ?? []) texts.set(String(r.id), String(r.memory_text ?? ""));
  const told: Care["told"] = {};
  for (const u of uses.data ?? []) (told[String(u.memory_id)] ??= []).push(u.surface as TellingSurface);
  return { ready: true, told, past: (past.data ?? []).map((r) => ({ id: String(r.id), text: String(r.memory_text ?? ""), asideAt: String(r.put_aside_at), by: texts.get(String(r.replaced_by)) ?? null })) };
}
