import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { localNow } from "@/lib/business/profile";
import { logApiError } from "@/lib/log-error";
import { daysBack, startOf } from "@/lib/morning/note";
import { pickToday, type Goal, type TodayItem } from "@/lib/goals/today";

/** How far back something is still «late» and not forgotten. */
const LATE_DAYS = 14;
const MOST = 50;

/** What is for today, read through the person's own client and by their own number. A table that is not there yet leaves its part out. */
export async function todayFor(db: SupabaseClient, userId: string, timezone: string, now = new Date()): Promise<{ items: TodayItem[]; left: number; from: string }> {
  const { date } = localNow(now, timezone), from = startOf(date, timezone), to = startOf(daysBack(date, -1), timezone), since = startOf(daysBack(date, LATE_DAYS), timezone);
  const read = async <T>(name: string, ask: PromiseLike<{ data: unknown; error: { code?: string } | null }>): Promise<T[]> => {
    const { data, error } = await ask;
    if (error && error.code !== "42P01" && error.code !== "42703" && error.code !== "PGRST205" && error.code !== "PGRST204") logApiError("goals:today", error, { name });
    return (error ? [] : (data ?? [])) as T[];
  };
  const [tasks, agreed, contacts, goals] = await Promise.all([
    read<{ id: string; title: string; due_at: string; timed: boolean }>("tasks", db.from("assistant_tasks").select("id, title, due_at, timed").eq("user_id", userId).eq("done", false).gte("due_at", since).lt("due_at", to).order("due_at").limit(MOST)),
    read<{ id: string; what: string; remind_at: string; meeting_id: string }>("meetings", db.from("meeting_actions").select("id, what, remind_at, meeting_id").eq("user_id", userId).eq("done", false).gte("remind_at", since).lt("remind_at", to).order("remind_at").limit(MOST)),
    read<{ id: string; lead_name: string; remind_at: string }>("contacts", db.from("leads").select("id, lead_name, remind_at").eq("user_id", userId).gte("remind_at", since).lt("remind_at", to).order("remind_at").limit(MOST)),
    read<Goal>("goals", db.from("ai_missions").select("id, goal, status, plan_steps, created_at").eq("user_id", userId).in("status", ["planning", "in_progress"]).order("created_at").limit(MOST)),
  ]);
  const dated: TodayItem[] = [
    ...tasks.map((t): TodayItem => ({ kind: "task", id: t.id, part: null, what: t.title, about: "", at: t.due_at, timed: t.timed, href: "/dashboard/assistant" })),
    ...agreed.map((m): TodayItem => ({ kind: "meeting", id: m.id, part: null, what: m.what, about: "", at: m.remind_at, timed: false, href: `/dashboard/meetings?record=${m.meeting_id}` })),
    ...contacts.map((c): TodayItem => ({ kind: "contact", id: c.id, part: null, what: c.lead_name, about: "", at: c.remind_at, timed: false, href: "/dashboard/sales" })),
  ];
  return { ...pickToday(dated, goals, from), from };
}
