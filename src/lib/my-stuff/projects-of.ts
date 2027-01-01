import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logApiError } from "@/lib/log-error";
import { IN_PROJECT, PROJECTS_TABLE } from "@/lib/projects/project";

/** One project a thing is in, by `<table>:<id>`, the key of a row of My Stuff. */
export type InProjects = Record<string, { id: string; name: string }>;
const MOST_LINKS = 2_000;

/**
 * Which project everything is in, for the column of that name (docs/design/approved/01-MyStuff.png).
 * A thing in two projects says the one it was put in last. A list that cannot be read is an
 * empty column and not a page that fails: what the things are does not hang on it.
 */
export async function projectsOf(supabase: SupabaseClient, userId: string): Promise<InProjects> {
  const [links, projects] = await Promise.all([
    supabase.from("entity_links").select("source_table, source_id, target_table, target_id, created_at").eq("user_id", userId).eq("relationship_type", IN_PROJECT).order("created_at", { ascending: true }).limit(MOST_LINKS),
    supabase.from("projects").select("id, name").eq("user_id", userId).limit(500),
  ]);
  if (links.error || projects.error) logApiError("my-stuff:projects-of", links.error ?? projects.error);
  const names = new Map((projects.data ?? []).map((p) => [String(p.id), String(p.name ?? "")]));
  const out: InProjects = {};
  for (const l of links.data ?? []) {
    // A link may be written from either of its ends.
    const [project, table, id] = l.target_table === PROJECTS_TABLE ? [l.target_id, l.source_table, l.source_id] : [l.source_id, l.target_table, l.target_id];
    const name = names.get(String(project));
    if (name !== undefined && table !== PROJECTS_TABLE) out[`${table}:${id}`] = { id: String(project), name };
  }
  return out;
}
