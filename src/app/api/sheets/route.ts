import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { MAX_SHEET_TITLE, SAVED_SHEETS_LIST, readBooks } from "@/lib/sheets/saved";

export const dynamic = "force-dynamic";

/**
 * SAVED SHEETS: the list, and a new workbook (2026-12-19). Table and rules:
 * supabase/migrations/20261221000001_user_sheets.sql (RLS: the person's own
 * rows only). Behind "sheets-tool". The books are re-read by readBooks
 * (src/lib/sheets/saved.ts) before anything is stored.
 */
async function signedIn() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function GET() {
  try {
    const { supabase, user } = await signedIn();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("sheets-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
    const { data, error } = await supabase
      .from("user_sheets")
      .select("id, title, updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(SAVED_SHEETS_LIST);
    if (error) {
      logApiError("/api/sheets", error, { userId: user.id });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, sheets: data ?? [] });
  } catch (err) {
    logApiError("/api/sheets", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, user } = await signedIn();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("sheets-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
    // A new workbook is made once per sheet a person starts: 120 an hour is far above that.
    const { allowed } = await checkRateLimit({ scope: "sheets_create", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    const body = (await request.json().catch(() => null)) as { title?: unknown; books?: unknown } | null;
    const books = readBooks(body?.books);
    if (!books) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    const title = typeof body?.title === "string" ? body.title.trim().slice(0, MAX_SHEET_TITLE) : "";
    const { data, error } = await supabase.from("user_sheets").insert({ user_id: user.id, title, books }).select("id, title, updated_at").single();
    if (error || !data) {
      logApiError("/api/sheets", error, { userId: user.id, stage: "insert" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, sheet: data });
  } catch (err) {
    logApiError("/api/sheets", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
