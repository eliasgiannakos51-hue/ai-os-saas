import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { HELPER_ID, MAX_HELPERS, cleanHelper, toHelper } from "@/lib/helpers/helper";

export const dynamic = "force-dynamic";

/**
 * THE PERSON'S OWN HELPERS (lib/helpers/helper.ts), behind "own-helpers". POST { id?, name, does, asks,
 * knows }: makes one, or writes over the one with that id. DELETE ?id: takes it away; its talks stay, as talks.
 * No model and no charge: what a talk with it costs, Chat charges.
 */
const no = (code: string, status: number, more: object = {}) => NextResponse.json({ ok: false, code, ...more }, { status });
async function asked() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  if (!(await isFeatureOn("own-helpers", user))) return no("not_enabled", 404);
  return { supabase, userId: user.id };
}
const missing = (error: { code?: string } | null) => error?.code === "42P01" || error?.code === "PGRST205";

export async function POST(request: Request) {
  const a = await asked();
  if (a instanceof NextResponse) return a;
  const { allowed } = await checkRateLimit({ scope: "helpers_write", identifier: a.userId, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null, read = cleanHelper(raw), id = typeof raw?.id === "string" ? raw.id : null;
  if (!read || (id !== null && !HELPER_ID.test(id))) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    // Only documents that are theirs: an id of somebody else's is dropped here, and would be read as nobody's later too.
    let knows: string[] = [];
    if (read.body.knows.length > 0) {
      const { data, error } = await a.supabase.from("user_documents").select("id").eq("user_id", a.userId).in("id", read.body.knows);
      if (error) throw error;
      const theirs = new Set((data ?? []).map((d) => String(d.id)));
      knows = read.body.knows.filter((k) => theirs.has(k));
    }
    const admin = createAdminClient(), row = { name: read.body.name, does: read.body.does, asks: read.body.asks, knows, updated_at: new Date().toISOString() };
    if (id) {
      const { data, error } = await admin.from("user_helpers").update(row).eq("id", id).eq("user_id", a.userId).select("*").maybeSingle();
      if (error) throw error;
      return data ? NextResponse.json({ ok: true, helper: toHelper(data), removed: read.removed }) : no("not_found", 404);
    }
    const { count, error: counted } = await admin.from("user_helpers").select("id", { count: "exact", head: true }).eq("user_id", a.userId);
    if (missing(counted)) return no("not_ready", 503);
    if (counted) throw counted;
    if ((count ?? 0) >= MAX_HELPERS) return no("too_many", 409, { limit: MAX_HELPERS });
    const { data, error } = await admin.from("user_helpers").insert({ user_id: a.userId, ...row }).select("*").single();
    if (error || !data) throw error ?? new Error("no row");
    return NextResponse.json({ ok: true, helper: toHelper(data), removed: read.removed });
  } catch (err) {
    logApiError("/api/helpers", err, { userId: a.userId });
    return no("failed", 500);
  }
}

export async function DELETE(request: Request) {
  const a = await asked(), id = new URL(request.url).searchParams.get("id") ?? "";
  if (a instanceof NextResponse) return a;
  if (!HELPER_ID.test(id)) return no("invalid", 400);
  const { error } = await createAdminClient().from("user_helpers").delete().eq("id", id).eq("user_id", a.userId);
  if (error) {
    logApiError("/api/helpers", error, { userId: a.userId });
    return no("failed", 500);
  }
  return NextResponse.json({ ok: true });
}
