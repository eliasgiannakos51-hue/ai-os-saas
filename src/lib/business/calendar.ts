/**
 * THE CALENDAR OF A GREEK BUSINESS (docs/MASTER.md, Part 18 §5.6: «αργίες, γιορτές, εποχές· μία
 * εβδομάδα πριν, το Ionexa προτείνει post, προσφορά ή αλλαγή ωραρίου. Ο χρήστης λέει ναι ή όχι»).
 * Only dates, worked out and looked up nowhere, so that there is always an answer. Pure:
 * scripts/tests/business-calendar.test.mjs runs it against printed years.
 *
 * The sales start as the law sets them: the second Monday of January and of July (read 2027-01-01,
 * newmoney.gr and alfavita.gr on the winter sales of 2027, which start on 11 January).
 */
export const DAYS = ["newYear", "epiphany", "winterSales", "valentine", "smokeyThursday", "cleanMonday", "womensDay", "march25", "goodFriday", "easter", "easterMonday", "mayDay", "mothersDay", "fathersDay", "whitMonday", "summerSales", "august15", "backToSchool", "october28", "blackFriday", "christmas", "secondChristmas"] as const;
export type DayKey = (typeof DAYS)[number];
export type CalendarDay = { key: DayKey; date: string; /** Most shops are shut: what is asked is whether this one will be. */ holiday: boolean };

const DAY_MS = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
/** The nth of a weekday in a month; 0 is Sunday. */
const nth = (y: number, m: number, weekday: number, n: number) => { const first = new Date(at(y, m, 1)).getUTCDay(); return at(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7); };

/** Orthodox Easter Sunday: Meeus' Julian rule, moved to the calendar on the wall (thirteen days until 2099). */
export function orthodoxEaster(year: number): string {
  const d = (19 * (year % 19) + 15) % 30, e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7, month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
  return iso(at(year, month, day) + 13 * DAY_MS);
}

export function daysOf(year: number): CalendarDay[] {
  const easter = Date.parse(`${orthodoxEaster(year)}T00:00:00Z`), from = (n: number) => easter + n * DAY_MS;
  const all: [DayKey, number, boolean][] = [
    ["newYear", at(year, 1, 1), true], ["epiphany", at(year, 1, 6), true], ["winterSales", nth(year, 1, 1, 2), false], ["valentine", at(year, 2, 14), false], ["smokeyThursday", from(-59), false], ["cleanMonday", from(-48), true],
    ["womensDay", at(year, 3, 8), false], ["march25", at(year, 3, 25), true], ["goodFriday", from(-2), true], ["easter", from(0), true], ["easterMonday", from(1), true], ["mayDay", at(year, 5, 1), true],
    ["mothersDay", nth(year, 5, 0, 2), false], ["fathersDay", nth(year, 6, 0, 3), false], ["whitMonday", from(50), true], ["summerSales", nth(year, 7, 1, 2), false], ["august15", at(year, 8, 15), true], ["backToSchool", at(year, 9, 11), false],
    ["october28", at(year, 10, 28), true], ["blackFriday", nth(year, 11, 4, 4) + DAY_MS, false], ["christmas", at(year, 12, 25), true], ["secondChristmas", at(year, 12, 26), true],
  ];
  return all.map(([key, t, holiday]) => ({ key, date: iso(t), holiday })).sort((a, b) => a.date.localeCompare(b.date));
}

/** Said from eight days before, which is a week and a day to do something about it, until the day before. */
export const AHEAD = 8;
/** The next of them worth a word: none that was answered, and none the business has already written that it is closed on. */
export function nextDay(today: string, answered: readonly string[], closed: readonly string[]): (CalendarDay & { inDays: number }) | null {
  const year = Number(today.slice(0, 4)), now = Date.parse(`${today}T00:00:00Z`);
  for (const d of [...daysOf(year), ...daysOf(year + 1)]) {
    const inDays = Math.round((Date.parse(`${d.date}T00:00:00Z`) - now) / DAY_MS);
    if (inDays >= 1 && inDays <= AHEAD && !answered.includes(`${d.key}-${d.date}`) && !closed.includes(d.date)) return { ...d, inDays };
  }
  return null;
}
/** Where this calendar is the one on the wall. */
export const keepsIt = (timezone: string): boolean => timezone === "Europe/Athens" || timezone === "Asia/Nicosia" || timezone === "Asia/Famagusta";
