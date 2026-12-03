import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { NOTE_COLUMNS, checkNoteInput, readNote } from "@/lib/notes/notes";

export const dynamic = "force-dynamic";

/**
 * ONE NOTE: edit or delete. The person's own only — RLS
 * (supabase/migrations/20261203000000_user_notes.sql) and the user_id
 * filter below both say so. Behind the switch "user-notes".
 */
type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function signedIn() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function PATCH(request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!UUID.test(id)) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    const { supabase, user } = await signedIn();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("user-notes", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
    const checked = checkNoteInput(await request.json().catch(() => null), true);
    if (!checked.ok) return NextResponse.json({ ok: false, code: checked.reason }, { status: 400 });
    const { data, error } = await supabase
      .from("user_notes")
      .update({ ...checked.fields, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", user.id)
      .select(NOTE_COLUMNS)
      .maybeSingle();
    if (error) {
      logApiError("/api/notes/[id]", error, { userId: user.id, stage: "update" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, note: readNote(data as Record<string, unknown>) });
  } catch (err) {
    logApiError("/api/notes/[id]", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!UUID.test(id)) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    const { supabase, user } = await signedIn();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("user-notes", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
    const { error, count } = await supabase.from("user_notes").delete({ count: "exact" }).eq("id", id).eq("user_id", user.id);
    if (error) {
      logApiError("/api/notes/[id]", error, { userId: user.id, stage: "delete" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    if (!count) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/notes/[id]", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
