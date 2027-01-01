import "server-only";
import type { User } from "@supabase/supabase-js";
import { isFeatureOn } from "@/lib/flags/flags";
import { voicesReady } from "@/lib/footage/voices";
import type { SupabaseClient } from "@supabase/supabase-js";
import { textOfFile, textOfHtml } from "@/lib/library/sources";
import { MAX_SOURCE_CHARS, readFrom, type SpeechSource } from "@/lib/footage/source-words";

/** Whether «Άκου μια σύνοψη» is shown: the switch, the page it opens, and a voice to say it. */
export const canListen = async (user: User): Promise<boolean> => voicesReady() && (await isFeatureOn("listen-doc", user)) && (await isFeatureOn("audio-tool", user)) && (await isFeatureOn("audio-stage", user));

/**
 * A DOCUMENT OR A FILE OF THEIR OWN, TO BE SAID ALOUD IN SHORT (docs/MASTER.md, Part 18 §4.11: «Το PDF γίνεται
 * ηχητική σύνοψη στα ελληνικά»; the switch "listen-doc"). Read by its address and by its owner's
 * number, on the page that shows its name and again when the words are written: the browser sends
 * which one, never what is in it.
 */
export async function loadSource(supabase: SupabaseClient, userId: string, raw: unknown): Promise<SpeechSource | null> {
  const from = readFrom(raw);
  if (!from) return null;
  let title = "", whole = "";
  if (from.what === "file") {
    const { data, error } = await supabase.from("user_files").select("filename, extracted_text").eq("id", from.id).eq("user_id", userId).eq("processing_status", "ready").maybeSingle();
    if (error) throw error;
    title = String(data?.filename ?? "").replace(/\.[a-z0-9]{2,5}$/i, "");
    whole = textOfFile(String(data?.extracted_text ?? ""));
  } else {
    const { data, error } = await supabase.from("user_documents").select("title, content").eq("id", from.id).eq("user_id", userId).maybeSingle();
    if (error) throw error;
    const html = (data?.content as { html?: unknown } | null)?.html;
    title = String(data?.title ?? "");
    whole = typeof html === "string" ? textOfHtml(html) : "";
  }
  whole = whole.replace(/[ \t]+/g, " ").trim();
  return whole.length < 40 ? null : { title: title.slice(0, 120), text: whole.slice(0, MAX_SOURCE_CHARS), cut: whole.length > MAX_SOURCE_CHARS };
}
