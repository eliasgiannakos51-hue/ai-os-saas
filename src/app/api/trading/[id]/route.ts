import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isUuid } from "@/lib/projects/project";
import { FILE_BUCKET, SIGNED_URL_TTL_SECONDS } from "@/lib/files/store";

export const dynamic = "force-dynamic";

/**
 * THE NOTES OF ONE TRADE AND ITS PICTURE (lib/trading/habits.ts), behind "trade-log". PATCH { notes } or { picture }: the id of a
 * file of the person's own, or null to take it off; the file stays in Files. GET: the picture, by an address that is signed for
 * a moment and never kept. No model, no charge.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
const PICTURE = /\.(png|jpe?g|webp|gif)$/i;
async function who(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("unauthenticated", 401);
  if (!(await isFeatureOn("trade-log", user))) return no("not_enabled", 404);
  if (!isUuid(id)) return no("not_found", 404);
  const { allowed } = await checkRateLimit({ scope: "trade_log", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  return allowed ? { id, supabase, user } : no("rate_limited", 429);
}
const failed = (err: unknown) => { logApiError("/api/trading/[id]", err); return no("failed", 500); };

export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const body = (await request.json().catch(() => null)) as { notes?: unknown; picture?: unknown } | null, a = await who(props);
    if (a instanceof NextResponse) return a;
    const change: Record<string, unknown> = {};
    if (typeof body?.notes === "string") change.notes = body.notes.trim().slice(0, 4_000) || null;
    if (body?.picture === null) change.picture_file = null;
    else if (body?.picture !== undefined) {
      if (!isUuid(body.picture)) return no("invalid", 400);
      // Theirs, and a picture: the id alone says neither.
      const { data: file, error } = await a.supabase.from("user_files").select("id, filename").eq("id", body.picture).eq("user_id", a.user.id).maybeSingle();
      if (error) throw error;
      if (!file || !PICTURE.test(String(file.filename))) return no("not_a_picture", 400);
      change.picture_file = file.id;
    }
    if (Object.keys(change).length === 0) return no("invalid", 400);
    const { data, error } = await a.supabase.from("trades").update(change).eq("id", a.id).eq("user_id", a.user.id).select("id").maybeSingle();
    if (error) throw error;
    return data ? NextResponse.json({ ok: true }) : no("not_found", 404);
  } catch (err) { return failed(err); }
}

export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const a = await who(props);
    if (a instanceof NextResponse) return a;
    const { data: trade, error } = await a.supabase.from("trades").select("picture_file").eq("id", a.id).eq("user_id", a.user.id).maybeSingle();
    if (error) throw error;
    const { data: file } = trade?.picture_file ? await a.supabase.from("user_files").select("storage_path").eq("id", trade.picture_file).eq("user_id", a.user.id).maybeSingle() : { data: null };
    if (!file) return no("not_found", 404);
    const { data: signed, error: signError } = await a.supabase.storage.from(FILE_BUCKET).createSignedUrl(String(file.storage_path), SIGNED_URL_TTL_SECONDS);
    if (signError || !signed?.signedUrl) throw signError ?? new Error("not signed");
    const response = NextResponse.redirect(signed.signedUrl, 302);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (err) { return failed(err); }
}
