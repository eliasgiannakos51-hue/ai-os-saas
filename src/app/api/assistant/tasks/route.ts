import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { isMissingTable } from "@/lib/assistant/missing-table";
import { TASK_TITLE_MAX, readTask } from "@/lib/assistant/tasks";

export const dynamic = "force-dynamic";

/**
 * THE ASSISTANT'S TASKS: list, add, change, delete. Table and rules:
 * supabase/migrations/20261231000000_assistant_tasks.sql (RLS: the person's
 * own rows only). Until that has been run every answer is `code: "not_ready"`
 * and components/assistant/use-tasks.ts keeps them on the device.
 */
const COLUMNS = "id, title, due_at, timed, done, created_at";
const LIST_MAX = 300;

async function opened() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { refused: NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 }) } as const;
  if (!(await isFeatureOn("assistant-tool", user))) return { refused: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 }) } as const;
  return { supabase, user } as const;
}

function failed(error: { code?: string; message?: string } | null, stage: string) {
  if (isMissingTable(error)) return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
  logApiError("/api/assistant/tasks", error, { stage });
  return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
}

const isoOrNull = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);

export async function GET() {
  const o = await opened();
  if ("refused" in o) return o.refused;
  const { data, error } = await o.supabase.from("assistant_tasks").select(COLUMNS).eq("user_id", o.user.id).order("created_at", { ascending: false }).limit(LIST_MAX);
  if (error) return failed(error, "list");
  return NextResponse.json({ ok: true, tasks: (data ?? []).map(readTask).filter(Boolean) });
}

export async function POST(request: Request) {
  const o = await opened();
  if ("refused" in o) return o.refused;
  const { allowed } = await checkRateLimit({ scope: "assistant_tasks", identifier: o.user.id, maxAttempts: 200, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, TASK_TITLE_MAX) : "";
  if (!title) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
  const dueAt = isoOrNull(body?.dueAt);
  const { data, error } = await o.supabase
    .from("assistant_tasks")
    .insert({ user_id: o.user.id, title, due_at: dueAt, timed: dueAt !== null && body?.timed === true, done: body?.done === true })
    .select(COLUMNS)
    .single();
  if (error || !data) return failed(error, "insert");
  return NextResponse.json({ ok: true, task: readTask(data) });
}

export async function PATCH(request: Request) {
  const o = await opened();
  if ("refused" in o) return o.refused;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (typeof body?.id !== "string" || typeof body.done !== "boolean") return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
  const { data, error } = await o.supabase
    .from("assistant_tasks")
    .update({ done: body.done, done_at: body.done ? new Date().toISOString() : null })
    .eq("id", body.id)
    .eq("user_id", o.user.id)
    .select(COLUMNS)
    .maybeSingle();
  if (error) return failed(error, "update");
  if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, task: readTask(data) });
}

export async function DELETE(request: Request) {
  const o = await opened();
  if ("refused" in o) return o.refused;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!id) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
  const { error } = await o.supabase.from("assistant_tasks").delete().eq("id", id).eq("user_id", o.user.id);
  if (error) return failed(error, "delete");
  return NextResponse.json({ ok: true });
}
