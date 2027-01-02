import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { kindOfRow, sourceForKind, type MyStuffKind } from "@/lib/my-stuff/sources";
import { MADE_FROM, changedSince, type Thing } from "@/lib/origin/origin";

/** «Made from» and «used in», read and written (docs/QUEUE.md Β.1). Every query names the account, so that a job with the service role may ask too. */
export type OriginLine = { kind: MyStuffKind; id: string; title: string; href: string; /** What it was made from was changed after that. */ changed: boolean };
/** The kinds whose table says when a row was last changed, and whose change is its words: the others are never said to have changed. */
const SAYS_WHEN: readonly MyStuffKind[] = ["document", "slides", "research", "sheets", "translation"];
const MOST = 30;

async function isTheirs(supabase: SupabaseClient, userId: string, t: Thing): Promise<boolean> {
  const source = sourceForKind(t.kind);
  if (!source) return false;
  const { data } = await supabase.from(source.table).select("id").eq("id", t.id).eq("user_id", userId).maybeSingle();
  return data !== null;
}

/** True when it is written, or was already. It never throws: whatever goes wrong here is no reason for the thing itself not to be made. */
export async function recordOrigin(supabase: SupabaseClient, user: User, made: Thing, from: Thing): Promise<boolean> {
  try {
    if (made.id === from.id || !(await isFeatureOn("made-from", user))) return false;
    if (!(await isTheirs(supabase, user.id, made)) || !(await isTheirs(supabase, user.id, from))) return false;
    const edge = { user_id: user.id, source_table: sourceForKind(made.kind)!.table, source_id: made.id, target_table: sourceForKind(from.kind)!.table, target_id: from.id, relationship_type: MADE_FROM };
    const { data: there } = await supabase.from("entity_links").select("id").eq("user_id", user.id).eq("source_id", made.id).eq("target_id", from.id).eq("relationship_type", MADE_FROM).limit(1);
    if ((there ?? []).length > 0) return true;
    const { error } = await supabase.from("entity_links").insert(edge);
    if (error) throw error;
    return true;
  } catch (err) {
    logApiError("origin:record", err, { userId: user.id, made: made.kind, from: from.kind });
    return false;
  }
}

export async function originsOf(supabase: SupabaseClient, userId: string, thing: Thing): Promise<{ madeFrom: OriginLine[]; usedIn: OriginLine[] }> {
  const table = sourceForKind(thing.kind)?.table;
  if (!table) return { madeFrom: [], usedIn: [] };
  const edges = () => supabase.from("entity_links").select("source_table, source_id, target_table, target_id, created_at").eq("user_id", userId).eq("relationship_type", MADE_FROM);
  const [up, down] = await Promise.all([
    edges().eq("source_table", table).eq("source_id", thing.id).order("created_at", { ascending: false }).limit(MOST),
    edges().eq("target_table", table).eq("target_id", thing.id).order("created_at", { ascending: false }).limit(MOST),
  ]);
  if (up.error ?? down.error) throw up.error ?? down.error;
  const wanted = [...(up.data ?? []).map((e) => ({ up: true, table: String(e.target_table), id: String(e.target_id), at: String(e.created_at) })), ...(down.data ?? []).map((e) => ({ up: false, table: String(e.source_table), id: String(e.source_id), at: String(e.created_at) }))];
  const lines = await Promise.all(wanted.map(async (w): Promise<(OriginLine & { up: boolean }) | null> => {
    // One table can hold several kinds (the studios' and the canvases'): the row itself says which it is.
    const { data: row } = await supabase.from(w.table).select("*").eq("id", w.id).eq("user_id", userId).maybeSingle();
    const kind = row ? kindOfRow(w.table, row as Record<string, unknown>) : null, source = kind ? sourceForKind(kind) : undefined;
    if (!row || !kind || !source) return null;
    return { up: w.up, kind, id: w.id, title: source.titleOf(row as Record<string, unknown>), href: source.hrefFor(w.id), changed: w.up && SAYS_WHEN.includes(kind) && changedSince(w.at, (row as { updated_at?: string }).updated_at) };
  }));
  const there = lines.filter((l) => l !== null), plain = (l: OriginLine & { up: boolean }): OriginLine => ({ kind: l.kind, id: l.id, title: l.title, href: l.href, changed: l.changed });
  return { madeFrom: there.filter((l) => l.up).map(plain), usedIn: there.filter((l) => !l.up).map(plain) };
}
