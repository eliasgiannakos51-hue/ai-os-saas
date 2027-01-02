import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { loadProjectDetail } from "@/lib/projects/load-project-detail";
import { IN_PROJECT, PROJECTS_TABLE, type ProjectMemberView } from "@/lib/projects/project";
import { copyTo, type Named } from "@/lib/team/space-store";
import { INSIDE, type TeamKind } from "@/lib/team/space";

/**
 * A PROJECT THAT A TEAM HAS IN COMMON (docs/QUEUE.md TM46.3; the switch "team-space"): what it is for, its notes, and everything in it
 * by name. What is a document, a presentation, a sheet or a dashboard is opened from there, drawn as the same thing is when it is
 * common by itself. WHAT IS IN IT IS ASKED EACH TIME: a thing that its person took out of the project a moment ago is
 * not opened from it, whoever still has its address.
 */
type Admin = ReturnType<typeof createAdminClient>;
export type Thing = { key: string; title: string; kind: string | null; titleKey: string; at: string; /** Whether it opens from here. */ opens: boolean };
export type CommonProject = { name: string; goal: string; notes: string; things: Thing[] };
const kindOf = (m: Pick<ProjectMemberView, "kind">): TeamKind | null => (m.kind && Object.hasOwn(INSIDE, m.kind) ? INSIDE[m.kind] : null);

/** As `loadProjectDetail` reads it for the page behind a project's own link: every row the owner's of the project. */
async function read(admin: Admin, item: Named) {
  const detail = item.kind === "project" ? await loadProjectDetail(admin as never, item.item_id) : null;
  if (!detail) return null;
  const { data, error } = await admin.from("projects").select("id").eq("id", item.item_id).eq("user_id", item.shared_by).maybeSingle();
  if (error) throw error;
  return data ? detail : null;
}
export async function commonProject(admin: Admin, item: Named): Promise<CommonProject | null> {
  const detail = await read(admin, item);
  return detail && {
    name: detail.header.name, goal: detail.header.goal ?? "", notes: detail.header.notes ?? "",
    things: detail.members.map((m) => ({ key: `${kindOf(m) ?? m.table}:${m.id}`, title: m.headline, kind: m.kind, titleKey: m.titleKey, at: m.createdAt, opens: kindOf(m) !== null })),
  };
}
const KEY = /^([a-z]+):([0-9a-f-]{36})$/i;
/** One thing of it, as if it were common by itself, or null when it is not in the project now. */
export async function thingIn(admin: Admin, item: Named, key: string): Promise<Named | null> {
  const asked = KEY.exec(key), detail = asked ? await read(admin, item) : null, m = detail?.members.find((x) => x.id === asked![2] && kindOf(x) === asked![1]);
  // Seen, and not written in: what several write at once is a thing that was put in the space by its own name.
  return m ? { ...item, kind: kindOf(m)!, item_id: m.id, title: m.headline, lets: "see" } : null;
}

/** Somebody leaves: the project stays with the team, with a copy of each thing in it that can be copied, as the owner's. */
export async function keepProject(admin: Admin, item: Named, toUser: string): Promise<string | null> {
  const detail = await read(admin, item);
  if (!detail) return null;
  const { data, error } = await admin.from("projects").insert({ user_id: toUser, name: detail.header.name, goal: detail.header.goal, notes: detail.header.notes, status: detail.header.status }).select("id").single();
  if (error || !data) throw error ?? new Error("no row");
  for (const m of detail.members) {
    const kind = kindOf(m), copy = kind && (await copyTo(admin, { kind, item_id: m.id, shared_by: item.shared_by, title: m.headline }, toUser));
    if (!copy) continue;
    const { error: unlinked } = await admin.from("entity_links").insert({ user_id: toUser, source_table: m.table, source_id: copy, target_table: PROJECTS_TABLE, target_id: data.id, relationship_type: IN_PROJECT });
    if (unlinked) throw unlinked;
  }
  return String(data.id);
}
