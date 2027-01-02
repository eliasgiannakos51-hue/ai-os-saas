import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { SCHEMA_MISSING } from "@/lib/health/classify";
import { logApiError } from "@/lib/log-error";
import { KEPT_DAYS, MOST_ANSWER_CHARS } from "@/lib/ready/key";

/**
 * READY ANSWERS, EACH PERSON'S OWN (docs/QUEUE.md E.7; the switch "ready-answers"). Every query names the account. None of these may fail a message: before the
 * migration, or when the database does not answer, the question is asked as it always was.
 */
export type Ready = { id: string; answer: string; credits: number };
const quiet = (err: unknown, stage: string, userId?: string) => { if (!SCHEMA_MISSING.has(String((err as { code?: unknown })?.code))) logApiError(`ready:${stage}`, err, { userId }); };

export async function findReady(userId: string, key: string): Promise<Ready | null> {
  try {
    const { data, error } = await createAdminClient().from("ready_answers").select("id, answer, credits").eq("user_id", userId).eq("key", key).gt("expires_at", new Date().toISOString()).maybeSingle();
    if (error) throw error;
    return data ? { id: String(data.id), answer: String(data.answer), credits: Number(data.credits) } : null;
  } catch (err) { quiet(err, "find", userId); return null; }
}
/** In place of an older one for the same question. What has passed its days goes at the same time. */
export async function keepReady(p: { userId: string; key: string; messageId: string; answer: string; credits: number; costUsd: number }): Promise<void> {
  if (!p.answer.trim() || p.answer.length > MOST_ANSWER_CHARS) return;
  try {
    const admin = createAdminClient(), now = Date.now();
    await admin.from("ready_answers").delete().eq("user_id", p.userId).lt("expires_at", new Date(now).toISOString());
    const { error } = await admin.from("ready_answers").upsert({ user_id: p.userId, key: p.key, message_id: p.messageId, answer: p.answer, credits: p.credits, cost_usd: p.costUsd, created_at: new Date(now).toISOString(), expires_at: new Date(now + KEPT_DAYS * 86_400_000).toISOString() }, { onConflict: "user_id,key" });
    if (error) throw error;
    await admin.rpc("ready_count", { p_again: 0, p_disliked: 0, p_kept: 1 });
  } catch (err) { quiet(err, "keep", p.userId); }
}
export async function countReady(userId: string, what: { given: string; credits: number } | "again"): Promise<void> {
  try {
    const admin = createAdminClient(), { error } = what === "again" ? await admin.rpc("ready_count", { p_again: 1, p_disliked: 0, p_kept: 0 }) : await admin.rpc("ready_hit", { p_id: what.given, p_user: userId, p_credits: what.credits });
    if (error) throw error;
  } catch (err) { quiet(err, "count", userId); }
}
/** It did not please: it is not given again, whether it was the first one that was disliked or a ready one. */
export async function forgetReady(userId: string, by: { messageId: string; readyId?: string | null }): Promise<void> {
  try {
    const admin = createAdminClient(), mine = () => admin.from("ready_answers").delete().eq("user_id", userId);
    const [first, ready] = await Promise.all([mine().eq("message_id", by.messageId).select("id"), by.readyId ? mine().eq("id", by.readyId).select("id") : Promise.resolve({ data: [], error: null })]);
    if (first.error ?? ready.error) throw first.error ?? ready.error;
    if ([...(first.data ?? []), ...(ready.data ?? [])].length > 0) await admin.rpc("ready_count", { p_again: 0, p_disliked: 1, p_kept: 0 });
  } catch (err) { quiet(err, "forget", userId); }
}

export type ReadyWeek = { given: number; credits: number; savedUsd: number; again: number; disliked: number; kept: number; waiting: number; messages: number };
/** The last thirty days, for the owner. Null before the migration. */
export async function readyNumbers(days = 30): Promise<ReadyWeek | null> {
  const admin = createAdminClient(), since = new Date(Date.now() - days * 86_400_000);
  const [counts, waiting, messages] = await Promise.all([
    admin.from("ready_counts").select("given, credits, saved_usd, asked_again, disliked, kept").gte("day", since.toISOString().slice(0, 10)),
    admin.from("ready_answers").select("id", { count: "exact", head: true }).gt("expires_at", new Date().toISOString()),
    admin.from("chat_messages").select("id", { count: "exact", head: true }).eq("role", "assistant").gte("created_at", since.toISOString()),
  ]);
  if (counts.error) { quiet(counts.error, "numbers"); return null; }
  const sum = (k: "given" | "credits" | "saved_usd" | "asked_again" | "disliked" | "kept") => (counts.data ?? []).reduce((n, r) => n + Number(r[k] ?? 0), 0);
  return { given: sum("given"), credits: sum("credits"), savedUsd: sum("saved_usd"), again: sum("asked_again"), disliked: sum("disliked"), kept: sum("kept"), waiting: waiting.count ?? 0, messages: messages.count ?? 0 };
}
/** All of them, when the instructions changed in a way that the key cannot see, or when the owner says so. */
export async function forgetAllReady(): Promise<number> {
  const { data, error } = await createAdminClient().from("ready_answers").delete().not("id", "is", null).select("id");
  if (error) throw error;
  return (data ?? []).length;
}
/** What has passed its days, of everybody, once a day (api/cron/nav-retention). */
export async function sweepReady(): Promise<number | null> {
  try {
    const { data, error } = await createAdminClient().from("ready_answers").delete().lt("expires_at", new Date().toISOString()).select("id");
    if (error) throw error;
    return (data ?? []).length;
  } catch (err) { quiet(err, "sweep"); return null; }
}
