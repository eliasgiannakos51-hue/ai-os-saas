import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { getClientIp } from "@/lib/get-client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { isFeatureOn } from "@/lib/flags/flags";
import { PAIRING_TTL_MINUTES } from "@/lib/iowork/pairing";

export const dynamic = "force-dynamic";

/**
 * A COMPUTER NEXT TO YOU ASKS TO BE CONNECTED — no code to read or type
 * (the owner, 2026-12-12: «να μη χρειάζεται κωδικός… ο πελάτης να πατάει
 * στο IONEXA ένα confirm και να τελειώνει»).
 *
 * The desktop app asks for a pairing by itself when it starts unconnected
 * (api/iowork/pair). This answers the signed-in person with the pairings
 * still waiting that were asked for from THE SAME INTERNET ADDRESS as
 * their own request, in the last PAIRING_TTL_MINUTES: in practice, the
 * computer on their own desk. The page shows its name and the person
 * presses «Σύνδεσε» (api/iowork/devices, action "confirm").
 *
 * WHAT THIS GIVES UP, AND WHY IT IS ACCEPTABLE. The code was the guard
 * against device-code phishing (api/iowork/devices explains it): a stranger
 * cannot make you claim THEIR computer without being on your network,
 * within ten minutes, under a name you would have to accept. What remains
 * possible is someone on the same network (an office, a café) whose
 * waiting request shows up here; the page shows the computer's name and
 * asks before anything binds, and every command a connected computer runs
 * still needs a press on that computer.
 */
export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
    if (!(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });
    const { allowed } = await checkRateLimit({ scope: "iowork_pair_nearby", identifier: user.id, maxAttempts: 240, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });
    const ip = getClientIp(request);
    if (!ip || ip === "unknown") return NextResponse.json({ ok: true, waiting: [] });
    const since = new Date(Date.now() - PAIRING_TTL_MINUTES * 60_000).toISOString();
    const { data, error } = await createAdminClient()
      .from("iowork_pairings")
      .select("code, label, platform, created_at")
      .eq("requester_ip", ip)
      .is("user_id", null)
      .is("claimed_at", null)
      .gt("created_at", since)
      .order("created_at", { ascending: false })
      .limit(3);
    if (error) {
      logApiError("/api/iowork/pair/nearby", error);
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, waiting: data ?? [] });
  } catch (err) {
    logApiError("/api/iowork/pair/nearby", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
