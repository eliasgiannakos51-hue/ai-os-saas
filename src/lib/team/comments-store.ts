import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingTable } from "@/lib/assistant/missing-table";
import { checkRateLimit } from "@/lib/rate-limit";
import { createNotification } from "@/lib/notifications/store";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";
import { nameFor, type Named, type Team } from "@/lib/team/space-store";
import { MOST_ON_ITEM, namedIn, readComment, whoHears, type Person, type TeamComment } from "@/lib/team/comments";

/** What is written beside something common (lib/team/comments.ts), read and written by the server alone, by the number of the team and of the thing, after the route has asked who the person is in it. */
type Admin = ReturnType<typeof createAdminClient>;
type Row = { id: string; part: string; part_name: string; reply_to: string | null; user_id: string; author: string; body: string; done_at: string | null; done_by: string | null; created_at: string };
const COLUMNS = "id, part, part_name, reply_to, user_id, author, body, done_at, done_by, created_at";
const shown = (r: Row, userId: string): TeamComment => ({ id: r.id, part: r.part, partName: r.part_name, replyTo: r.reply_to, author: r.author, mine: r.user_id === userId, body: r.body, at: r.created_at, doneBy: r.done_by, doneAt: r.done_at });

async function rowsOn(admin: Admin, ownerId: string, item: string): Promise<Row[]> {
  const { data, error } = await admin.from("team_comments").select(COLUMNS).eq("owner_id", ownerId).eq("item", item).order("created_at", { ascending: true }).limit(MOST_ON_ITEM);
  if (isMissingTable(error)) return [];
  if (error) throw error;
  return (data ?? []) as Row[];
}
export const commentsOn = async (admin: Admin, ownerId: string, item: string, userId: string): Promise<TeamComment[]> => (await rowsOn(admin, ownerId, item)).map((r) => shown(r, userId));

/** The people of a team, by name: whom a comment may name. */
export async function peopleOf(admin: Admin, ownerId: string): Promise<Person[]> {
  const { data, error } = await admin.from("team_members").select("member_user_id").eq("owner_id", ownerId).eq("status", "active");
  if (error) throw error;
  const ids = [...new Set([ownerId, ...(data ?? []).flatMap((m) => (m.member_user_id ? [String(m.member_user_id)] : []))])];
  return (await Promise.all(ids.map(async (id) => ({ id, name: await nameFor(admin, id) })))).filter((p) => p.name);
}

export async function writeComment(admin: Admin, team: Team, user: User, item: Named, parts: readonly { key: string; name: string }[], raw: { part?: unknown; body?: unknown; replyTo?: unknown }): Promise<TeamComment | "invalid" | "full"> {
  const there = await rowsOn(admin, team.ownerId, item.id), said = readComment(raw, parts, there.map((r) => shown(r, user.id)));
  if (!said) return "invalid";
  if (there.length >= MOST_ON_ITEM) return "full";
  const author = await nameFor(admin, user.id), { data, error } = await admin.from("team_comments").insert({ owner_id: team.ownerId, item: item.id, reply_to: said.replyTo, part: said.part, part_name: said.partName, user_id: user.id, author, body: said.body }).select(COLUMNS).single();
  if (error) throw error;
  // An answer opens again what had been settled.
  if (said.replyTo) await admin.from("team_comments").update({ done_at: null, done_by: null }).eq("id", said.replyTo).eq("owner_id", team.ownerId);
  const people = await peopleOf(admin, team.ownerId), thread = said.replyTo ? there.filter((r) => r.id === said.replyTo || r.reply_to === said.replyTo).map((r) => r.user_id) : [];
  for (const to of whoHears({ author: user.id, sharedBy: item.shared_by, inThread: thread, named: namedIn(said.body, people), people: people.map((p) => p.id) })) {
    // Ten comments in a row ring once; being named always rings.
    if (!to.named && !(await checkRateLimit({ scope: "team_comment_bell", identifier: `${item.id}:${to.id}`, maxAttempts: 1, windowMinutes: 10 })).allowed) continue;
    const t = emailTranslator(await emailLocaleFor(to.id));
    await createNotification({ userId: to.id, source: "team_comment", title: t(to.named ? "teamTalk.bell.named" : "teamTalk.bell.wrote", { who: author, what: item.title }), body: said.body.slice(0, 300), url: `/dashboard/team?item=${item.id}` });
  }
  return shown(data as Row, user.id);
}

/** Settled, or open again: a whole thread, by its first word. */
export async function settle(admin: Admin, ownerId: string, user: User, id: string, done: boolean): Promise<boolean> {
  const { data, error } = await admin.from("team_comments").update(done ? { done_at: new Date().toISOString(), done_by: await nameFor(admin, user.id) } : { done_at: null, done_by: null }).eq("id", id).eq("owner_id", ownerId).is("reply_to", null).select("id");
  if (error) throw error;
  return Boolean(data?.length);
}
/** Taken back: one's own, or with `any` anybody's. What was answered under it goes with it. */
export async function takeBack(admin: Admin, ownerId: string, userId: string, id: string, any: boolean): Promise<boolean> {
  const looked = admin.from("team_comments").select("id").eq("id", id).eq("owner_id", ownerId), { data: there, error } = await (any ? looked : looked.eq("user_id", userId)).maybeSingle();
  if (error) throw error;
  if (!there) return false;
  for (const column of ["reply_to", "id"]) { const { error: kept } = await admin.from("team_comments").delete().eq(column, id).eq("owner_id", ownerId); if (kept) throw kept; }
  return true;
}
