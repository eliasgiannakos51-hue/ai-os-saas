import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { appGate } from "@/lib/apps/app-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { newSlug } from "@/lib/apps/app-public-server";

export const dynamic = "force-dynamic";

/**
 * «ΔΗΜΟΣΙΑ ΔΙΕΥΘΥΝΣΗ» ON OR OFF (numbers 169 and 172 of the owner's list;
 * 2026-12-20). POST { on: true } gives an approved app an address,
 * /app/<slug>; POST { on: false } takes it away, and the address answers
 * 404 from that moment (lib/apps/app-public-server.ts reads public_slug
 * on every request). Turning it on again gives a NEW address: one that
 * was handed out and withdrawn stays withdrawn.
 *
 * The app is read with the caller's own client, so RLS answers "is this
 * yours"; the write uses the service role because the account may not
 * update user_apps at all (20261030000000_user_apps.sql).
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  let on: boolean;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.on !== "boolean") throw new Error("on");
    on = body.on;
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_body" }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("apps-tool", user)) || !(await isFeatureOn("apps-public", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });
  const gate = await appGate(user);
  if (!gate.ok) return NextResponse.json({ ok: false, code: gate.code }, { status: 403 });
  const limited = await checkRateLimit({ scope: "app_publish", identifier: user.id, maxAttempts: 30, windowMinutes: 60 });
  if (!limited.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const { data: app } = await supabase.from("user_apps").select("id, status").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!app) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  if (on && app.status !== "approved") return NextResponse.json({ ok: false, code: "not_approved" }, { status: 409 });

  const slug = on ? newSlug() : null;
  const { error } = await createAdminClient().from("user_apps").update({ public_slug: slug }).eq("id", app.id).eq("user_id", user.id);
  if (error) {
    logApiError("/api/apps/[id]/publish", error, { stage: "update" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, slug });
}
