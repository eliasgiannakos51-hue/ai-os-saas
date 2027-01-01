import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { waitingFor } from "@/lib/waiting/load";

export const dynamic = "force-dynamic";

/** What waits for this person's yes (lib/waiting/load.ts): the page reads it again after each answer, and the number beside Settings counts it. Nothing is decided here. */
export async function GET() {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("waiting-list", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  try {
    return NextResponse.json({ ok: true, items: await waitingFor(supabase, user.id) });
  } catch (err) {
    logApiError("/api/waiting", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
