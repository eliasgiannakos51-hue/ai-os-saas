import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { readChatBody, tableMissing } from "@/lib/iowork/chats";

export const dynamic = "force-dynamic";

/**
 * THE IOWORK CONVERSATIONS (supabase/migrations/20261208000000_iowork_chats.sql),
 * with the person's own session: the table's owner-only policies are the
 * boundary. GET lists them, newest first; POST starts one.
 *
 * Before the migration is run the page still works on the conversation
 * open in its browser: these answer `migration_missing` and the page keeps
 * that conversation locally instead of failing.
 */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });
  const { data, error } = await supabase
    .from("iowork_chats")
    .select("id, title, updated_at")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) {
    if (tableMissing(error)) return NextResponse.json({ ok: false, code: "migration_missing" }, { status: 503 });
    logApiError("/api/iowork/chats", error, { stage: "list" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, chats: data ?? [] });
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });
    const body = readChatBody(await request.json().catch(() => null));
    if (!body) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    // What bounds the rows: a new conversation is one press of «Νέα
    // συζήτηση» and a first message; 60 an hour is far past any person.
    const { allowed } = await checkRateLimit({ scope: "iowork_chat", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });
    const { data, error } = await supabase
      .from("iowork_chats")
      .insert({ user_id: user.id, title: body.title ?? "IOWork", messages: body.messages ?? [] })
      .select("id")
      .single();
    if (error || !data) {
      if (tableMissing(error)) return NextResponse.json({ ok: false, code: "migration_missing" }, { status: 503 });
      logApiError("/api/iowork/chats", error, { stage: "insert" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, id: data.id });
  } catch (err) {
    logApiError("/api/iowork/chats", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
