import "server-only";
import { randomBytes } from "node:crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { isPaused } from "@/lib/billing/problems";
import { CARD_SLUG } from "@/lib/business/card";
import { NO_DESK, cleanDesk, type Booking, type Desk } from "@/lib/business/desk";
import { cleanProfile, type Profile } from "@/lib/business/profile";

/**
 * THE DESK OF A CARD, READ BY ITS ADDRESS OR BY ITS OWNER (lib/business/desk.ts says what it is; the
 * tables are supabase/migrations/20270113000000_card_desk.sql).
 *
 * NO SESSION ON THE PUBLIC SIDE: the card's address is looked up first, it has to be published, and
 * both switches have to be open to its owner; everything else is read and written only under that
 * owner's own number. Whoever asks never learns it.
 */
export const noTable = (error: { code?: string } | null): boolean => error?.code === "42P01" || error?.code === "PGRST205" || error?.code === "42703" || error?.code === "PGRST204";
/** How long a request is kept after its day. */
const KEPT_DAYS = 90;
export const MOST_WAITING = 200, MOST_UNKNOWN = 50;

export type Front = { owner: User; profile: Profile; desk: Desk };
/** The card that stands at this address, with what its owner has turned on. Null when there is none, it is not published, a switch is closed, or the account is paused. */
export async function frontOf(slug: unknown): Promise<Front | null> {
  if (typeof slug !== "string" || !CARD_SLUG.test(slug)) return null;
  const admin = createAdminClient(), { data, error } = await admin.from("business_profiles").select("user_id, profile, desk").eq("card_slug", slug).eq("card_published", true).maybeSingle();
  if (error) { if (noTable(error)) return null; throw error; }
  if (!data) return null;
  const { data: account } = await admin.auth.admin.getUserById(data.user_id), owner = account?.user;
  if (!owner || !(await isFeatureOn("business-profile", owner)) || !(await isFeatureOn("card-desk", owner)) || (await isPaused(admin, owner.id))) return null;
  return { owner, profile: cleanProfile(data.profile), desk: cleanDesk(data.desk) };
}

const COLUMNS = "id, name, contact, day, hour, people, note, status, reply, created_at";
export const toBooking = (r: Record<string, unknown>): Booking => ({ id: String(r.id), name: String(r.name), contact: String(r.contact), day: String(r.day), hour: String(r.hour ?? ""), people: typeof r.people === "number" ? r.people : null, note: String(r.note ?? ""), status: r.status === "yes" || r.status === "no" ? r.status : "waiting", reply: String(r.reply ?? ""), at: String(r.created_at) });
export const newBookingToken = (): string => randomBytes(24).toString("base64url");

export type OwnDesk = { ready: boolean; desk: Desk; bookings: Booking[]; unknown: { id: string; question: string }[] };
/** What the owner sees: what is on, who wants to come from today on, and what the card did not know. What is long gone is taken away here. */
export async function ownDesk(db: SupabaseClient, userId: string, today: string): Promise<OwnDesk> {
  const gone = new Date(Date.parse(`${today}T00:00:00Z`) - KEPT_DAYS * 86_400_000).toISOString().slice(0, 10);
  const [set, old, bookings, unknown] = await Promise.all([
    db.from("business_profiles").select("desk").eq("user_id", userId).maybeSingle(),
    createAdminClient().from("business_bookings").delete().eq("user_id", userId).lt("day", gone),
    db.from("business_bookings").select(COLUMNS).eq("user_id", userId).gte("day", today).order("day", { ascending: true }).order("hour", { ascending: true }).limit(MOST_WAITING),
    db.from("business_unanswered").select("id, question").eq("user_id", userId).order("created_at", { ascending: false }).limit(MOST_UNKNOWN),
  ]);
  const error = set.error ?? old.error ?? bookings.error ?? unknown.error;
  if (error) { if (noTable(error)) return { ready: false, desk: NO_DESK, bookings: [], unknown: [] }; throw error; }
  return { ready: true, desk: cleanDesk(set.data?.desk), bookings: (bookings.data ?? []).map(toBooking), unknown: (unknown.data ?? []).map((r) => ({ id: String(r.id), question: String(r.question) })) };
}

/** One request by the address of the one who asked, for their own page; and the card it was written on. */
export async function bookingAt(slug: string, token: string): Promise<{ booking: Booking; profile: Profile } | null> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
  const front = await frontOf(slug);
  if (!front) return null;
  const { data, error } = await createAdminClient().from("business_bookings").select(COLUMNS).eq("token", token).eq("user_id", front.owner.id).maybeSingle();
  if (error) throw error;
  return data ? { booking: toBooking(data), profile: front.profile } : null;
}
