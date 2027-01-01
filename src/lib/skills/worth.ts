import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logApiError } from "@/lib/log-error";
import { askedBefore, isWork } from "@/lib/skills/again";

/** Whether this is the third conversation that asks for the same work. Read only for a message that is work, and never a reason to fail an answer. */
export async function worthASkill(supabase: SupabaseClient, userId: string, message: string, conversationId: string): Promise<boolean> {
  if (!isWork(message)) return false;
  const { data, error } = await supabase.from("chat_messages").select("conversation_id, content, created_at").eq("user_id", userId).eq("role", "user").order("created_at", { ascending: false }).limit(150);
  if (error) { logApiError("skills:again", error); return false; }
  return askedBefore(message, (data ?? []).map((m) => ({ conversationId: String(m.conversation_id), text: String(m.content ?? "").slice(0, 1_000) })), conversationId);
}
