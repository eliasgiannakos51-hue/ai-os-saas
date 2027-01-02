import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingColumn, isMissingTable } from "@/lib/assistant/missing-table";
import { itemOf, type LinkRow, type SharedItem } from "@/lib/client-link/store";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { isFeatureOn } from "@/lib/flags/flags";
import { ownsTeamPlan } from "@/lib/nav/early-redirects";
import { LINK_DAYS, MOST_LOG, MOST_TEAM_ITEMS, ON_CANVAS, TEAM_KINDS, copyOf, isAccess, isLets, type Access, type Lets, type Standing, type TeamKind } from "@/lib/team/space";
import { readBoard, type Board } from "@/lib/whiteboard/board";

/**
 * A TEAM'S SPACE, READ AND WRITTEN BY THE SERVER (docs/QUEUE.md TM46; lib/team/space.ts says who may do what). The tables have
 * no policy, so nothing here is reached but through a route that has asked `standingOf` first, on every request: somebody
 * who was taken off the team a second ago is nobody now.
 *
 * A thing that is common is read with the number of the person who put it there (`shared_by`), never with its id alone.
 */
type Admin = ReturnType<typeof createAdminClient>;
export type Team = { ownerId: string; standing: Standing };
/** `lets`: null before 20270121000000_team_write.sql, when nobody can change it. */
export type TeamItem = { id: string; kind: TeamKind; title: string; by: string; mine: boolean; at: string; lets: Lets | null };
export type TeamPerson = { id: string; name: string; email: string; access: Access; joined: boolean };
export type TeamAct = "invited" | "joined" | "access" | "removed" | "shared" | "unshared" | "copied" | "kept" | "lets";
export type TeamLine = { id: string; who: string; what: TeamAct; about: string; at: string };

export const TABLE: Record<TeamKind, string> = { document: "user_documents", slides: "ai_presentations", sheet: "user_sheets", dashboard: "user_canvases", whiteboard: "user_canvases", project: "projects" };
/** A project has a name where the others have a title. */
const TITLE = (kind: TeamKind): string => (kind === "project" ? "name" : "title");
const COLUMNS: Record<TeamKind, string> = { document: "title, content", slides: "title, slides, locale", sheet: "title, books", dashboard: "title, kind, content", whiteboard: "title, kind, content", project: "name, goal" };
const nameOf = (u: User | null | undefined): string => { const m = u?.user_metadata ?? {}, n = [m.display_name, m.full_name, m.name].find((x) => typeof x === "string" && x.trim()); return String(n ?? u?.email?.split("@")[0] ?? "").trim().slice(0, 120); };
const person = async (admin: Admin, id: string): Promise<User | null> => (await admin.auth.admin.getUserById(id)).data?.user ?? null;
const notReady = (e: { code?: string } | null): boolean => isMissingTable(e) || isMissingColumn(e);

/** A team is its owner's plan (lib/nav/early-redirects.ts): when that ends, so does the space, and nothing in it is lost. */
export const hasTeamPlan = (owner: User): boolean => ownsTeamPlan({ isAdmin: isAdminEmail(owner.email), userMetadata: owner.user_metadata });

/** Who somebody is in the team of `ownerId`, now. */
export async function standingOf(admin: Admin, ownerId: string, userId: string): Promise<Standing | null> {
  if (ownerId === userId) return "owner";
  const { data, error } = await admin.from("team_members").select("access").eq("owner_id", ownerId).eq("member_user_id", userId).eq("status", "active").maybeSingle();
  if (notReady(error)) return null;
  if (error) throw error;
  return isAccess(data?.access) ? data!.access : null;
}
/** The team somebody is in: the one they were asked into, or, with `own`, their own. Null when the switch is closed to its owner, or before the migration. */
export async function teamOf(admin: Admin, user: User, own: boolean): Promise<Team | null> {
  const { data, error } = await admin.from("team_members").select("owner_id, access").eq("member_user_id", user.id).eq("status", "active").order("joined_at", { ascending: false }).limit(1);
  if (notReady(error)) return null;
  if (error) throw error;
  const row = data?.[0], team: Team | null = own ? { ownerId: user.id, standing: "owner" } : row && isAccess(row.access) ? { ownerId: String(row.owner_id), standing: row.access } : null;
  if (!team) return null;
  const owner = team.ownerId === user.id ? user : await person(admin, team.ownerId);
  return owner && hasTeamPlan(owner) && (await isFeatureOn("team-space", owner)) ? team : null;
}

