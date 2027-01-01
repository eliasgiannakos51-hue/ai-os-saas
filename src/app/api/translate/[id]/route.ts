import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { readTranslation } from "@/lib/translate/keep";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refuse = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
const MAX_TEXT = 20_000;

/** One translation, whole. */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!UUID.test(id)) return refuse("not_found", 404);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const { data, error } = await supabase.from("user_translations").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (error) {
    logApiError("/api/translate/[id]", error, { stage: "read" });
    return refuse("failed", 500);
  }
  if (!data) return refuse("not_found", 404);
  const translation = readTranslation(data);
  return translation ? NextResponse.json({ ok: true, translation }) : refuse("not_found", 404);
}

/** Its name, or one paragraph of one language: changed with words a moment ago, or typed over by hand. */
export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!UUID.test(id)) return refuse("not_found", 404);
  const body = (await request.json().catch(() => null)) as { title?: unknown; target?: unknown; piece?: unknown; text?: unknown } | null;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const { allowed } = await checkRateLimit({ scope: "translation_edit", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const { data: row, error: readError } = await supabase.from("user_translations").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (readError) {
    logApiError("/api/translate/[id]", readError, { stage: "read" });
    return refuse("failed", 500);
  }
  if (!row) return refuse("not_found", 404);
  const was = readTranslation(row);
  if (!was) return refuse("not_found", 404);
  let patch: Record<string, unknown>;
  if (body?.title !== undefined) {
    const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    if (!title) return refuse("invalid_request", 400);
    patch = { title };
  } else {
    const list = typeof body?.target === "string" ? was.results[body.target] : undefined;
    const at = body?.piece;
    if (!list || typeof at !== "number" || !Number.isInteger(at) || at < 0 || at >= list.length || typeof body?.text !== "string" || !body.text.trim() || body.text.length > MAX_TEXT) return refuse("invalid_request", 400);
    patch = { results: { ...was.results, [body.target as string]: list.map((t, i) => (i === at ? (body.text as string).trim() : t)) } };
  }
  const { error } = await supabase.from("user_translations").update(patch).eq("id", id).eq("user_id", user.id);
  if (error) {
    logApiError("/api/translate/[id]", error, { stage: "save" });
    return refuse("not_saved", 500);
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!UUID.test(id)) return refuse("not_found", 404);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const { data, error } = await supabase.from("user_translations").delete().eq("id", id).eq("user_id", user.id).select("id").maybeSingle();
  if (error) {
    logApiError("/api/translate/[id]", error, { stage: "delete" });
    return refuse("failed", 500);
  }
  if (!data) return refuse("not_found", 404);
  return NextResponse.json({ ok: true });
}
