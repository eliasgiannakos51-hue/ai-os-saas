import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingColumn } from "@/lib/assistant/missing-table";
import { logApiError } from "@/lib/log-error";
import { textOfHtml } from "@/lib/library/sources";
import { HELPER_ID, helperInstruction, toHelper, type Helper } from "@/lib/helpers/helper";

/** The person's helpers, and which of their talks is with which. Read through RLS and by their own number. Before 20270115000000_own_helpers.sql has been run there are none. */
const notThere = (error: { code?: string } | null): boolean => error?.code === "42P01" || error?.code === "PGRST205" || isMissingColumn(error);

export async function loadHelpers(supabase: SupabaseClient, userId: string): Promise<{ ready: boolean; helpers: Helper[] }> {
  const { data, error } = await supabase.from("user_helpers").select("*").eq("user_id", userId).order("created_at", { ascending: false });
  if (error) {
    if (!notThere(error)) logApiError("helpers:load", error);
    return { ready: !notThere(error), helpers: [] };
  }
  return { ready: true, helpers: (data ?? []).map((row) => toHelper(row as Record<string, unknown>)) };
}

/** Which talk is with which helper, for the names on the screen. */
export async function talksOfHelpers(supabase: SupabaseClient, userId: string): Promise<Record<string, string>> {
  const { data, error } = await supabase.from("chat_conversations").select("id, helper_id").eq("user_id", userId).not("helper_id", "is", null);
  if (error) {
    if (!notThere(error)) logApiError("helpers:talks", error);
    return {};
  }
  return Object.fromEntries((data ?? []).map((r) => [String(r.id), String(r.helper_id)]));
}

/**
 * The helper a message is for. A talk keeps the one it began with: what the browser sends counts only for
 * a talk that does not exist yet, so nobody changes who they are talking to in the middle.
 */
export async function helperOfTalk(supabase: SupabaseClient, userId: string, conversationId: string | null, asked: string | null): Promise<Helper | null> {
  let id = asked;
  if (conversationId) {
    const { data, error } = await supabase.from("chat_conversations").select("helper_id").eq("id", conversationId).eq("user_id", userId).maybeSingle();
    if (error && !notThere(error)) logApiError("helpers:talk", error);
    id = typeof data?.helper_id === "string" ? data.helper_id : null;
  }
  if (!id || !HELPER_ID.test(id)) return null;
  const { data, error } = await supabase.from("user_helpers").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error && !notThere(error)) logApiError("helpers:one", error);
  return data ? toHelper(data as Record<string, unknown>) : null;
}

/** What goes with the message: the helper, and its documents as they are now. One that was deleted is simply not there. */
export async function helperText(supabase: SupabaseClient, userId: string, helper: Helper): Promise<string> {
  const docs = new Map<string, { title: string; text: string }>();
  if (helper.knows.length > 0) {
    const { data, error } = await supabase.from("user_documents").select("id, title, content").eq("user_id", userId).in("id", helper.knows);
    if (error) logApiError("helpers:documents", error);
    for (const row of data ?? []) {
      const html = (row.content as { html?: unknown } | null)?.html;
      docs.set(String(row.id), { title: String(row.title ?? ""), text: typeof html === "string" ? textOfHtml(html) : "" });
    }
  }
  return helperInstruction(helper, helper.knows.flatMap((id) => docs.get(id) ?? []));
}