export async function spaceOf(admin: Admin, team: Team, userId: string): Promise<{ owner: string; items: TeamItem[]; people: TeamPerson[]; log: TeamLine[] }> {
  const [items, people, log] = await Promise.all([
    admin.from("team_items").select("*").eq("owner_id", team.ownerId).order("created_at", { ascending: false }).limit(MOST_TEAM_ITEMS),
    admin.from("team_members").select("id, member_email, member_user_id, access, status").eq("owner_id", team.ownerId).order("invited_at", { ascending: true }),
    team.standing === "viewer" ? Promise.resolve({ data: [], error: null }) : admin.from("team_log").select("id, who_name, what, about, at").eq("owner_id", team.ownerId).order("at", { ascending: false }).limit(MOST_LOG),
  ]);
  for (const r of [items, people, log]) if (r.error) throw r.error;
  const ids = [...new Set([team.ownerId, ...(items.data ?? []).map((i) => String(i.shared_by)), ...(people.data ?? []).flatMap((p) => (p.member_user_id ? [String(p.member_user_id)] : []))])];
  const names = new Map(await Promise.all(ids.map(async (id) => [id, nameOf(await person(admin, id))] as const)));
  return {
    owner: names.get(team.ownerId) ?? "",
    items: (items.data ?? []).map((i) => ({ id: String(i.id), kind: i.kind as TeamKind, title: String(i.title), by: names.get(String(i.shared_by)) ?? "", mine: String(i.shared_by) === userId, at: String(i.created_at), lets: isLets(i.lets) ? i.lets : null })),
    // Whoever only sees is not given everybody's address.
    people: (people.data ?? []).map((p) => ({ id: String(p.id), name: names.get(String(p.member_user_id)) ?? "", email: team.standing === "viewer" ? "" : String(p.member_email), access: p.access as Access, joined: p.status === "active" })),
    log: ((log.data ?? []) as { id: number; who_name: string; what: string; about: string; at: string }[]).map((l) => ({ id: String(l.id), who: l.who_name, what: l.what as TeamAct, about: l.about, at: l.at })),
  };
}

export async function note(admin: Admin, ownerId: string, who: User, what: TeamAct, about = ""): Promise<void> {
  const { error } = await admin.from("team_log").insert({ owner_id: ownerId, who: who.id, who_name: nameOf(who), what, about: about.slice(0, 200) });
  if (error) throw error;
}

