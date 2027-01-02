import "server-only";
import type { User } from "@supabase/supabase-js";
import type { createAdminClient } from "@/lib/supabase/admin";
import { isMissingColumn, isMissingTable } from "@/lib/assistant/missing-table";
import type { Deck } from "@/lib/presentations/deck";
import { acceptByHand } from "@/lib/presentations/by-hand";
import { readExtras } from "@/lib/sheets/extras";
import { titleOf } from "@/lib/sheets/saved";
import type { Books } from "@/lib/sheets/saved";
import type { Board } from "@/lib/whiteboard/board";
import { nameFor, type Named } from "@/lib/team/space-store";
import { remember } from "@/lib/team/together-store";
import { joinThing, readThing, sameThing, thingChanges, type Bodies, type Body, type Said, type ThingKind } from "@/lib/team/things";
import { SITTING_MINUTES, keepVersion } from "@/lib/work/versions";

/**
 * A SHEET OR A PRESENTATION THAT A TEAM WRITES TOGETHER, in the account of whoever has it (docs/QUEUE.md CO51.1), by the same rule as a document
 * (lib/team/together-store.ts): what somebody wrote is put in ONLY OVER THE NUMBER IT WAS MADE FROM, in one update that says so; over
 * any other nothing is written, they are given what is there, and their page puts the two together and sends again.
 *
 * Nothing here asks who somebody is: the route has, on this request (src/app/api/team/thing/route.ts).
 */
type Admin = ReturnType<typeof createAdminClient>;
export type Kept = { rev: number; title: string; body: Body };
/** `tool`: where its earlier forms are kept (lib/work/versions.ts); a whiteboard has them in «who changed what» alone. */
const AT: Record<ThingKind, { table: string; column: string; tool: "sheets" | "slides" | null }> = { sheet: { table: "user_sheets", column: "books", tool: "sheets" }, slides: { table: "ai_presentations", column: "slides", tool: "slides" }, whiteboard: { table: "user_canvases", column: "content", tool: null } };

export async function thingNow(admin: Admin, item: Named, kind: ThingKind): Promise<Kept | null | "not_ready"> {
  const { table, column } = AT[kind], asked = admin.from(table).select(`title, rev, ${column}`).eq("id", item.item_id).eq("user_id", item.shared_by);
  const { data, error } = await (kind === "whiteboard" ? asked.eq("kind", "whiteboard") : asked).maybeSingle();
  if (isMissingTable(error) || isMissingColumn(error)) return "not_ready";
  if (error) throw error;
  const row = data as unknown as (Record<string, unknown> & { title: string | null; rev: number | string }) | null, body = row ? readThing(kind, row[column]) : null;
  return row && body ? { rev: Number(row.rev), title: String(row.title ?? ""), body } : null;
}

/** A photo on a slide is a file in the folder of whoever has the presentation. Somebody else may keep the ones that are in it, move them or take them out, and brings none by its name. */
function onlyItsPhotos(deck: Deck, before: Deck): Deck {
  const had = new Set(before.slides.flatMap((s) => (s.image?.kind === "own" ? [s.image.path] : [])));
  return { ...deck, slides: deck.slides.map((s) => (s.image?.kind === "own" && !had.has(s.image.path) ? { ...s, image: null } : s)) };
}
/** What came, as it may be kept; null when it is not that. */
function accepted(kind: ThingKind, raw: unknown, now: Kept, item: Named, own: boolean): Body | null {
  if (kind !== "slides") return readThing(kind, raw);
  const verdict = acceptByHand(now.body as Deck, raw, item.shared_by);
  return verdict.ok ? (own ? verdict.deck : onlyItsPhotos(verdict.deck, now.body as Deck)) : null;
}

export type Put = { ok: boolean; now: Kept };
/** `rev`: the number that `raw` was made from. */
export async function putThing(admin: Admin, o: { item: Named; kind: ThingKind; user: User; rev: number; raw: unknown; said: Said }): Promise<Put | null | "not_ready" | "invalid"> {
  const now = await thingNow(admin, o.item, o.kind);
  if (now === null || now === "not_ready") return now;
  if (now.rev !== o.rev) return { ok: false, now };
  const body = accepted(o.kind, o.raw, now, o.item, o.item.shared_by === o.user.id);
  if (!body) return "invalid";
  if (sameThing(body, now.body)) return { ok: true, now };
  const { table, column, tool } = AT[o.kind], name = await nameFor(admin, o.user.id);
  if (tool) await keepVersion(admin, { userId: o.item.shared_by, tool, itemId: o.item.item_id, title: now.title, content: now.body, note: name, everyMinutes: SITTING_MINUTES });
  // A sheet with no name of its own is called by what stands in it, as on its own page; a presentation has its title in it.
  const title = (o.kind !== "sheet" ? (body as Deck | Board).title : readExtras(body as Books).title || titleOf(body as Books, now.title)).slice(0, 200) || now.title;
  const { data, error } = await admin.from(table).update({ title, [column]: body, ...(o.kind === "slides" ? { slide_count: (body as Deck).slides.length } : { updated_at: new Date().toISOString() }) }).eq("id", o.item.item_id).eq("user_id", o.item.shared_by).eq("rev", o.rev).select("rev").maybeSingle();
  if (error) throw error;
  if (!data) {
    // Somebody was faster by a moment.
    const then = await thingNow(admin, o.item, o.kind);
    return then === null || then === "not_ready" ? then : { ok: false, now: then };
  }
  if (title !== now.title) await admin.from("team_items").update({ title }).eq("id", o.item.id).eq("owner_id", o.item.owner_id);
  await remember(admin, o.item, { who: o.user.id, name, next: thingChanges(o.kind, now.body, body, o.said), before: JSON.stringify(now.body) });
  return { ok: true, now: { rev: Number((data as { rev: number | string }).rev), title, body } };
}
/** `made` of `was`, put in around whatever it has become since: a change in words takes the model half a minute, and the team goes on meanwhile. */
export async function putThingAround<K extends ThingKind>(admin: Admin, o: { item: Named; kind: K; user: User; was: Bodies[K]; made: Bodies[K]; said: Said }): Promise<Bodies[K] | null> {
  for (let n = 0; n < 5; n++) {
    const now = await thingNow(admin, o.item, o.kind);
    if (now === null || now === "not_ready") return null;
    const done = await putThing(admin, { item: o.item, kind: o.kind, user: o.user, rev: now.rev, raw: joinThing(o.kind, o.was, o.made, now.body as Bodies[K], o.said), said: o.said });
    if (done && typeof done === "object" && done.ok) return done.now.body as Bodies[K];
  }
  return null;
}
/** The whole as it was before one sitting, or null. */
export async function thingBefore(admin: Admin, item: Named, kind: ThingKind, id: string): Promise<Body | null> {
  const { data, error } = await admin.from("team_edits").select("before").eq("id", id).eq("item", item.id).eq("owner_id", item.owner_id).maybeSingle();
  if (error) throw error;
  try { return data ? readThing(kind, JSON.parse(String(data.before))) : null; } catch { return null; }
}
