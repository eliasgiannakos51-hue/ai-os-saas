import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";

export const dynamic = "force-dynamic";

/**
 * THE PEOPLE WHO USE AN APP AT ITS PUBLIC ADDRESS, for its owner (numbers
 * 169 and 172 of the owner's list; 2026-12-20).
 *
 * GET                 every visitor, newest first, with how many rows each wrote
 * DELETE ?visitor=id  removes one: their key stops working at once; the
 *                     rows they wrote stay with the owner (visitor_id is
 *                     set to null, supabase/migrations/20261222000000_app_public.sql)
 *
 * Both run with the caller's own client: RLS (select_own_app_visitors,
 * delete_own_app_visitors, select_own_app_records) answers "is this yours".
 */
async function open(context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 }) } as const;
  if (!(await isFeatureOn("apps-public", user))) return { error: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 }) } as const;
  return { supabase, user, id } as const;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const o = await open(context);
  if ("error" in o) return o.error;
  const { data: visitors, error } = await o.supabase
    .from("app_visitors")
    .select("id, created_at, last_seen")
    .eq("app_id", o.id)
    .eq("user_id", o.user.id)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) {
    logApiError("/api/apps/[id]/visitors", error, { stage: "list" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  const { data: rows } = await o.supabase.from("app_records").select("visitor_id").eq("app_id", o.id).eq("user_id", o.user.id).not("visitor_id", "is", null).limit(5000);
  const counts = new Map<string, number>();
  for (const r of rows ?? []) counts.set(r.visitor_id as string, (counts.get(r.visitor_id as string) ?? 0) + 1);
  return NextResponse.json({ ok: true, visitors: (visitors ?? []).map((v) => ({ ...v, rows: counts.get(v.id) ?? 0 })) });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const o = await open(context);
  if ("error" in o) return o.error;
  const visitor = new URL(request.url).searchParams.get("visitor") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(visitor)) return NextResponse.json({ ok: false, code: "invalid_request" }, { status: 400 });
  const { error } = await o.supabase.from("app_visitors").delete().eq("id", visitor).eq("app_id", o.id).eq("user_id", o.user.id);
  if (error) {
    logApiError("/api/apps/[id]/visitors", error, { stage: "delete" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
