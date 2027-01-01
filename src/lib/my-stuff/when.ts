/** The day of a thing as it is said: today, yesterday, then the date, with its year when it is another year's. */
export function dayWord(iso: string, locale: string, now: number = Date.now()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const today = new Date(now), midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(today) - midnight(at)) / 86_400_000);
  if (days === 0 || days === 1) return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day").replace(/^./u, (c) => c.toLocaleUpperCase(locale));
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", ...(at.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) }).format(at);
}
/** And its hour, for the one that is open. */
export const hourWord = (iso: string, locale: string): string => (Number.isNaN(Date.parse(iso)) ? "" : new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso)));
