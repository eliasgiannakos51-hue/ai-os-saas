import "server-only";
import type { User } from "@supabase/supabase-js";
import type { createAdminClient } from "@/lib/supabase/admin";
import { isMissingColumn, isMissingTable } from "@/lib/assistant/missing-table";
import { htmlToBlocks } from "@/lib/pdf/blocks";
import { parseStoredDeck } from "@/lib/presentations/deck";
import { blocksToHtml } from "@/lib/documents/writer";
import { asStored, changesBetween, onto, together, type Change } from "@/lib/team/merge";
import { hasTeamPlan, nameFor, type Named } from "@/lib/team/space-store";
import { SITTING_MINUTES, keepVersion } from "@/lib/work/versions";

/**
 * A DOCUMENT THAT A TEAM WRITES TOGETHER, in the account of whoever has it (docs/QUEUE.md CO51.1 and CO51.5; the switch "team-space").
 * The document has a number that a trigger counts up. What somebody wrote is put in ONLY OVER THE NUMBER IT WAS MADE
 * FROM, in one update that says so; over any other, nothing is written and they are given what is there, which their page
 * puts together with theirs and sends again (lib/team/merge.ts). So no change is ever written over.
 *
 * Nothing here asks who somebody is: the route has, on this request (src/app/api/team/write/route.ts).
 */
type Admin = ReturnType<typeof createAdminClient>;
export type Written = { rev: number; html: string; title: string };
/** A row each few seconds says that somebody is still here. */
export const HERE_SECONDS = 15;
export const MOST_TOGETHER_CHARS = 500_000;
const notThere = (e: { code?: string } | null): boolean => isMissingTable(e) || isMissingColumn(e);

type Row = { title: string | null; content: Record<string, unknown> | null; rev: number | string };
async function rowOf(admin: Admin, item: Named): Promise<Row | null | "not_ready"> {
  const { data, error } = await admin.from("user_documents").select("title, content, rev").eq("id", item.item_id).eq("user_id", item.shared_by).maybeSingle();
  if (notThere(error)) return "not_ready";
  if (error) throw error;
  return data as Row | null;
}
const written = (r: Row): Written => ({ rev: Number(r.rev), html: asStored(typeof r.content?.html === "string" ? r.content.html : ""), title: String(r.title ?? "") });
export async function nowOf(admin: Admin, item: Named): Promise<Written | null | "not_ready"> {
  const row = await rowOf(admin, item);
  return row === null || row === "not_ready" ? row : written(row);
}

/** Which block of the document, or which slide, a picture is on, by its file; «none» for a file that is not in it. */
export async function partWith(admin: Admin, item: Named, path: string): Promise<string> {
  if (item.kind === "slides") {
    const { data, error } = await admin.from("ai_presentations").select("slides").eq("id", item.item_id).eq("user_id", item.shared_by).maybeSingle();
    if (error) throw error;
    const on = parseStoredDeck(data?.slides)?.slides.findIndex((s) => s.image?.kind === "own" && s.image.path === path) ?? -1;
    return on >= 0 ? String(on) : "none";
  }
  const now = item.kind === "document" ? await nowOf(admin, item) : null;
  const at = now && now !== "not_ready" ? htmlToBlocks(now.html).findIndex((b) => b.kind === "image" && b.path === path) : -1;
  return at >= 0 ? String(at) : "none";
}

/** A picture is a file in the folder of whoever has the document. Somebody else may move the ones that are in it or take them out, and brings none by its name: that would open any file to them. */
function onlyItsPictures(html: string, before: string, own: boolean): string {
  if (own) return html;
  const had = new Set(htmlToBlocks(before).flatMap((b) => (b.kind === "image" ? [b.path] : [])));
  return blocksToHtml(htmlToBlocks(html).filter((b) => b.kind !== "image" || had.has(b.path)));
}

export type Wrote = { ok: true; now: Written } | { ok: false; now: Written };
/** `rev`: the number that `html` was made from. */
export async function writeOver(admin: Admin, o: { item: Named; user: User; rev: number; html: string; title?: string }): Promise<Wrote | null | "not_ready"> {
  const row = await rowOf(admin, o.item);
  if (row === null || row === "not_ready") return row;
  const now = written(row);
  if (now.rev !== o.rev) return { ok: false, now };
  const html = onlyItsPictures(asStored(o.html), now.html, o.item.shared_by === o.user.id), title = (o.title ?? now.title).replace(/\s+/g, " ").trim().slice(0, 200) || now.title;
  if (html === now.html && title === now.title) return { ok: true, now };
  const name = await nameFor(admin, o.user.id), content = { ...(row.content ?? {}), html: now.html };
  if (now.html) await keepVersion(admin, { userId: o.item.shared_by, tool: "document", itemId: o.item.item_id, title: now.title, content, note: name, everyMinutes: SITTING_MINUTES });
  const { data, error } = await admin.from("user_documents").update({ title, content: { ...(row.content ?? {}), html }, updated_at: new Date().toISOString() }).eq("id", o.item.item_id).eq("user_id", o.item.shared_by).eq("rev", o.rev).select("title, content, rev").maybeSingle();
  if (error) throw error;
  if (!data) {
    // Somebody was faster by a moment.
    const then = await rowOf(admin, o.item);
    return then === null || then === "not_ready" ? then : { ok: false, now: written(then) };
  }
  if (title !== now.title) await admin.from("team_items").update({ title }).eq("id", o.item.id).eq("owner_id", o.item.owner_id);
  if (html !== now.html) await remember(admin, o.item, { who: o.user.id, name, next: changesBetween(now.html, html), before: now.html });
  return { ok: true, now: written(data as Row) };
}

