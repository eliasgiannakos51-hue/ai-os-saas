import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { isPaused } from "@/lib/billing/problems";
import { emailLocaleFor, emailTranslator, type EmailTranslator } from "@/lib/email/email-locale";
import { escapeHtml, escapeTelegramHtml as safe } from "@/lib/html-escape";
import { logApiError } from "@/lib/log-error";
import { localNow, priceText } from "@/lib/business/profile";
import { createNotification } from "@/lib/notifications/store";
import { sendPushToUser } from "@/lib/push/web-push";
import { getSiteUrl } from "@/lib/site-url";
import { tell } from "@/lib/telegram/bot-api";
import { openChatId } from "@/lib/telegram/identity";
import { morningFacts } from "@/lib/morning/collect";
import { isDue, noteLines, readZone, type Line } from "@/lib/morning/note";

export async function makeNote(db: SupabaseClient, userId: string, o: { now: Date; timezone: string; locale: string; t: EmailTranslator }): Promise<Line[]> {
  const say = (key: string, values?: Record<string, string | number>) => {
    const at = key.startsWith("names.") ? `business.day.${key}` : `morning.note.${key}`;
    return typeof values?.count === "number" ? o.t.n(at, values.count, values) : o.t(at, values);
  };
  return noteLines(await morningFacts(db, userId, { ...o, say }), say, (n) => priceText(n, "EUR", o.locale));
}

export type Row = { user_id: string; wanted: boolean; hour: number; timezone: string; telegram: boolean; last_day: string | null };
export type Went = "sent" | "nothing" | "not_due" | "taken";

/**
 * ONE PERSON'S MORNING. The day is taken first, in one statement that only one run can win; then the
 * note is made and goes to the bell, and to the Telegram chat that they connected if they asked for
 * it there. An account that is paused, or that the switch is closed to, gets none.
 */
export async function sendMorning(row: Row, now: Date): Promise<Went> {
  const admin = createAdminClient(), userId = row.user_id, local = localNow(now, readZone(row.timezone));
  if (!isDue(row, local)) return "not_due";
  const { data: account } = await admin.auth.admin.getUserById(userId);
  if (!account?.user || !(await isFeatureOn("morning", account.user)) || (await isPaused(admin, userId))) return "not_due";
  const { data: mine, error } = await admin.from("morning_notes").update({ last_day: local.date }).eq("user_id", userId).or(`last_day.is.null,last_day.neq.${local.date}`).select("user_id");
  if (error) throw error;
  if (!mine?.length) return "taken";
  const locale = await emailLocaleFor(userId), t = emailTranslator(locale), lines = await makeNote(admin, userId, { now, timezone: readZone(row.timezone), locale, t });
  if (!lines.length) return "nothing";
  const title = t("morning.title"), body = lines.map((l) => `• ${l.text}`).join("\n");
  const url = lines.find((l) => l.href)?.href ?? "/dashboard";
  await createNotification({ userId, source: "morning", title, body, url });
  await sendPushToUser(userId, "mission_reminders", { title, body: lines[0].text, url, tag: `morning-${local.date}` });
  if (row.telegram) await toTelegram(admin, userId, title, lines).catch((err) => logApiError("morning:telegram", err, { userId }));
  return "sent";
}

/** The evening note goes the same way (lib/evening/send.ts). */
export async function toTelegram(admin: SupabaseClient, userId: string, title: string, lines: readonly Line[]): Promise<void> {
  const { data } = await admin.from("telegram_links").select("chat_id_encrypted").eq("user_id", userId).maybeSingle();
  if (!data?.chat_id_encrypted) return;
  const site = getSiteUrl();
  await tell(openChatId(String(data.chat_id_encrypted), userId), `<b>${safe(title)}</b>\n${lines.map((l) => `• ${l.href ? `<a href="${escapeHtml(site + l.href)}">${safe(l.text)}</a>` : safe(l.text)}`).join("\n")}`);
}