/** The title of something, only if it is `userId`'s own. */
async function ownRow(admin: Admin, kind: TeamKind, id: string, userId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await admin.from(TABLE[kind]).select(COLUMNS[kind]).eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  const row = data as Record<string, unknown> | null;
  return row && (!ON_CANVAS.includes(kind) || row.kind === kind) ? { ...row, title: row.title ?? row.name } : null;
}
export async function share(admin: Admin, team: Team, user: User, kind: TeamKind, id: string): Promise<"ok" | "not_yours" | "there" | "full"> {
  const row = await ownRow(admin, kind, id, user.id);
  if (!row) return "not_yours";
  const { count } = await admin.from("team_items").select("id", { count: "exact", head: true }).eq("owner_id", team.ownerId);
  if ((count ?? 0) >= MOST_TEAM_ITEMS) return "full";
  const title = String(row.title ?? "").trim().slice(0, 200), { error } = await admin.from("team_items").insert({ owner_id: team.ownerId, shared_by: user.id, kind, item_id: id, title });
  if (error?.code === "23505") return "there";
  if (error) throw error;
  await note(admin, team.ownerId, user, "shared", title);
  return "ok";
}
/** The newest of the person's own that are not in the space yet. */
export async function mineFor(admin: Admin, team: Team, userId: string): Promise<{ kind: TeamKind; id: string; title: string; at: string }[]> {
  const { data: there, error } = await admin.from("team_items").select("kind, item_id").eq("owner_id", team.ownerId).eq("shared_by", userId);
  if (error) throw error;
  const has = new Set((there ?? []).map((t) => `${t.kind}:${t.item_id}`));
  const all = await Promise.all(TEAM_KINDS.map(async (kind) => {
    const read = admin.from(TABLE[kind]).select(`id, ${TITLE(kind)}, created_at`).eq("user_id", userId), { data, error: wrong } = await (ON_CANVAS.includes(kind) ? read.eq("kind", kind) : read).order("created_at", { ascending: false }).limit(30);
    if (notReady(wrong)) return [];
    if (wrong) throw wrong;
    return ((data ?? []) as unknown as { id: string; title?: string | null; name?: string | null; created_at: string }[]).map((r) => ({ kind, id: String(r.id), title: String(r.title ?? r.name ?? "").trim(), at: String(r.created_at) }));
  }));
  return all.flat().filter((x) => x.title && !has.has(`${x.kind}:${x.id}`)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
}
export type Named = { id: string; owner_id: string; shared_by: string; kind: TeamKind; item_id: string; title: string; created_at: string; lets: Lets };
export async function itemIn(admin: Admin, ownerId: string, id: string): Promise<Named | null> {
  const { data, error } = await admin.from("team_items").select("*").eq("id", id).eq("owner_id", ownerId).maybeSingle();
  if (error) throw error;
  return data ? ({ ...data, lets: isLets(data.lets) ? data.lets : "comment" } as Named) : null;
}
/** What the team may do with it (CO51.4). False when there is nowhere to write it yet. */
export async function setLets(admin: Admin, i: Named, who: User, lets: Lets): Promise<boolean> {
  const { error } = await admin.from("team_items").update({ lets }).eq("id", i.id).eq("owner_id", i.owner_id);
  if (notReady(error)) return false;
  if (error) throw error;
  await note(admin, i.owner_id, who, "lets", i.title);
  return true;
}
/** As the customer's page draws it (lib/client-link/store.ts), read as the one's who put it there, with pictures at the team's own address. */
export const asLink = (i: Named): LinkRow => ({ id: i.id, user_id: i.shared_by, kind: i.kind as Exclude<TeamKind, "project" | "whiteboard">, item_id: i.item_id, token: "", approved_at: null, approved_by: "", approved_mark: "", created_at: i.created_at });
export type Drawn = SharedItem & { /** A whiteboard is drawn whole, and has no parts to be spoken of one by one. */ board?: Board };
async function boardIn(admin: Admin, i: Named): Promise<Drawn | null> {
  const row = await ownRow(admin, "whiteboard", i.item_id, i.shared_by), board = row ? readBoard(row.content) : null;
  return board && { title: String(row!.title ?? board.title), parts: [], deck: null, board };
}
/** `inside`: the key of a thing of a common project (src/lib/team/project.ts), which its pictures are asked by. */
export const drawn = async (admin: Admin, i: Named, inside = ""): Promise<Drawn | null> => (i.kind === "project" ? null : i.kind === "whiteboard" ? boardIn(admin, i) : itemOf(admin, asLink(i), (part) => `/api/team/picture?item=${i.id}&part=${part}${inside && `&thing=${encodeURIComponent(inside)}`}`));

/** A copy in `toUser`'s own account. */
export async function copyTo(admin: Admin, i: Pick<Named, "kind" | "item_id" | "shared_by" | "title">, toUser: string): Promise<string | null> {
  const row = i.kind === "project" ? null : await ownRow(admin, i.kind, i.item_id, i.shared_by);
  if (!row || i.kind === "project") return null;
  const { data, error } = await admin.from(TABLE[i.kind]).insert({ user_id: toUser, ...copyOf(i.kind, row, String(row.title ?? i.title).slice(0, 120)) }).select("id").single();
  if (error || !data) throw error ?? new Error("no row");
  return String(data.id);
}
/** Somebody leaves: what they had put in the space stays with the team, as the owner's copies, and their own stays theirs. */
export async function keepFor(admin: Admin, ownerId: string, memberId: string, keepProject: (admin: Admin, i: Named, toUser: string) => Promise<string | null>): Promise<number> {
  const { data, error } = await admin.from("team_items").select("*").eq("owner_id", ownerId).eq("shared_by", memberId);
  if (notReady(error)) return 0;
  if (error) throw error;
  let kept = 0;
  for (const i of (data ?? []) as Named[]) {
    const copy = i.kind === "project" ? await keepProject(admin, i, ownerId) : await copyTo(admin, i, ownerId);
    const done = copy ? await admin.from("team_items").update({ shared_by: ownerId, item_id: copy }).eq("id", i.id).eq("owner_id", ownerId) : await admin.from("team_items").delete().eq("id", i.id).eq("owner_id", ownerId);
    if (done.error) throw done.error;
    if (copy) kept++;
  }
  return kept;
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export async function newLink(admin: Admin, team: Team, user: User, access: Access): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const { error } = await admin.from("team_invite_links").insert({ owner_id: team.ownerId, created_by: user.id, token_hash: hash(token), access, expires_at: new Date(Date.now() + LINK_DAYS * 86_400_000).toISOString() });
  if (error) throw error;
  await note(admin, team.ownerId, user, "invited");
  return token;
}
export async function linkOf(admin: Admin, token: string): Promise<{ id: string; owner_id: string; created_by: string; access: Access; expires_at: string; used_at: string | null } | null> {
  const { data, error } = await admin.from("team_invite_links").select("id, owner_id, created_by, access, expires_at, used_at").eq("token_hash", hash(token)).maybeSingle();
  if (notReady(error)) return null;
  if (error) throw error;
  return data as never;
}
export const nameFor = async (admin: Admin, userId: string): Promise<string> => nameOf(await person(admin, userId));
