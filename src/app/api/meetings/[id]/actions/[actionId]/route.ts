import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { isUuid } from "@/lib/projects/project";

export const dynamic = "force-dynamic";

/** Done, or not yet: the box beside an action that was kept (docs/design/approved/03-Meetings.png). */
export async function PATCH(request: Request, props: { params: Promise<{ id: string; actionId: string }> }) {
  const { id, actionId } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "unauthenticated" }, { status: 401 });
  if (!(await isFeatureOn("meeting-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { done?: unknown } | null;
  if (typeof body?.done !== "boolean") return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
  if (!isUuid(id) || !isUuid(actionId)) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  try {
    const { data, error } = await supabase.from("meeting_actions").update({ done: body.done }).eq("id", actionId).eq("meeting_id", id).eq("user_id", user.id).select("id, done").maybeSingle();
    if (error) throw error;
    return data ? NextResponse.json({ ok: true, done: data.done }) : NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  } catch (err) {
    logApiError("/api/meetings/[id]/actions/[actionId]", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
