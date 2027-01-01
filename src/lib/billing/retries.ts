/**
 * WHEN A PAYMENT IS TRIED AGAIN (the owner's «31. ΧΡΕΩΣΕΙΣ», part 4): on the day it failed, and one,
 * two and four days after it, at ten in the morning in Greece. Four times in all. Then what the
 * account publishes and what runs by itself is paused, and nothing of it is deleted.
 *
 * The first try is Stripe's own, when the month turns. The others are ours
 * (api/cron/billing-retries), with Stripe's own retries turned off: two hands on the same card
 * would be five tries or eight. Pure: scripts/tests/billing-retries.test.mjs runs it.
 */
export const TRY_DAYS = [0, 1, 2, 4] as const;
export const TRY_HOUR = 10;
const ATHENS = "Europe/Athens";

const dayIn = (d: Date): [number, number, number] => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: ATHENS, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value])); return [Number(p.year), Number(p.month), Number(p.day)]; };
/** Ten in the morning in Greece, so many days after this one: the clock there, whatever it is an hour away from. */
export function tenInAthens(from: Date, days: number): Date {
  const [y, m, d] = dayIn(from), noon = new Date(Date.UTC(y, m - 1, d + days, 12)), hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: ATHENS, hour: "2-digit", hour12: false }).format(noon));
  return new Date(noon.getTime() - (hour - TRY_HOUR) * 3_600_000);
}
/** One that should have been before now, because the server was away, is at the next ten o'clock and never skipped. */
const notBefore = (at: Date, now: Date): Date => (at.getTime() > now.getTime() - 60_000 ? at : now.getTime() < tenInAthens(now, 0).getTime() ? tenInAthens(now, 0) : tenInAthens(now, 1));
/** Days that the bank's question waits for its person, before it is an unpaid month like any other. */
export const PERSON_DAYS = 7;
/**
 * After a try that did not go through: when the next one is, or that the account is paused.
 * `refusals` are the bank's; `tries` are all of them. When the bank asks for its person (3D Secure)
 * that is no refusal and does not bring the pause nearer (part 7): they are asked again on the same
 * days, and have a week.
 */
export function afterATry(firstFailedAt: Date, refusals: number, tries: number, now: Date = new Date()): { next: Date | null; pause: boolean } {
  if (refusals >= TRY_DAYS.length) return { next: null, pause: true };
  if (tries < TRY_DAYS.length) return { next: notBefore(tenInAthens(firstFailedAt, TRY_DAYS[Math.max(1, tries)]), now), pause: false };
  const last = tenInAthens(firstFailedAt, PERSON_DAYS);
  return last.getTime() > now.getTime() + 60_000 ? { next: last, pause: false } : { next: null, pause: true };
}

/** Why the bank said no, in the few ways that change what a person should do. */
export type DeclineKind = "funds" | "expired" | "card" | "bank";
export function declineKind(code: unknown): DeclineKind {
  const c = typeof code === "string" ? code : "";
  if (c === "insufficient_funds" || c === "card_velocity_exceeded" || c === "withdrawal_count_limit_exceeded") return "funds";
  if (c === "expired_card" || c === "invalid_expiry_month" || c === "invalid_expiry_year") return "expired";
  if (/^(incorrect_|invalid_|lost_card|stolen_card|pickup_card|restricted_card|card_not_supported|new_account_information_available)/.test(c)) return "card";
  return "bank";
}
/** The last four digits and nothing else of a card: what is written to a person, and all that is kept. */
export const lastFour = (v: unknown): string | null => (typeof v === "string" && /^\d{4}$/.test(v) ? v : null);

/** A card that stops in the month that is ending, a week before it does (part 10). */
export function endsInAWeek(month: unknown, year: unknown, now: Date = new Date()): boolean {
  const [y, m, d] = dayIn(now), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Number(month) === m && Number(year) === y && d === last - 7;
}
/** A real card is charged again only where the owner has said so: the test key always, the live one with BILLING_RETRIES_LIVE=on. */
export function mayCharge(env: Record<string, string | undefined>): boolean {
  const key = env.STRIPE_SECRET_KEY ?? "";
  return /^(sk|rk)_test_/.test(key) || (/^(sk|rk)_live_/.test(key) && env.BILLING_RETRIES_LIVE === "on");
}
