/**
 * WHEN A SCHEDULED IOWORK LIST RUNS NEXT (2026-12-18, «Να δημιουργεί
 * προγραμματισμένες εργασίες»). A schedule is days of the week and a time
 * of day IN THE PERSON'S TIME ZONE («κάθε Δευτέρα 09:00» in Athens is 07:00
 * UTC in winter and 06:00 in summer); `nextRun` turns it into the next UTC
 * moment after a given one, through the platform's own time-zone data
 * (Intl), so daylight saving needs no table of ours.
 *
 * Used by src/app/api/iowork/schedules/route.ts (creating one) and
 * src/app/api/cron/iowork-schedules/route.ts (after each run).
 * Pure: scripts/tests/iowork-commands.test.mjs runs it.
 */

/** Schedules one account may keep. */
export const MAX_SCHEDULES = 20;

/** A time zone the platform knows, or null. */
export function knownTimeZone(tz: unknown): string | null {
  if (typeof tz !== "string" || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

/** The wall-clock parts of a UTC moment in a time zone. */
function wall(at: Date, tz: string): { y: number; m: number; d: number; h: number; mi: number; wd: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { y: Number(get("year")), m: Number(get("month")), d: Number(get("day")), h: Number(get("hour")) % 24, mi: Number(get("minute")), wd };
}

/** The UTC moment a wall-clock time in a zone is (the offset found by looking twice, for DST). */
function fromWall(y: number, m: number, d: number, h: number, mi: number, tz: string): Date {
  let guess = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 2; i++) {
    const w = wall(new Date(guess), tz);
    const shown = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi);
    guess += Date.UTC(y, m - 1, d, h, mi) - shown;
  }
  return new Date(guess);
}

/**
 * The first moment strictly after `after` that falls on one of `days`
 * (0 = Sunday … 6) at `atMinute` minutes past midnight in `tz`.
 */
export function nextRun(days: readonly number[], atMinute: number, tz: string, after: Date): Date {
  const today = wall(after, tz);
  for (let k = 0; k <= 7; k++) {
    const base = new Date(Date.UTC(today.y, today.m - 1, today.d + k));
    const wd = base.getUTCDay();
    if (!days.includes(wd)) continue;
    const at = fromWall(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), Math.floor(atMinute / 60), atMinute % 60, tz);
    if (at.getTime() > after.getTime()) return at;
  }
  // Unreachable for a non-empty set of days; a week on, for safety.
  return new Date(after.getTime() + 7 * 86_400_000);
}

/** Days and a «HH:MM» time as the person chose them, checked; null when not a schedule. */
export function readSchedule(days: unknown, time: unknown): { days: number[]; atMinute: number } | null {
  if (!Array.isArray(days) || days.length === 0 || days.length > 7) return null;
  const set = [...new Set(days)].filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  if (set.length !== days.length) return null;
  const m = typeof time === "string" ? /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim()) : null;
  if (!m) return null;
  return { days: set, atMinute: Number(m[1]) * 60 + Number(m[2]) };
}
