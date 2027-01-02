import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPaused } from "@/lib/billing/problems";
import { localNow, priceText } from "@/lib/business/profile";
import { emailLocaleFor, emailTranslator, type EmailTranslator } from "@/lib/email/email-locale";
import { isFeatureOn } from "@/lib/flags/flags";
import { formatNumber } from "@/lib/format-number";
import { standingOf, toMeasure } from "@/lib/goals/measure";
import { countedFor } from "@/lib/goals/measure-store";
import { logApiError } from "@/lib/log-error";
import { readOutcome } from "@/lib/meetings/outcome";
import { readZone } from "@/lib/morning/note";
import { toTelegram } from "@/lib/morning/send";
import { createNotification } from "@/lib/notifications/store";
import { sendPushToUser } from "@/lib/push/web-push";
import { quietOf, type BoardLead } from "@/lib/sales/pipeline";
import { isLeadStage } from "@/lib/sales/stages";
import type { MissionPlan } from "@/types/mission";
import { NO_WEEK, goalLines, isQuiet, isWeek, nextOf, weekLines, weekMessage, type GoalWeek, type Week, type WeekRow } from "@/lib/week/note";

const NOT_THERE = new Set(["42P01", "42703", "PGRST205", "PGRST204"]);

/** Seven days back from this minute, and the seven before those: sent each week at the same hour, no day is said twice and none is left out. Every query names the account; a table or a column that is not there yet leaves its part out. */
export async function weekOf(db: SupabaseClient, userId: string, o: { now: Date; timezone: string }): Promise<Week> {
  const { date } = localNow(o.now, o.timezone), ago = (days: number) => new Date(o.now.getTime() - days * 86_400_000).toISOString(), from = ago(7), to = ago(0), before = ago(14), soon = ago(-7);
  const safe = async <T>(name: string, read: () => Promise<T>, none: T): Promise<T> => { try { return await read(); } catch (err) { if (!NOT_THERE.has(String((err as { code?: string } | null)?.code))) logApiError("week:read", err, { name }); return none; } };
  const rows = <T>(r: { data: unknown; error: unknown }): T[] => { if (r.error) throw r.error; return (r.data ?? []) as T[]; };
  const count = async (table: string) => { const r = await db.from(table).select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", from).lte("created_at", to); if (r.error) throw r.error; return r.count ?? 0; };
  const [documents, slides, images, posts, sites, money, contacts, meetings, goals, noPosts] = await Promise.all([
    ...["user_documents", "ai_presentations", "generated_images", "generated_posts", "user_websites"].map((t) => safe(t, () => count(t), 0)),
    safe("money", async () => {
      const list = rows<{ type: string; amount: number; occurred_at: string | null; created_at: string }>(await db.from("finance_entries").select("type, amount, occurred_at, created_at").eq("user_id", userId).or(`and(occurred_at.gte.${before},occurred_at.lte.${to}),and(occurred_at.is.null,import_id.is.null,created_at.gte.${before},created_at.lte.${to})`).limit(5_000));
      const sum = (type: string, late: boolean) => Math.round(list.filter((r) => r.type === type && Date.parse(r.occurred_at ?? r.created_at) >= Date.parse(from) === late).reduce((n, r) => n + Math.abs(Number(r.amount) || 0), 0) * 100) / 100, income = sum("income", true), expense = sum("expense", true);
      return income || expense ? { income, expense, before: sum("income", false) } : null;
    }, null as Week["money"]),
    safe("contacts", async () => {
      const list = rows<Record<string, unknown>>(await db.from("leads").select("*").eq("user_id", userId).limit(5_000)), since = (v: unknown) => typeof v === "string" && Date.parse(v) >= Date.parse(from);
      const open = list.map((l) => ({ stage: isLeadStage(l.stage) ? l.stage : "new", touched_at: (l.touched_at as string | null | undefined) ?? null, remind_at: (l.remind_at as string | null | undefined) ?? null })) as Pick<BoardLead, "stage" | "touched_at" | "remind_at">[];
      return { added: list.filter((l) => since(l.created_at) && !l.import_id).length, won: list.filter((l) => l.stage === "won" && since(l.stage_changed_at)).length, quiet: quietOf(open, o.now.getTime()).length };
    }, NO_WEEK.contacts),
    safe("meetings", async () => {
      const list = rows<{ id: string }>(await db.from("meetings").select("id").eq("user_id", userId).gte("created_at", from).lte("created_at", to).order("created_at", { ascending: false }).limit(50));
      // By itself: its column is newer than the meetings (20270129000000_meeting_outcome.sql).
      const left = list.length ? await safe("open", async () => rows<{ id: string; outcome: unknown }>(await db.from("meetings").select("id, outcome").eq("user_id", userId).in("id", list.map((m) => m.id))).flatMap((m) => { const what = readOutcome(m.outcome)?.open[0]; return what ? [{ what, id: m.id }] : []; })[0] ?? null, null) : null;
      return { count: list.length, open: left };
    }, NO_WEEK.meetings),
    safe("goals", async () => {
      const list = rows<{ id: string; goal: string; plan_steps: MissionPlan | null }>(await db.from("ai_missions").select("id, goal, plan_steps").eq("user_id", userId).in("status", ["planning", "in_progress"]).order("created_at").limit(20));
      const measured = await safe("measures", async () => new Map(rows<Record<string, unknown>>(await db.from("goal_measures").select("*").eq("user_id", userId)).map((r) => [String(r.goal_id), toMeasure(r)])), new Map());
      return Promise.all(list.map(async (g): Promise<GoalWeek> => {
        const steps = g.plan_steps?.steps ?? [], open = steps.filter((s) => s.status !== "completed"), m = measured.get(g.id), s = m ? standingOf(m, date, await safe("counted", () => countedFor(db, userId, m), 0)) : null;
        return { id: g.id, goal: String(g.goal).slice(0, 120), done: steps.length - open.length, steps: steps.length, next: open[0]?.text?.trim().slice(0, 160) || null, late: open.filter((x) => x.due && x.due < date).length, measure: m && s ? { name: m.name, percent: s.percent, behind: s.pace === "behind", over: s.over, done: s.done, look: s.look, aWeek: s.aWeek, by: m.by } : null };
      }));
    }, [] as GoalWeek[]),
    safe("posts ahead", async () => {
      const list = rows<{ posts: { posts?: { at?: string }[] } | null }>(await db.from("generated_posts").select("posts").eq("user_id", userId).eq("status", "done").order("created_at", { ascending: false }).limit(60));
      return list.length > 0 && !list.some((r) => (r.posts?.posts ?? []).some((p) => p.at && p.at > to && p.at <= soon));
    }, false),
  ]);
  return { made: { documents, slides, images, posts, sites } as Week["made"], money, contacts, meetings, goals, noPosts } as Week;
}

const words = (t: EmailTranslator, locale: string) => {
  const say = (at: string) => (key: string, values?: Record<string, string | number>) => (typeof values?.count === "number" ? t.n(`${at}.${key}`, values.count, values) : t(`${at}.${key}`, values));
  return { say: say("week.note"), made: say("morning.note"), money: (n: number) => priceText(n, "EUR", locale), number: (n: number) => formatNumber(n, locale), day: (d: string) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)) };
};
/** What a week would say now: for the settings, before anybody turns it on. */
export async function showWeek(db: SupabaseClient, userId: string, o: { now: Date; timezone: string; locale: string }) {
  const w = await weekOf(db, userId, o), s = words(emailTranslator(o.locale), o.locale), next = nextOf(w, s.say, s.number, s.day);
  return isQuiet(w) ? { had: [{ text: s.say("quiet"), href: null }], goals: [], next: next.slice(0, 1) } : { had: weekLines(w, s.say, s.made, s.money, s.number), goals: goalLines(w, s.say, s.number), next };
}

