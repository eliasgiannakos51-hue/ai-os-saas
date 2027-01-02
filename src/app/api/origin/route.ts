import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { readThing } from "@/lib/origin/origin";
import { recordOrigin } from "@/lib/origin/store";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";

/** POST { made: "slides:…", from: "document:…" } (docs/QUEUE.md Β.1): what one of the person's own things was made from. Both are asked for as theirs before a line is written. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("made-from", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "origin", identifier: user.id, maxAttempts: 200, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { made?: unknown; from?: unknown } | null, made = readThing(body?.made), from = readThing(body?.from);
  if (!made || !from) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    return (await recordOrigin(supabase, user, made, from)) ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  } catch (err) {
    logApiError("/api/origin", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
