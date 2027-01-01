import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPaused } from "@/lib/billing/problems";
import { localNow, priceText } from "@/lib/business/profile";
import { emailLocaleFor, emailTranslator, type EmailTranslator } from "@/lib/email/email-locale";
import { eveningLines, isEvening, type Evening } from "@/lib/evening/note";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { morningFacts } from "@/lib/morning/collect";
import { daysBack, readZone, startOf, type Line } from "@/lib/morning/note";
import { toTelegram } from "@/lib/morning/send";
import { createNotification } from "@/lib/notifications/store";
import { sendPushToUser } from "@/lib/push/web-push";

/** What an evening has in it, from the account's own tables: every query names the account, and a table that does not answer leaves its line out. */
export async function makeEvening(db: SupabaseClient, userId: string, o: { now: Date; timezone: string; locale: string; t: EmailTranslator }): Promise<Line[]> {
  const { now, timezone, locale, t } = o, { date } = localNow(now, timezone), from = startOf(date, timezone), to = startOf(daysBack(date, -1), timezone);
  const say = (at: string) => (key: string, values?: Record<string, string | number>) => { const k = key.startsWith("names.") ? `business.day.${key}` : `${at}.${key}`; return typeof values?.count === "number" && key !== "andMore" ? t.n(k, values.count, values) : t(k, values); };
  const safe = async <T>(name: string, read: () => Promise<T>, none: T): Promise<T> => { try { return await read(); } catch (err) { const code = (err as { code?: string } | null)?.code; if (code !== "42P01" && code !== "42703" && code !== "PGRST205" && code !== "PGRST204") logApiError("evening:collect", err, { userId, name }); return none; } };
  const ok = <T>(r: { data: T | null; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };
  const titles = (rows: { title: string }[]) => rows.map((r) => String(r.title).trim()).filter(Boolean);
  const count = async (table: string) => { const r = await db.from(table).select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", from).lt("created_at", to); if (r.error) throw r.error; return r.count ?? 0; };
  const [done, left, money, made, tomorrow] = await Promise.all([
    safe("done", async () => titles(ok(await db.from("assistant_tasks").select("title").eq("user_id", userId).eq("done", true).gte("done_at", from).lt("done_at", to).order("done_at", { ascending: true }).limit(50)) as { title: string }[]), []),
    safe("left", async () => titles(ok(await db.from("assistant_tasks").select("title").eq("user_id", userId).eq("done", false).gte("due_at", from).lt("due_at", to).order("due_at", { ascending: true }).limit(50)) as { title: string }[]), []),
    safe("money", async () => {
      const rows = ok(await db.from("finance_entries").select("type, amount").eq("user_id", userId).or(`and(occurred_at.gte.${from},occurred_at.lt.${to}),and(occurred_at.is.null,import_id.is.null,created_at.gte.${from},created_at.lt.${to})`).limit(2_000)) as { type: string; amount: number | string }[];
      const sum = (type: string) => Math.round(rows.filter((r) => r.type === type).reduce((n, r) => n + Number(r.amount), 0) * 100) / 100, income = sum("income"), expense = sum("expense");
      return income || expense ? { income, expense } : null;
    }, null),
    safe("made", async () => { const [documents, images, posts, slides, sites] = await Promise.all(["user_documents", "generated_images", "generated_posts", "ai_presentations", "user_websites"].map((x) => count(x))); return { documents, images, posts, slides, sites }; }, null),
    // Tomorrow is the morning's own question, asked a day early.
    morningFacts(db, userId, { now: new Date(Date.parse(to) + 12 * 3_600_000), timezone, locale, say: say("morning.note") }).then((f) => f.today),
  ]);
  const e: Evening = { done, left, money, made, tomorrow };
  return eveningLines(e, say("evening.note"), say("morning.note"), (n) => priceText(n, "EUR", locale));
}

export type EveningRow = { user_id: string; evening: boolean; evening_hour: number; timezone: string; telegram: boolean; last_evening: string | null };
/** ONE PERSON'S EVENING, as lib/morning/send.ts sends a morning: the day is taken first, in one statement that only one run can win. */
export async function sendEvening(row: EveningRow, now: Date): Promise<"sent" | "nothing" | "not_due" | "taken"> {
  const admin = createAdminClient(), userId = row.user_id, timezone = readZone(row.timezone), local = localNow(now, timezone);
  if (!isEvening(row, local)) return "not_due";
  const { data: account } = await admin.auth.admin.getUserById(userId);
  if (!account?.user || !(await isFeatureOn("evening-note", account.user)) || (await isPaused(admin, userId))) return "not_due";
  const { data: mine, error } = await admin.from("morning_notes").update({ last_evening: local.date }).eq("user_id", userId).or(`last_evening.is.null,last_evening.neq.${local.date}`).select("user_id");
  if (error) throw error;
  if (!mine?.length) return "taken";
  const locale = await emailLocaleFor(userId), t = emailTranslator(locale), lines = await makeEvening(admin, userId, { now, timezone, locale, t });
  if (!lines.length) return "nothing";
  const title = t("evening.title"), url = lines.find((l) => l.href)?.href ?? "/dashboard";
  await createNotification({ userId, source: "morning", title, body: lines.map((l) => `• ${l.text}`).join("\n"), url });
  await sendPushToUser(userId, "mission_reminders", { title, body: lines[0].text, url, tag: `evening-${local.date}` });
  if (row.telegram) await toTelegram(admin, userId, title, lines).catch((err) => logApiError("evening:telegram", err, { userId }));
  return "sent";
}