/** ONE PERSON'S WEEK, a message of their talk «Η εβδομάδα σου» in Chat; the day is taken first, in one statement that only one run can win. A talk that they deleted is begun again. */
export async function sendWeek(row: WeekRow, now: Date): Promise<"sent" | "not_due" | "taken"> {
  const admin = createAdminClient(), userId = row.user_id, timezone = readZone(row.timezone), local = localNow(now, timezone);
  if (!isWeek(row, local)) return "not_due";
  const { data: account } = await admin.auth.admin.getUserById(userId);
  if (!account?.user || !(await isFeatureOn("week-note", account.user)) || (await isPaused(admin, userId))) return "not_due";
  const { data: mine, error } = await admin.from("morning_notes").update({ last_week: local.date }).eq("user_id", userId).or(`last_week.is.null,last_week.neq.${local.date}`).select("user_id");
  if (error) throw error;
  if (!mine?.length) return "taken";
  const locale = await emailLocaleFor(userId), t = emailTranslator(locale), s = words(t, locale), week = await weekOf(admin, userId, { now, timezone }), content = weekMessage(week, s), title = t("week.title");
  let talk = row.week_talk;
  if (talk) { const { data: there } = await admin.from("chat_conversations").select("id").eq("id", talk).eq("user_id", userId).maybeSingle(); if (!there) talk = null; }
  if (!talk) {
    const { data: made, error: talkError } = await admin.from("chat_conversations").insert({ user_id: userId, title }).select("id").single();
    if (talkError || !made) throw talkError ?? new Error("no talk");
    talk = String(made.id);
    await admin.from("morning_notes").update({ week_talk: talk }).eq("user_id", userId);
  }
  const { error: writeError } = await admin.from("chat_messages").insert({ conversation_id: talk, user_id: userId, role: "assistant", content });
  if (writeError) throw writeError;
  await admin.from("chat_conversations").update({ updated_at: now.toISOString() }).eq("id", talk).eq("user_id", userId);
  const next = nextOf(week, s.say, s.number, s.day), lines = isQuiet(week) ? [{ text: s.say("quiet"), href: null }, ...next.slice(0, 1)] : [...weekLines(week, s.say, s.made, s.money, s.number), ...next], url = `/dashboard/chat?c=${talk}`;
  await createNotification({ userId, source: "morning", title, body: (next.length ? next : lines).map((l) => `• ${l.text}`).join("\n"), url });
  await sendPushToUser(userId, "mission_reminders", { title, body: (next[0] ?? lines[0])!.text, url, tag: `week-${local.date}` });
  if (row.telegram) await toTelegram(admin, userId, title, lines).catch((err) => logApiError("week:telegram", err, { userId }));
  return "sent";
}
