import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { readChatBody, tableMissing } from "@/lib/iowork/chats";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** One IOWork conversation: read it, save it, delete it — the person's own only (owner-only policies). */
async function signedIn() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, refuse: NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 }) };
  if (!(await isFeatureOn("iowork-tool", user))) return { supabase, user: null, refuse: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 }) };
  return { supabase, user, refuse: null };
}

export async function GET(_request: Request, { params }: Ctx) {
  const { supabase, user, refuse } = await signedIn();
  if (refuse || !user) return refuse;
  const { id } = await params;
  const { data, error } = await supabase.from("iowork_chats").select("id, title, messages, updated_at").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (error && tableMissing(error)) return NextResponse.json({ ok: false, code: "migration_missing" }, { status: 503 });
  if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, chat: data });
}

export async function PUT(request: Request, { params }: Ctx) {
  try {
    const { supabase, user, refuse } = await signedIn();
    if (refuse || !user) return refuse;
    const { id } = await params;
    const body = readChatBody(await request.json().catch(() => null));
    if (!body) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.title !== undefined) patch.title = body.title;
    if (body.messages !== undefined) patch.messages = body.messages;
    const { data, error } = await supabase.from("iowork_chats").update(patch).eq("id", id).eq("user_id", user.id).select("id");
    if (error) {
      if (tableMissing(error)) return NextResponse.json({ ok: false, code: "migration_missing" }, { status: 503 });
      logApiError("/api/iowork/chats/[id]", error, { stage: "update" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    if (!data || data.length === 0) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/iowork/chats/[id]", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { supabase, user, refuse } = await signedIn();
  if (refuse || !user) return refuse;
  const { id } = await params;
  const { error } = await supabase.from("iowork_chats").delete().eq("id", id).eq("user_id", user.id);
  if (error) {
    if (tableMissing(error)) return NextResponse.json({ ok: false, code: "migration_missing" }, { status: 503 });
    logApiError("/api/iowork/chats/[id]", error, { stage: "delete" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
