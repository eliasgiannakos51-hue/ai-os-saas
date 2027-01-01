import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { truncate } from "@/lib/text/truncate";
import { logApiError } from "@/lib/log-error";
import { FILE_BUCKET, SIGNED_URL_TTL_SECONDS } from "@/lib/files/store";
import { showImages } from "@/lib/images/image-access";
import { signed } from "@/lib/footage/make";
import { VERSION_TOOLS, isVersionTool } from "@/lib/work/versions";
import { sourceForKind, type MyStuffKind } from "@/lib/my-stuff/sources";
import { CLIP_FILE, MOST_WORDS, PICTURE_FILE, PREVIEW_COLUMNS, SOUND_FILE, previewOf, wordsOf, type PaperLine, type Shown } from "@/lib/my-stuff/preview";

/**
 * The preview of one thing of this person's, and what is known of it: src/lib/my-stuff/preview.ts
 * says how each kind looks, this reads the row and signs what has an address of its own.
 *
 * Everything is read on the person's own client and by their own id as well, so a row of
 * somebody else's is a row that is not there. Null is "there is no such thing".
 */
const KIND_OF_VERSION: Partial<Record<MyStuffKind, string>> = { document: "document", slides: "slides", posts: "posts", research: "research", coding: "coding" };

export async function loadPreview(supabase: SupabaseClient, userId: string, kind: MyStuffKind, id: string): Promise<Shown | null> {
  const source = sourceForKind(kind);
  if (!source) return null;
  const { data, error } = await supabase.from(source.table).select(PREVIEW_COLUMNS[kind]).eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as Record<string, unknown>;
  const shown = previewOf(kind, row);
  const [own, version] = await Promise.all([addressed(supabase, userId, kind, id, row, shown), versionOf(supabase, userId, kind, id)]);
  return { preview: own ?? shown.preview, facts: version > 1 ? [...shown.facts, { what: "version", n: version }] : shown.facts };
}

/** What is not in the row itself: a picture, a film, a sound, a conversation. */
async function addressed(supabase: SupabaseClient, userId: string, kind: MyStuffKind, id: string, row: Record<string, unknown>, shown: Shown): Promise<Shown["preview"]> {
  const said: PaperLine[] = shown.preview?.as === "paper" ? shown.preview.lines : [];
  if (kind === "images") {
    const [made] = await showImages([{ id, prompt: "", aspect: "1:1", variants: row.variants, credits_charged: 0, created_at: "" }], userId);
    const url = made?.variants[0]?.url;
    return url ? { as: "picture", url } : null;
  }
  if (kind === "file") {
    const name = String(row.filename ?? ""), path = String(row.storage_path ?? "");
    const as = PICTURE_FILE.test(name) ? "picture" : CLIP_FILE.test(name) ? "clip" : SOUND_FILE.test(name) ? "sound" : null;
    if (!as || !path) return null;
    const { data } = await supabase.storage.from(FILE_BUCKET).createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (!data?.signedUrl) return null;
    return as === "sound" ? { as, url: data.signedUrl, lines: [] } : { as, url: data.signedUrl };
  }
  if (kind === "video" || kind === "films" || kind === "avatars" || kind === "audio") {
    const { data } = await supabase.from("footage_takes").select("kind, path, created_at").eq("user_id", userId).eq("project_id", id).eq("status", "ready").order("created_at", { ascending: true }).limit(200);
    const takes = (data ?? []).filter((t) => typeof t.path === "string" && t.path.startsWith(`${userId}/`));
    const take = takes.find((t) => t.kind === "clip") ?? takes.find((t) => t.kind === "picture") ?? takes.find((t) => t.kind === "voice");
    const url = take ? (await signed([String(take.path)])).get(String(take.path)) : undefined;
    if (!take || !url) return null;
    return take.kind === "clip" ? { as: "clip", url } : take.kind === "picture" ? { as: "picture", url } : { as: "sound", url, lines: said };
  }
  if (kind === "chat") {
    const { data } = await supabase.from("chat_messages").select("role, content, created_at").eq("user_id", userId).eq("conversation_id", id).order("created_at", { ascending: true }).limit(6);
    const turns = (data ?? []).map((m) => ({ mine: m.role === "user", text: truncate(String(m.content ?? "").replace(/\s+/g, " ").trim(), 240) })).filter((t) => t.text);
    return turns.length ? { as: "talk", turns } : null;
  }
  return null;
}

/** The newest version is the one that is open: as many as were kept before it, and one. */
async function versionOf(supabase: SupabaseClient, userId: string, kind: MyStuffKind, id: string): Promise<number> {
  const tool = KIND_OF_VERSION[kind];
  if (!isVersionTool(tool) || !VERSION_TOOLS[tool]) return 1;
  const { count, error } = await supabase.from("work_versions").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("tool", tool).eq("item_id", id);
  // A database without the table yet has one version of everything.
  if (error && error.code !== "42P01" && error.code !== "PGRST205") logApiError("my-stuff:versions", error, { kind });
  return (count ?? 0) + 1;
}

/** The words of one thing, all of them; null when there is no such thing. */
export async function loadWords(supabase: SupabaseClient, userId: string, kind: MyStuffKind, id: string): Promise<string | null> {
  const source = sourceForKind(kind);
  if (!source) return null;
  const { data, error } = await supabase.from(source.table).select(PREVIEW_COLUMNS[kind]).eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  if (kind !== "chat") return wordsOf(kind, data as unknown as Record<string, unknown>);
  const { data: said } = await supabase.from("chat_messages").select("content, created_at").eq("user_id", userId).eq("conversation_id", id).order("created_at", { ascending: true }).limit(60);
  return (said ?? []).map((m) => String(m.content ?? "").trim()).filter(Boolean).join("\n\n").slice(0, MOST_WORDS);
}
