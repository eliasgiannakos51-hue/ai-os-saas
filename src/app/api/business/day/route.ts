import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { cleanProfile, isBlank, localNow } from "@/lib/business/profile";
import { nextDay } from "@/lib/business/calendar";
import { loadProfile } from "@/lib/business/store";

/** The answer to a day of the calendar (lib/business/calendar.ts): closed then, which goes on the hours and the card, or only «seen». The day is the one that is being asked about, never one the request names. No model, no charge. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("business-profile", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "business_write", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { closed?: unknown } | null;
  if (typeof body?.closed !== "boolean") return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    const { profile } = await loadProfile(supabase, user.id);
    const day = isBlank(profile) ? null : nextDay(localNow(new Date(), profile.timezone).date, profile.answered, profile.closed);
    if (!day) return NextResponse.json({ ok: false, code: "nothing_asked" }, { status: 409 });
    const next = cleanProfile({ ...profile, answered: [...profile.answered, `${day.key}-${day.date}`], closed: body.closed ? [...profile.closed, day.date] : profile.closed });
    const { error } = await supabase.from("business_profiles").update({ profile: next, updated_at: new Date().toISOString() }).eq("user_id", user.id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/business/day", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
