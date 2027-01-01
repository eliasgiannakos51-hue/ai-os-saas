import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { TAKE_COLUMNS, round, stopAll, type ProjectRow, type TakeRow } from "@/lib/footage/make";
import { SPEECH_KINDS, applySpeechEdit, readSpeech } from "@/lib/footage/speech";
import { showSpeech } from "@/lib/footage/speak";
import { isOurs } from "@/lib/footage/voices";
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
  const { data } = await supabase.from("footage_projects").select("*").eq("id", id).eq("user_id", user.id).in("kind", [...SPEECH_KINDS]).maybeSingle();
  if (!data) return { no: refuse("not_found", 404) };
  const project = data as ProjectRow;
  if (!(await isFeatureOn(project.kind === "avatar" ? "avatar-stage" : "audio-stage", user))) return { no: refuse("not_enabled", 404) };
  return { no: null, supabase, user, project };
}

/** As it is now. A presenter's clips that are being made are looked at on the way. */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const m = await mine(id);
  if (m.no) return m.no;
  try {
    if (m.project.kind === "avatar") await round(m.user, m.project, { pictures: false });
    const project = await showSpeech(m.project);
    return project ? NextResponse.json({ ok: true, project }) : refuse("not_found", 404);
  } catch (err) {
    logApiError("/api/speech/[id]", err, { stage: "read" });
    return refuse("failed", 500);
  }
}

/** What is changed by hand, free: a line's own words, who says it, a line more or less, a voice, the tone. */
export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const m = await mine(id);
  if (m.no) return m.no;
  const body = (await request.json().catch(() => null)) as { edit?: { what?: unknown; voice?: { id?: unknown } }; stop?: unknown } | null;
  if (body?.stop === true) {
    const { data } = await m.supabase.from("footage_takes").select(TAKE_COLUMNS).eq("project_id", id).eq("user_id", m.user.id).in("status", ["waiting", "working"]);
    await stopAll((data ?? []) as TakeRow[]);
    return NextResponse.json({ ok: true, project: await showSpeech(m.project) });
  }
  const plan = readSpeech({ ...(m.project.plan as object), kind: m.project.kind });
  const next = plan && body?.edit ? applySpeechEdit(plan, body.edit) : null;
  if (!next) return refuse("invalid_body", 400);
  try {
    if (body?.edit?.what === "voice" && !(await isOurs(String(body.edit.voice?.id ?? "")))) return refuse("invalid_body", 400);
    const { data, error } = await m.supabase.from("footage_projects").update({ plan: next }).eq("id", id).eq("user_id", m.user.id).select("*").maybeSingle();
    if (error || !data) throw error ?? new Error("no row");
    return NextResponse.json({ ok: true, project: await showSpeech(data as ProjectRow) });
  } catch (err) {
    logApiError("/api/speech/[id]", err, { stage: "edit" });
    return refuse("failed", 500);
  }
}

export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const m = await mine(id);
  if (m.no) return m.no;
  try {
    const { data } = await m.supabase.from("footage_takes").select(TAKE_COLUMNS).eq("project_id", id).eq("user_id", m.user.id).limit(1000);
    await stopAll((data ?? []) as TakeRow[]);
    const { error } = await m.supabase.from("footage_projects").delete().eq("id", id).eq("user_id", m.user.id);
    if (error) throw error;
    if (!(await removePictures(((data ?? []) as TakeRow[]).flatMap((t) => (t.path ? [t.path] : []))))) logApiError("/api/speech/[id]", new Error("files left behind"), { stage: "delete", project: id });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/speech/[id]", err, { stage: "delete" });
    return refuse("failed", 500);
  }
}
