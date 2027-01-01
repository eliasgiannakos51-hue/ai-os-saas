import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { cleanProfile } from "@/lib/business/profile";

/** The profile as the person left it on the page (lib/business/profile.ts), written whole. No model, no charge. */
export async function PUT(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("business-profile", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "business_write", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const body = (await request.json().catch(() => null)) as { profile?: unknown } | null;
    if (!body?.profile || typeof body.profile !== "object") return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    const profile = cleanProfile(body.profile), now = new Date().toISOString();
    const { error } = await supabase.from("business_profiles").upsert({ user_id: user.id, profile, updated_at: now }, { onConflict: "user_id" });
    if (error?.code === "42P01" || error?.code === "PGRST205") return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
    if (error) throw error;
    return NextResponse.json({ ok: true, profile });
  } catch (err) {
    logApiError("/api/business", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
