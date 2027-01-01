import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-client-ip";
import { logApiError } from "@/lib/log-error";
import { requireJsonBody } from "@/lib/security/cross-site";
import { createNotification } from "@/lib/notifications/store";
import { sendPushToUser } from "@/lib/push/web-push";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { readBooking } from "@/lib/business/desk";
import { frontOf, newBookingToken, noTable } from "@/lib/business/desk-store";

export const dynamic = "force-dynamic";

// @service-role-justified public — a customer has no session; the card's address is looked up first (lib/business/desk-store.ts frontOf), and what is written goes under its owner alone.
/**
 * SOMEBODY ASKS TO COME (src/components/business/card-desk.tsx), with no account: a name, a phone or an
 * email, a day, an hour. Kept as waiting; its owner hears of it in the bell and on their device, and
 * says yes or no. What comes back is the address where the one who asked sees the answer.
 */
export async function POST(request: Request) {
  const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
  if (requireJsonBody(request)) return no("unsupported_media_type", 415);
  if (Number(request.headers.get("content-length") ?? 0) > 8_000) return no("too_long", 413);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.slug !== "string") return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  // A field nobody sees and only a program fills in: it is told that all went well.
  if (body.website) return NextResponse.json({ ok: true, token: null });
  const place = await checkRateLimit({ scope: "card_booking_ip", identifier: getClientIp(request), maxAttempts: 10, windowMinutes: 60 });
  if (!place.allowed) return no("rate_limited", 429);
  try {
    const front = await frontOf(body.slug);
    if (!front?.desk.bookings) return no("not_found", 404);
    const wanted = readBooking(body, front.profile, new Date());
    if (!wanted.ok) return NextResponse.json({ ok: false, code: "wrong", field: wanted.wrong }, { status: 400 });
    const all = await checkRateLimit({ scope: "card_booking_owner", identifier: front.owner.id, maxAttempts: 200, windowMinutes: 24 * 60 });
    if (!all.allowed) return no("rate_limited", 429);
    const token = newBookingToken(), language = (SUPPORTED_LOCALES as readonly unknown[]).includes(body.locale) ? (body.locale as string) : "";
    const { error } = await createAdminClient().from("business_bookings").insert({ user_id: front.owner.id, token, ...wanted.value, language });
    if (error) { if (noTable(error)) return no("not_found", 404); throw error; }
    const locale = await emailLocaleFor(front.owner.id), t = emailTranslator(locale), { name, day, hour, people, note } = wanted.value;
    const title = t("cardDesk.bell.booking", { who: name }), when = `${new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`))}${hour ? `, ${hour}` : ""}`;
    const words = [when, ...(people ? [t.n("cardDesk.people", people)] : []), ...(note ? [note] : [])].join(" · "), url = "/dashboard/my-business#desk";
    await createNotification({ userId: front.owner.id, source: "card-desk", title, body: words, url });
    await sendPushToUser(front.owner.id, "mission_reminders", { title, body: words.slice(0, 180), url, tag: `booking-${token.slice(0, 8)}` });
    return NextResponse.json({ ok: true, token });
  } catch (err) {
    logApiError("/api/business/desk/book", err, {});
    return no("failed", 500);
  }
}
