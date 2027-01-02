import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { commonOf } from "@/lib/team/together-store";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { MAX_CANVAS_TITLE, isCanvasKind, readContent } from "@/lib/canvases/saved";

export const dynamic = "force-dynamic";

/**
 * ONE SAVED WHITEBOARD OR DASHBOARD: open it, save it as it changes,
 * delete it (2026-12-23). The person's own client, so RLS answers «is this
 * yours» (supabase/migrations/20261225000000_user_canvases.sql); every
 * query also names the user. The row's kind decides its switch.
 */
const SWITCH = { whiteboard: "whiteboard-tool", dashboard: "dashboards-tool" } as const;

async function opened(context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 }) } as const;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: NextResponse.json({ ok: false, code: "not_found" }, { status: 404 }) } as const;
  const { data, error } = await supabase.from("user_canvases").select("id, kind, title, content, updated_at").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (error) {
    logApiError("/api/canvases/[id]", error, { stage: "read" });
    return { error: NextResponse.json({ ok: false, code: "failed" }, { status: 500 }) } as const;
  }
  if (!data || !isCanvasKind(data.kind)) return { error: NextResponse.json({ ok: false, code: "not_found" }, { status: 404 }) } as const;
  if (!(await isFeatureOn(SWITCH[data.kind], user))) return { error: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 }) } as const;
  return { supabase, user, row: { ...data, kind: data.kind } } as const;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const o = await opened(context);
  if ("error" in o) return o.error;
  // One that the team draws on too is opened where it is put together with what the others make (docs/QUEUE.md CO51.1).
  const common = o.row.kind === "whiteboard" ? await commonOf(createAdminClient, o.user, "whiteboard", o.row.id) : null;
  return NextResponse.json({ ok: true, canvas: { ...o.row, content: readContent(o.row.kind, o.row.content) }, ...(common ? { item: common.id } : {}) });
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const o = await opened(context);
  if ("error" in o) return o.error;
  // Saved a second or two after a change: 1200 an hour is a full day's steady work, and stops a loop.
  const { allowed } = await checkRateLimit({ scope: "canvases_save", identifier: o.user.id, maxAttempts: 1200, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { title?: unknown; content?: unknown } | null;
  const common = o.row.kind === "whiteboard" ? await commonOf(createAdminClient, o.user, "whiteboard", o.row.id) : null;
  if (common) return NextResponse.json({ ok: false, code: "together", item: common.id }, { status: 409 });
  const content = readContent(o.row.kind, body?.content);
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, MAX_CANVAS_TITLE) : o.row.title;
  const { data, error } = await o.supabase
    .from("user_canvases")
    .update({ title, content, updated_at: new Date().toISOString() })
    .eq("id", o.row.id)
    .eq("user_id", o.user.id)
    .select("id, title, updated_at")
    .maybeSingle();
  if (error) {
    logApiError("/api/canvases/[id]", error, { stage: "save" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, canvas: data });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const o = await opened(context);
  if ("error" in o) return o.error;
  const { error } = await o.supabase.from("user_canvases").delete().eq("id", o.row.id).eq("user_id", o.user.id);
  if (error) {
    logApiError("/api/canvases/[id]", error, { stage: "delete" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
