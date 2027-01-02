import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { runCompletion } from "@/lib/ai/providers/complete";
import { CLASSIFIER_MODEL } from "@/lib/ai-models";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { isFeatureOn } from "@/lib/flags/flags";
import { SCHEMA_MISSING } from "@/lib/health/classify";
import { logApiError } from "@/lib/log-error";
import { RIVALS_SYSTEM, readRivals, rivalsMessage, rivalsOf } from "@/lib/memory/care";
import { createAdminClient } from "@/lib/supabase/admin";

/** What the memory does with what it has just been told, and what it remembers of who read it (docs/QUEUE.md 1.2; the switch "memory-care"). Neither may fail the work that it goes with. */
export type TellingSurface = "chat" | "website" | "presentation" | "posts" | "coding" | "agent" | "document";

/**
 * THE OLDER LINES THAT THE NEW ONE REPLACED step aside (memory_put_aside): «μένει στην Αθήνα» once it is «μένει στην Πάτρα». The rules find which lines
 * speak of the same thing; only then is a small model asked, and what it costs goes with the message that taught the new line.
 */
export async function settleRivals(p: { supabase: SupabaseClient; userId: string; fresh: { id: string; text: string }; costs?: CostAccumulator }): Promise<number> {
  try {
    const { data } = await p.supabase.from("chat_memory").select("id, memory_text").eq("user_id", p.userId).order("last_seen_at", { ascending: false }).limit(200);
    const rivals = rivalsOf(p.fresh, (data ?? []).map((r) => ({ id: String(r.id), text: String(r.memory_text ?? "") })));
    if (rivals.length === 0) return 0;
    const outcome = await runCompletion({
      purpose: "classification",
      model: CLASSIFIER_MODEL,
      maxTokens: 40,
      system: [{ type: "text", text: RIVALS_SYSTEM }],
      messages: [{ role: "user", content: rivalsMessage(p.fresh.text, rivals) }],
    }, { userId: p.userId });
    if (!outcome.ok) return 0;
    p.costs?.record("other", outcome.usage, outcome.reportedModel || outcome.model);
    const gone = readRivals(outcome.text, rivals);
    if (gone.length === 0) return 0;
    const { data: moved, error } = await p.supabase.rpc("memory_put_aside", { p_old: gone.map((g) => g.id), p_new: p.fresh.id });
    if (error) throw error;
    return Number(moved ?? 0);
  } catch (err) {
    if (!SCHEMA_MISSING.has(String((err as { code?: unknown })?.code))) logApiError("memory:settleRivals", err, { userId: p.userId });
    return 0;
  }
}

/** Which lines a tool was told, for the person to see beside each. Before the migration there is nowhere to write it, and nothing is said. */
export async function tellMemories(user: User, ids: readonly (string | undefined | null)[], surface: TellingSurface): Promise<void> {
  const told = ids.filter((id): id is string => Boolean(id));
  if (told.length === 0) return;
  try {
    if (!(await isFeatureOn("memory-care", user))) return;
    const { error } = await createAdminClient().rpc("memory_told", { p_user: user.id, p_ids: told, p_surface: surface });
    if (error) throw error;
  } catch (err) {
    if (!SCHEMA_MISSING.has(String((err as { code?: unknown })?.code))) logApiError("memory:tellMemories", err, { userId: user.id, surface });
  }
}
