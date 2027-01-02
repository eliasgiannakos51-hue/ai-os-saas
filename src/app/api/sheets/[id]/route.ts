import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { MAX_SHEET_TITLE, readBooks } from "@/lib/sheets/saved";
import { SITTING_MINUTES, keepVersion } from "@/lib/work/versions";
import { createAdminClient } from "@/lib/supabase/admin";
import { commonOf } from "@/lib/team/together-store";

export const dynamic = "force-dynamic";

/**
 * ONE SAVED WORKBOOK: open it, save it again as it changes, delete it
 * (2026-12-19). The person's own client, so RLS answers "is this yours"
 * (supabase/migrations/20261221000001_user_sheets.sql); every query also
 * names the user, belt and braces.
 */
async function opened(context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 }) } as const;
  if (!(await isFeatureOn("sheets-tool", user))) return { error: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 }) } as const;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: NextResponse.json({ ok: false, code: "not_found" }, { status: 404 }) } as const;
  return { supabase, user, id } as const;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const o = await opened(context);
  if ("error" in o) return o.error;
  const { data, error } = await o.supabase.from("user_sheets").select("id, title, books, updated_at").eq("id", o.id).eq("user_id", o.user.id).maybeSingle();
  if (error) {
    logApiError("/api/sheets/[id]", error, { stage: "read" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  // One that the team writes too is written where it is put together with what the others make (docs/QUEUE.md CO51.1).
  const common = await commonOf(createAdminClient, o.user, "sheet", o.id);
  return NextResponse.json({ ok: true, sheet: { ...data, books: readBooks(data.books) ?? { 1: {} } }, ...(common ? { item: common.id } : {}) });
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const o = await opened(context);
  if ("error" in o) return o.error;
  // Saved a second or two after typing stops: 1200 an hour is a full day's
  // steady work, and stops a loop.
  const { allowed } = await checkRateLimit({ scope: "sheets_save", identifier: o.user.id, maxAttempts: 1200, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { title?: unknown; books?: unknown; note?: unknown } | null;
  const books = readBooks(body?.books);
  if (!books) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, MAX_SHEET_TITLE) : "";
  // The whole book, over whatever the others have made of it since: refused, and the page takes what was made here to where it is put together.
  const common = await commonOf(createAdminClient, o.user, "sheet", o.id);
  if (common) return NextResponse.json({ ok: false, code: "together", item: common.id }, { status: 409 });
  // What was there is kept before it is written over: always before a change by words, and once in
  // ten minutes of work by hand (src/lib/work/versions.ts).
  if (await isFeatureOn("sheets-stage", o.user)) {
    const note = typeof body?.note === "string" ? body.note : "";
    const { data: before } = await o.supabase.from("user_sheets").select("title, books").eq("id", o.id).eq("user_id", o.user.id).maybeSingle();
    if (before && JSON.stringify(before.books) !== JSON.stringify(books)) await keepVersion(o.supabase, { userId: o.user.id, tool: "sheets", itemId: o.id, title: String(before.title ?? ""), content: before.books, note, everyMinutes: note ? undefined : SITTING_MINUTES });
  }
  const { data, error } = await o.supabase
    .from("user_sheets")
    .update({ title, books, updated_at: new Date().toISOString() })
    .eq("id", o.id)
    .eq("user_id", o.user.id)
    .select("id, title, updated_at")
    .maybeSingle();
  if (error) {
    logApiError("/api/sheets/[id]", error, { stage: "save" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, sheet: data });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const o = await opened(context);
  if ("error" in o) return o.error;
  const { error } = await o.supabase.from("user_sheets").delete().eq("id", o.id).eq("user_id", o.user.id);
  if (error) {
    logApiError("/api/sheets/[id]", error, { stage: "delete" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
