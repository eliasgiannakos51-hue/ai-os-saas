import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logApiError } from "@/lib/log-error";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * WHAT A PIECE OF WORK WAS BEFORE A CHANGE, AND BACK TO IT (the owner's
 * «ΕΚΔΟΣΕΙΣ», 2027-01-01). One table for every tool,
 * supabase/migrations/20270101000000_work_versions.sql.
 *
 * KEPT BEFORE A CHANGE IS WRITTEN, never after: the newest version is always
 * the one the person has just left. A change by words keeps one each time; work
 * by hand, saved every second or so, keeps one per sitting (`everyMinutes`).
 *
 * A VERSION THAT CANNOT BE KEPT NEVER STOPS THE WORK. Before the migration is
 * run there is no table: the change goes through and nothing is kept.
 *
 * Everything runs on the person's own client, so row level security decides
 * whose work it is.
 */
export const VERSION_TOOLS = {
  document: { table: "user_documents", body: "content" },
  slides: { table: "ai_presentations", body: "slides" },
  posts: { table: "generated_posts", body: "posts" },
  research: { table: "research_reports", body: "sections" },
  coding: { table: "code_sessions", body: "files" },
  sheets: { table: "user_sheets", body: "books" },
} as const;
export type VersionTool = keyof typeof VERSION_TOOLS;

export function isVersionTool(value: unknown): value is VersionTool {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(VERSION_TOOLS, value);
}

/** One sitting by hand is one version. */
export const SITTING_MINUTES = 10;

const missing = (error: { code?: string } | null) => error?.code === "42P01" || error?.code === "PGRST205";

export async function keepVersion(
  supabase: SupabaseClient,
  v: { userId: string; tool: VersionTool; itemId: string; title: string; content: unknown; note?: string; everyMinutes?: number }
): Promise<void> {
  const { userId } = v;
  try {
    if (v.content === null || v.content === undefined) return;
    if (v.everyMinutes) {
      const { data, error } = await supabase
        .from("work_versions")
        .select("created_at")
        .eq("user_id", userId)
        .eq("tool", v.tool)
        .eq("item_id", v.itemId)
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) {
        if (!missing(error)) throw error;
        return;
      }
      const last = data?.[0]?.created_at;
      if (last && Date.now() - Date.parse(String(last)) < v.everyMinutes * 60_000) return;
    }
    const { error } = await supabase.from("work_versions").insert({
      user_id: userId,
      tool: v.tool,
      item_id: v.itemId,
      title: v.title.slice(0, 300),
      note: (v.note ?? "").replace(/\s+/g, " ").trim().slice(0, 300),
      content: v.content,
    });
    if (error && !missing(error)) throw error;
  } catch (err) {
    logApiError("work:versions", err, { tool: v.tool, stage: "keep" });
  }
}

export type VersionRow = { id: string; title: string; note: string; createdAt: string };

/** The versions of one piece, newest first; null when there is nowhere to keep them yet. */
export async function listVersions(supabase: SupabaseClient, userId: string, tool: VersionTool, itemId: string): Promise<VersionRow[] | null> {
  const { data, error } = await supabase
    .from("work_versions")
    .select("id, title, note, created_at")
    .eq("user_id", userId)
    .eq("tool", tool)
    .eq("item_id", itemId)
    .order("created_at", { ascending: false })
    .limit(40);
  if (error) {
    if (missing(error)) return null;
    throw error;
  }
  return (data ?? []).map((r) => ({ id: String(r.id), title: String(r.title ?? ""), note: String(r.note ?? ""), createdAt: String(r.created_at) }));
}

/**
 * Puts a version back, keeping what was there first: going back is a change
 * like any other, and can itself be taken back. Null for a version or a piece
 * that is not the person's.
 */
export async function restoreVersion(supabase: SupabaseClient, userId: string, versionId: string): Promise<{ tool: VersionTool; itemId: string; content: unknown } | null> {
  const { data: version, error } = await supabase.from("work_versions").select("tool, item_id, title, content").eq("id", versionId).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!version || !isVersionTool(version.tool)) return null;
  const { table, body } = VERSION_TOOLS[version.tool];
  const itemId = String(version.item_id);
  // A post set and a report have no title of their own that a version changes.
  const titled = version.tool === "document" || version.tool === "slides";
  const { data: now, error: readError } = await supabase.from(table).select(titled ? `id, title, ${body}` : `id, ${body}`).eq("id", itemId).eq("user_id", userId).maybeSingle();
  if (readError) throw readError;
  if (!now) return null;
  const row = now as unknown as Record<string, unknown>;
  await keepVersion(supabase, { userId, tool: version.tool, itemId, title: String(row.title ?? version.title), content: row[body] });
  const update: Record<string, unknown> = { [body]: version.content };
  if (titled && version.title) update.title = version.title;
  if (version.tool === "slides") {
    const slides = (version.content as { slides?: unknown } | null)?.slides;
    if (Array.isArray(slides)) update.slide_count = slides.length;
  }
  if (version.tool === "document" || version.tool === "sheets") update.updated_at = new Date().toISOString();
  // The account may read its reports and not write them (20261011000000_research_reports_server_writes.sql); whose it is was settled by the two reads above.
  const writer = version.tool === "research" ? createAdminClient() : supabase;
  const { error: writeError } = await writer.from(table).update(update).eq("id", itemId).eq("user_id", userId);
  if (writeError) throw writeError;
  return { tool: version.tool, itemId, content: version.content };
}
