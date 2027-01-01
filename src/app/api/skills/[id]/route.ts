import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isUuid } from "@/lib/projects/project";
import { toSkill } from "@/lib/skills/load";
import { cleanSkill, readVersions, withVersion } from "@/lib/skills/write";

async function open(id: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { refused: NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 }) };
  if (!(await isFeatureOn("skills-stage", user))) return { refused: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 }) };
  if (!isUuid(id)) return { refused: NextResponse.json({ ok: false, code: "not_found" }, { status: 404 }) };
  const { allowed } = await checkRateLimit({ scope: "skills_write", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return { refused: NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 }) };
  return { supabase, user };
}

/** What it said before, newest first. */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, o = await open(id);
  if (o.refused) return o.refused;
  const { data, error } = await o.supabase.from("user_skills").select("*").eq("id", id).eq("user_id", o.user.id).maybeSingle();
  if (error) { logApiError("/api/skills/[id]", error); return NextResponse.json({ ok: false, code: "failed" }, { status: 500 }); }
  return data ? NextResponse.json({ ok: true, skill: toSkill(data), versions: readVersions((data as { versions?: unknown }).versions) }) : NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
}

/** Changed, or only followed and not followed. The words it had are kept, ten times back (lib/skills/write.ts). */
export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, o = await open(id);
  if (o.refused) return o.refused;
  try {
    const body = (await request.json().catch(() => null)) as { enabled?: unknown; skill?: unknown } | null;
    const { data: was, error: unread } = await o.supabase.from("user_skills").select("*").eq("id", id).eq("user_id", o.user.id).maybeSingle();
    if (unread) throw unread;
    if (!was) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    const now = new Date().toISOString(), change: Record<string, unknown> = { updated_at: now };
    let removed = 0;
    if (typeof body?.enabled === "boolean") change.enabled = body.enabled;
    if (body?.skill !== undefined) {
      const read = cleanSkill(body.skill);
      if (!read) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
      removed = read.removed;
      Object.assign(change, { name: read.body.name, when_used: read.body.whenUsed, steps: read.body.steps, versions: withVersion((was as { versions?: unknown }).versions, toSkill(was), read.body, now) });
    }
    if (Object.keys(change).length === 1) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    const { data, error } = await o.supabase.from("user_skills").update(change).eq("id", id).eq("user_id", o.user.id).select("*").single();
    if (error || !data) throw error ?? new Error("no row");
    return NextResponse.json({ ok: true, skill: toSkill(data), versions: readVersions((data as { versions?: unknown }).versions), removed });
  } catch (err) {
    logApiError("/api/skills/[id]", err, { userId: o.user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, o = await open(id);
  if (o.refused) return o.refused;
  const { error } = await o.supabase.from("user_skills").delete().eq("id", id).eq("user_id", o.user.id);
  if (error) { logApiError("/api/skills/[id]", error, { userId: o.user.id }); return NextResponse.json({ ok: false, code: "failed" }, { status: 500 }); }
  return NextResponse.json({ ok: true });
}
