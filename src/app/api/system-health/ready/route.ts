import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { checkRateLimit } from "@/lib/rate-limit";
import { forgetAllReady } from "@/lib/ready/store";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";

/** DELETE: every ready answer of everybody goes (docs/BUILD-SPECS.md 2.14 Δ, «ο διαχειριστής μπορεί να σβήσει όλες»). The owner alone; the next question is asked as it always was. */
export async function DELETE() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  if (!isAdminEmail(user.email)) return NextResponse.json({ ok: false }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "ready_clear", identifier: user.id, maxAttempts: 20, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    return NextResponse.json({ ok: true, gone: await forgetAllReady() });
  } catch (err) {
    logApiError("/api/system-health/ready", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
