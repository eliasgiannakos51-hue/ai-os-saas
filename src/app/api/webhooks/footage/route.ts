import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isTheirCall, roundFor } from "@/lib/footage/make";
import { UUID } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

/**
 * «YOUR CLIP IS READY», said by Black Forest Labs (docs.bfl.ai, webhooks), so that a page
 * that was closed misses nothing. The header carries what we gave them for this one take
 * (lib/footage/make.ts, isTheirCall); without it, nothing. Nothing in the body is read:
 * the call only says «look now», and the clip is asked for at the address we kept.
 */
export async function POST(request: Request) {
  const id = new URL(request.url).searchParams.get("take") ?? "";
  if (!UUID.test(id) || !isTheirCall(id, request.headers.get("x-webhook-secret"))) return NextResponse.json({ ok: false }, { status: 401 });
  const { allowed } = await checkRateLimit({ scope: "footage_webhook", identifier: id, maxAttempts: 30, windowMinutes: 10 });
  if (!allowed) return NextResponse.json({ ok: false }, { status: 429 });
  try {
    const { data } = await createAdminClient().from("footage_takes").select("project_id").eq("id", id).maybeSingle();
    if (data) await roundFor((data as { project_id: string }).project_id, false);
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/webhooks/footage", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
