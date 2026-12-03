import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { NOTE_COLUMNS, NOTE_LIMITS, checkNoteInput, readNote, titleFromBody } from "@/lib/notes/notes";

export const dynamic = "force-dynamic";

/**
 * NOTES: the list, and a new one. Table and rules:
 * supabase/migrations/20261203000000_user_notes.sql (RLS: the person's own
 * rows only). Behind the switch "user-notes". Answers carry a `code`; the
 * screen (components/notes/notes-shell.tsx) says it in the reader's language.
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
    if (!(await isFeatureOn("user-notes", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
    const { data, error } = await supabase
      .from("user_notes")
      .select(NOTE_COLUMNS)
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(NOTE_LIMITS.list);
    if (error) {
      logApiError("/api/notes", error, { userId: user.id });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, notes: (data ?? []).map((r) => readNote(r as Record<string, unknown>)) });
  } catch (err) {
    logApiError("/api/notes", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, user } = await signedIn();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("user-notes", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
    // A person writes notes by hand and Pilot one per Confirm: 120 an hour
    // is far above either, and stops a loop filling the table.
    const { allowed } = await checkRateLimit({ scope: "notes_create", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    const checked = checkNoteInput(await request.json().catch(() => null), false);
    if (!checked.ok) return NextResponse.json({ ok: false, code: checked.reason }, { status: 400 });
    const fields = checked.fields;
    const row = { ...fields, title: fields.title || titleFromBody(fields.body ?? ""), user_id: user.id };
    const { data, error } = await supabase.from("user_notes").insert(row).select(NOTE_COLUMNS).single();
    if (error || !data) {
      logApiError("/api/notes", error, { userId: user.id, stage: "insert" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, note: readNote(data as Record<string, unknown>) });
  } catch (err) {
    logApiError("/api/notes", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
