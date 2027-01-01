import { getLocale, getTranslations } from "next-intl/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { profileFor } from "@/lib/business/store";
import { localNow } from "@/lib/business/profile";
import { keepsIt, nextDay, type DayKey } from "@/lib/business/calendar";
import { BusinessDayAnswer } from "@/components/business/business-day-answer";

/**
 * A DAY THAT IS COMING (lib/business/calendar.ts): one line from a week before, for who has written
 * their business down and lives by this calendar, with what can be done about it. On the page of the
 * business, and as the first example under the field of Posts (`postForDay`); never on Home, where
 * «τίποτα άλλο στην οθόνη» is the owner's rule. Answered, it is not asked again.
 */
async function coming(userId: string) {
  const p = await profileFor(await createClient(), userId);
  const day = p && keepsIt(p.timezone) ? nextDay(localNow(new Date(), p.timezone).date, p.answered, p.closed) : null;
  if (!p || !day) return null;
  const t = await getTranslations("business.day"), locale = await getLocale();
  const names: Record<DayKey, string> = {
    newYear: t("names.newYear"), epiphany: t("names.epiphany"), winterSales: t("names.winterSales"), valentine: t("names.valentine"), smokeyThursday: t("names.smokeyThursday"), cleanMonday: t("names.cleanMonday"), womensDay: t("names.womensDay"), march25: t("names.march25"),
    goodFriday: t("names.goodFriday"), easter: t("names.easter"), easterMonday: t("names.easterMonday"), mayDay: t("names.mayDay"), mothersDay: t("names.mothersDay"), fathersDay: t("names.fathersDay"), whitMonday: t("names.whitMonday"), summerSales: t("names.summerSales"),
    august15: t("names.august15"), backToSchool: t("names.backToSchool"), october28: t("names.october28"), blackFriday: t("names.blackFriday"), christmas: t("names.christmas"), secondChristmas: t("names.secondChristmas"),
  };
  const date = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day.date}T00:00:00Z`));
  return { p, day, t, name: names[day.key], date, post: t("post", { day: names[day.key], date }) };
}
/** What is written under the field of Posts in these days, or null. */
export const postForDay = async (userId: string): Promise<string | null> => (await coming(userId).catch(() => null))?.post ?? null;

export async function BusinessDay({ user }: { user: User }) {
  const c = await coming(user.id);
  if (!c) return null;
  const { p, day, t, name, date } = c;
  // A day it is closed anyway by its own hours is not asked about; one with no hours written is.
  const weekday = (new Date(`${day.date}T00:00:00Z`).getUTCDay() + 6) % 7, askClosed = day.holiday && (!p.hours || p.hours[weekday].length > 0);
  return (
    <BusinessDayAnswer
      says={t("says", { day: name, date, count: day.inDays })} askClosed={askClosed}
      post={`/dashboard/posts?brief=${encodeURIComponent(c.post)}`}
    />
  );
}
