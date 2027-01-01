import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { applyEdit } from "@/lib/footage/plan";
import { TAKE_COLUMNS, carry, planOf, round, show, stopAll, type ProjectRow, type TakeRow } from "@/lib/footage/make";
import { UUID, refuse, removePictures } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";
// A finished clip is fetched from the provider and kept within one of these.
export const maxDuration = 300; // @function-limit 300

async function mine(id: string): Promise<{ no: NextResponse } | { no: null; supabase: SupabaseClient; user: User; project: ProjectRow }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { no: refuse("not_signed_in", 401) };
  if (!UUID.test(id)) return { no: refuse("not_found", 404) };
  const { data } = await supabase.from("footage_projects").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!data) return { no: refuse("not_found", 404) };
  const project = data as ProjectRow;
  if (!(await isFeatureOn(project.kind === "film" ? "film-stage" : "video-stage", user))) return { no: refuse("not_enabled", 404) };
  return { no: null, supabase, user, project };
}

/** The video as it is now. What is being made is looked at on the way: an open page that asks is enough to finish it. */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const m = await mine(id);
  if (m.no) return m.no;
  try {
    await round(m.user, m.project, { pictures: false });
    const project = await show(m.project);
    return project ? NextResponse.json({ ok: true, project }) : refuse("not_found", 404);
  } catch (err) {
    logApiError("/api/footage/[id]", err, { stage: "look" });
    return refuse("failed", 500);
  }
}

/** What is changed by hand, and is free (lib/footage/plan.ts, applyEdit); or everything that waits, stopped. */
export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const m = await mine(id);
  if (m.no) return m.no;
  const body = (await request.json().catch(() => null)) as { edit?: unknown; stop?: unknown; title?: unknown } | null;
  const plan = planOf(m.project);
  if (!body || !plan) return refuse("invalid_body", 400);
  try {
    if (body.stop === true) {
      const { data } = await m.supabase.from("footage_takes").select(TAKE_COLUMNS).eq("project_id", id).eq("user_id", m.user.id).in("status", ["waiting", "working"]);
      await stopAll((data ?? []) as TakeRow[]);
      return NextResponse.json({ ok: true, project: await show(m.project) });
    }
    const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 120) : m.project.title;
    const next = body.edit === undefined ? plan : applyEdit(plan, body.edit);
    if (!next) return refuse("invalid_body", 400);
    const { data, error } = await m.supabase.from("footage_projects").update({ plan: next, title }).eq("id", id).eq("user_id", m.user.id).select("*").maybeSingle();
    if (error || !data) throw error ?? new Error("no row");
    await carry(data as ProjectRow, plan, next);
    return NextResponse.json({ ok: true, project: await show(data as ProjectRow) });
  } catch (err) {
    logApiError("/api/footage/[id]", err, { stage: "edit" });
    return refuse("failed", 500);
  }
}

/** The video, and every file of it. */
export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const m = await mine(id);
  if (m.no) return m.no;
  try {
    const { data } = await m.supabase.from("footage_takes").select(TAKE_COLUMNS).eq("project_id", id).eq("user_id", m.user.id).limit(1000);
    const takes = (data ?? []) as TakeRow[];
    await stopAll(takes);
    const { error } = await m.supabase.from("footage_projects").delete().eq("id", id).eq("user_id", m.user.id);
    if (error) throw error;
    const files = new Set([...(planOf(m.project)?.photos ?? []), ...takes.flatMap((t) => (t.path ? [t.path] : []))]);
    if (!(await removePictures([...files]))) logApiError("/api/footage/[id]", new Error("files left behind"), { stage: "delete", project: id });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/footage/[id]", err, { stage: "delete" });
    return refuse("failed", 500);
  }
}
