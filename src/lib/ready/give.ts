import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { deductCredits, grantCredits } from "@/lib/billing/credits";
import type { Plan } from "@/lib/billing/plans";
import { buildUsageReceipt } from "@/lib/billing/usage-receipt";
import { autoTitleFromMessage } from "@/lib/chat/conversation-title";
import { logApiError } from "@/lib/log-error";
import { readyCredits } from "@/lib/ready/key";
import { countReady, type Ready } from "@/lib/ready/store";

/**
 * A READY ANSWER, GIVEN (docs/BUILD-SPECS.md 2.14 Ε): a conversation like any other, with the question and the answer saved in it, in the same lines a model's answer
 * comes in, all at once. A quarter of what the answer took the first time; nothing when a free message would have been used, which is given back before this is asked
 * (`free`), and nothing from an account that is not charged. Null: it could not be given, nothing was taken, and the question goes to the model as it always did.
 */
export async function giveReady(p: { supabase: Awaited<ReturnType<typeof createClient>>; userId: string; message: string; ready: Ready; plan: Plan; free: boolean; freeRemaining: number | null }): Promise<Response | null> {
  const { supabase, userId, ready } = p, credits = p.free ? 0 : readyCredits(ready.credits);
  if (credits > 0 && !(await deductCredits(userId, credits, "chat_ready", "Ready answer", p.plan)).ok) return null;
  const line = { id: ready.id, credits: ready.credits, charged: credits }, title = autoTitleFromMessage(p.message);
  let conversationId = "", messageId: string | undefined;
  try {
    const { data: made, error } = await supabase.from("chat_conversations").insert({ user_id: userId, title }).select("id").single();
    if (error || !made) throw error ?? new Error("no conversation");
    conversationId = String(made.id);
    const asked = await supabase.from("chat_messages").insert({ conversation_id: conversationId, user_id: userId, role: "user", content: p.message });
    if (asked.error) throw asked.error;
    const said = await supabase.from("chat_messages").insert({ conversation_id: conversationId, user_id: userId, role: "assistant", content: ready.answer, provenance: { modules: null, memories: [], ready: line } }).select("id").single();
    if (said.error) throw said.error;
    messageId = said.data ? String(said.data.id) : undefined;
  } catch (err) {
    logApiError("/api/chat", err, { stage: "ready_answer", userId });
    if (conversationId) await supabase.from("chat_conversations").delete().eq("id", conversationId).eq("user_id", userId);
    if (credits > 0) await grantCredits(userId, credits, "chat_ready_back", "Ready answer, given back", { idempotencyKey: `ready:${conversationId || ready.id}:${Date.now()}` }).catch((e) => logApiError("/api/chat", e, { stage: "ready_back", userId }));
    return null;
  }
  await countReady(userId, { given: ready.id, credits });
  const lines = [
    { type: "meta", conversationId, isNewConversation: true, title, ...(p.freeRemaining !== null ? { freeRemaining: p.freeRemaining } : {}) },
    { type: "delta", text: ready.answer },
    { type: "done", messageId, ready: line, usage: buildUsageReceipt({ creditsCharged: credits, bypass: p.free, wouldHaveCharged: null, freeRemaining: p.freeRemaining }) },
  ];
  return new Response(lines.map((l) => `${JSON.stringify(l)}\n`).join(""), { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" } });
}
