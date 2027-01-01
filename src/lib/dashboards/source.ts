import { SUPPORTED_LOCALES } from "@/i18n/constants";

/**
 * WHERE A DASHBOARD'S DATA IS READ AGAIN FROM (docs/QUEUE.md DB49.2; the switch "dashboard-live"): a saved
 * sheet, Finances or Sales. Read with the dashboard each time it opens (api/dashboards/live) and every
 * quarter of an hour where a number is watched (api/cron/dashboard-alerts).
 *
 * `locale` is the language its columns were named in when it was made: a tile names its column by its
 * title, so the titles stay the same whatever language the screen is in later. Pure and client-safe.
 */
export const LIVE_KINDS = ["sheet", "finance", "sales"] as const;
export type LiveKind = (typeof LIVE_KINDS)[number];
export type LiveSource = { kind: LiveKind; /** The sheet; nothing for the other two. */ id: string | null; locale: string };
const UUID = /^[0-9a-f-]{36}$/i;

export function readSource(raw: unknown): LiveSource | null {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const kind = LIVE_KINDS.find((k) => k === o?.kind), locale = (SUPPORTED_LOCALES as readonly string[]).includes(String(o?.locale)) ? String(o!.locale) : "en";
  if (!o || !kind) return null;
  if (kind !== "sheet") return { kind, id: null, locale };
  return typeof o.id === "string" && UUID.test(o.id) ? { kind, id: o.id, locale } : null;
}

/** Past the limit, on the side that was asked about. Equal to it is not past it. */
export const isPast = (value: number, above: boolean, limit: number): boolean => (above ? value > limit : value < limit);

/** What a check of a watched number comes to: whether it is past now, and whether that is news. It is news when it was not past before, and not twice in six hours for a number that goes back and forth. */
export function checkAlert(was: { passed: boolean; told_at: string | null }, value: number, above: boolean, limit: number, now: number): { passed: boolean; tell: boolean } {
  const passed = isPast(value, above, limit);
  return { passed, tell: passed && !was.passed && (was.told_at === null || now - new Date(was.told_at).getTime() > 6 * 3_600_000) };
}
export const MOST_ALERTS = 20;
