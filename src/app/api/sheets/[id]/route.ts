import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { MAX_SHEET_TITLE, readBooks } from "@/lib/sheets/saved";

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
  return NextResponse.json({ ok: true, sheet: { ...data, books: readBooks(data.books) ?? { 1: {} } } });
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const o = await opened(context);
  if ("error" in o) return o.error;
  // Saved a second or two after typing stops: 1200 an hour is a full day's
  // steady work, and stops a loop.
  const { allowed } = await checkRateLimit({ scope: "sheets_save", identifier: o.user.id, maxAttempts: 1200, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { title?: unknown; books?: unknown } | null;
  const books = readBooks(body?.books);
  if (!books) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, MAX_SHEET_TITLE) : "";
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
