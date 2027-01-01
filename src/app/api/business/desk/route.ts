import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { cleanDesk } from "@/lib/business/desk";
import { noTable, ownDesk } from "@/lib/business/desk-store";
import { localNow } from "@/lib/business/profile";
import { loadProfile } from "@/lib/business/store";

export const dynamic = "force-dynamic";

async function who() {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return { no: NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 }) };
  if (!(await isFeatureOn("card-desk", user))) return { no: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 }) };
  const { allowed } = await checkRateLimit({ scope: "card_desk", identifier: user.id, maxAttempts: 300, windowMinutes: 60 });
  return allowed ? { user, supabase } : { no: NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 }) };
}

/** THE DESK OF THE PERSON'S OWN CARD (lib/business/desk.ts). GET: what is on, who wants to come, what the card did not know. PUT { desk }. DELETE ?question: one of those is dealt with. */
export async function GET() {
  const w = await who();
  if (w.no) return w.no;
  try {
    const { profile } = await loadProfile(w.supabase, w.user.id);
    return NextResponse.json({ ok: true, ...(await ownDesk(w.supabase, w.user.id, localNow(new Date(), profile.timezone).date)) });
  } catch (err) {
    logApiError("/api/business/desk", err, { userId: w.user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const w = await who();
  if (w.no) return w.no;
  const body = (await request.json().catch(() => null)) as { desk?: unknown } | null;
  if (!body?.desk || typeof body.desk !== "object") return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const desk = cleanDesk(body.desk), { data, error } = await createAdminClient().from("business_profiles").update({ desk }).eq("user_id", w.user.id).select("user_id");
  if (noTable(error)) return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
  if (error) { logApiError("/api/business/desk", error, { userId: w.user.id }); return NextResponse.json({ ok: false, code: "failed" }, { status: 500 }); }
  // Before a word of the profile is written there is no card, and nothing to turn on.
  return data.length ? NextResponse.json({ ok: true, desk }) : NextResponse.json({ ok: false, code: "no_profile" }, { status: 409 });
}

export async function DELETE(request: Request) {
  const w = await who();
  if (w.no) return w.no;
  const id = new URL(request.url).searchParams.get("question") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const { error } = await createAdminClient().from("business_unanswered").delete().eq("id", id).eq("user_id", w.user.id);
  if (error) { logApiError("/api/business/desk", error, { userId: w.user.id }); return NextResponse.json({ ok: false, code: "failed" }, { status: 500 }); }
  return NextResponse.json({ ok: true });
}
