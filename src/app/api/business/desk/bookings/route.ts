import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { MOST_BOOKING, isMail } from "@/lib/business/desk";
import { toBooking } from "@/lib/business/desk-store";
import { mailAnswer } from "@/lib/business/desk-mail";

export const dynamic = "force-dynamic";
const ID = /^[0-9a-f-]{36}$/i;

/**
 * ITS OWNER ANSWERS A REQUEST: PATCH { id, yes, reply? }. The one who asked sees it at their own
 * address at once; when they left an email it is sent there too, and when they left a phone `mailed` is
 * false and the page says to call. DELETE ?id takes one away. The person's own only.
 */
async function mine(id: unknown) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return { no: NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 }) };
  if (!(await isFeatureOn("card-desk", user))) return { no: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 }) };
  if (typeof id !== "string" || !ID.test(id)) return { no: NextResponse.json({ ok: false, code: "invalid" }, { status: 400 }) };
  const { allowed } = await checkRateLimit({ scope: "card_booking_answer", identifier: user.id, maxAttempts: 200, windowMinutes: 60 });
  return allowed ? { user, id } : { no: NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 }) };
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => null)) as { id?: unknown; yes?: unknown; reply?: unknown } | null, w = await mine(body?.id);
  if (w.no) return w.no;
  if (typeof body?.yes !== "boolean") return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const reply = typeof body.reply === "string" ? body.reply.trim().slice(0, MOST_BOOKING.reply) : "";
  const { data, error } = await createAdminClient().from("business_bookings").update({ status: body.yes ? "yes" : "no", reply, answered_at: new Date().toISOString() }).eq("id", w.id).eq("user_id", w.user.id).select("id, token, name, contact, day, hour, people, note, language, status, reply, created_at").maybeSingle();
  if (error) { logApiError("/api/business/desk/bookings", error, { userId: w.user.id }); return NextResponse.json({ ok: false, code: "failed" }, { status: 500 }); }
  if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  const booking = toBooking(data), mailed = isMail(booking.contact) ? await mailAnswer(w.user.id, booking, String(data.token), String(data.language ?? "")).catch((err) => { logApiError("/api/business/desk/bookings", err, { userId: w.user.id, stage: "mail" }); return false; }) : false;
  return NextResponse.json({ ok: true, booking, mailed });
}

export async function DELETE(request: Request) {
  const w = await mine(new URL(request.url).searchParams.get("id"));
  if (w.no) return w.no;
  const { error } = await createAdminClient().from("business_bookings").delete().eq("id", w.id).eq("user_id", w.user.id);
  if (error) { logApiError("/api/business/desk/bookings", error, { userId: w.user.id }); return NextResponse.json({ ok: false, code: "failed" }, { status: 500 }); }
  return NextResponse.json({ ok: true });
}
