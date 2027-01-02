import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { HELPER_ID } from "@/lib/helpers/helper";
import { checkRateLimit } from "@/lib/rate-limit";
import { decideOffer } from "@/lib/templates/store";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";

/** POST { id, yes }: the owner's answer to an automation or a helper that its maker offered to others (docs/BUILD-SPECS.md 2.14 Ζ.2). Only with his yes does anybody see it. */
export async function POST(request: Request) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  if (!isAdminEmail(user.email)) return NextResponse.json({ ok: false }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "template_decide", identifier: user.id, maxAttempts: 200, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { id?: unknown; yes?: unknown } | null;
  if (typeof body?.id !== "string" || !HELPER_ID.test(body.id) || typeof body.yes !== "boolean") return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, answer: await decideOffer(body.id, body.yes) });
  } catch (err) {
    logApiError("/api/system-health/templates", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