/** Who changed what, one row for a sitting, whoever else is writing meanwhile. */
export async function remember(admin: Admin, item: Named, o: { who: string; name: string; next: Change[]; /** The whole as it was before this sitting; empty when it is longer than is kept. */ before: string }): Promise<void> {
  const { who, name, next } = o, before = o.before.length > MOST_TOGETHER_CHARS ? "" : o.before, since = new Date(Date.now() - SITTING_MINUTES * 60_000).toISOString(), at = new Date().toISOString();
  if (next.length === 0) return;
  const { data, error } = await admin.from("team_edits").select("id, changes").eq("item", item.id).eq("who", who).gte("at", since).order("at", { ascending: false }).limit(1);
  if (error) throw error;
  const last = data?.[0];
  const done = last ? await admin.from("team_edits").update({ changes: onto((last.changes ?? []) as Change[], next), at, who_name: name }).eq("id", last.id) : await admin.from("team_edits").insert({ owner_id: item.owner_id, item: item.id, who, who_name: name, changes: onto([], next), before, since: at, at });
  if (done.error) throw done.error;
}
export type Sitting = { id: string; who: string; mine: boolean; since: string; at: string; changes: Change[] };
export async function sittingsOf(admin: Admin, item: Named, userId: string): Promise<Sitting[]> {
  const { data, error } = await admin.from("team_edits").select("id, who, who_name, changes, since, at").eq("item", item.id).eq("owner_id", item.owner_id).order("at", { ascending: false }).limit(40);
  if (notThere(error)) return [];
  if (error) throw error;
  return (data ?? []).map((e) => ({ id: String(e.id), who: String(e.who_name), mine: String(e.who) === userId, since: String(e.since), at: String(e.at), changes: (e.changes ?? []) as Change[] })).filter((s) => s.changes.length > 0);
}
/** The whole document as it was before one sitting. */
export async function beforeSitting(admin: Admin, item: Named, id: string): Promise<string | null> {
  const { data, error } = await admin.from("team_edits").select("before").eq("id", id).eq("item", item.id).eq("owner_id", item.owner_id).maybeSingle();
  if (error) throw error;
  return data ? asStored(String(data.before)) : null;
}

export type Here = { name: string; place: number };
/** I am here, at this paragraph; and who else is. */
export async function hereWith(admin: Admin, item: Named, user: User, place: number): Promise<Here[]> {
  const { error } = await admin.from("team_here").upsert({ item: item.id, who: user.id, who_name: await nameFor(admin, user.id), place, at: new Date().toISOString() }, { onConflict: "item,who" });
  if (notThere(error)) return [];
  if (error) throw error;
  const { data, error: unread } = await admin.from("team_here").select("who, who_name, place").eq("item", item.id).neq("who", user.id).gte("at", new Date(Date.now() - HERE_SECONDS * 1000).toISOString()).limit(20);
  if (unread) throw unread;
  return (data ?? []).map((h) => ({ name: String(h.who_name), place: Number(h.place) }));
}
/**
 * A document of somebody's own that their team writes too, or null: then their own page saves it as anybody else's does, over the number
 * it was made from, and a change that took the model half a minute is put in around what was written meanwhile. Asked only
 * of whoever is in a team; the switch is the team's owner's, so it is not asked of them.
 */
export const commonDocument = (admin: () => Admin, user: User, documentId: string): Promise<Named | null> => commonOf(admin, user, "document", documentId);
/** The same for a sheet or a presentation (lib/team/things-store.ts). */
export async function commonOf(admin: () => Admin, user: User, kind: "document" | "sheet" | "slides" | "whiteboard", itemId: string): Promise<Named | null> {
  if (!hasTeamPlan(user) && typeof user.user_metadata?.team_owner_id !== "string") return null;
  const { data, error } = await admin().from("team_items").select("*").eq("shared_by", user.id).eq("kind", kind).eq("item_id", itemId).eq("lets", "write").limit(1);
  if (notThere(error)) return null;
  if (error) throw error;
  return (data?.[0] as Named | undefined) ?? null;
}
/** `made` of `was`, put in around whatever the document has become since. */
export async function putAround(admin: Admin, o: { item: Named; user: User; was: string; made: string; title: string }): Promise<Written | null> {
  for (let n = 0; n < 5; n++) {
    const now = await nowOf(admin, o.item);
    if (now === null || now === "not_ready") return null;
    const done = await writeOver(admin, { item: o.item, user: o.user, rev: now.rev, html: together(o.was, o.made, now.html), title: o.title });
    if (done && done !== "not_ready" && done.ok) return done.now;
  }
  return null;
}
