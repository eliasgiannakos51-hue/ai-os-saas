import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logApiError } from "@/lib/log-error";
import { startOf } from "@/lib/morning/note";
import { localNow } from "@/lib/business/profile";
import { monthDays, plusDays } from "@/lib/goals/dates";
import type { Goal, TodayKind } from "@/lib/goals/today";

const MOST = 200;
/** Something of a day: `day` is the person's own day, `time` only when it has an hour. */
export type OfDay = { kind: TodayKind; id: string; part: number | null; what: string; about: string; day: string; time: string | null; done: boolean; href: string };

/** What the weeks of a month have, from where it already is: reminders, what was agreed in a meeting, contacts to call, and the steps of goals that have a day. */
export async function monthFor(db: SupabaseClient, userId: string, month: string, timezone: string): Promise<OfDay[]> {
  const days = monthDays(month), first = days[0], last = days[days.length - 1], from = startOf(first, timezone), to = startOf(plusDays(last, 1), timezone);
  const read = async <T>(name: string, ask: PromiseLike<{ data: unknown; error: { code?: string } | null }>): Promise<T[]> => {
    const { data, error } = await ask;
    if (error && error.code !== "42P01" && error.code !== "42703" && error.code !== "PGRST205" && error.code !== "PGRST204") logApiError("goals:month", error, { name });
    return (error ? [] : (data ?? [])) as T[];
  };
  const [tasks, agreed, contacts, goals] = await Promise.all([
    read<{ id: string; title: string; due_at: string; timed: boolean; done: boolean }>("tasks", db.from("assistant_tasks").select("id, title, due_at, timed, done").eq("user_id", userId).gte("due_at", from).lt("due_at", to).order("due_at").limit(MOST)),
    read<{ id: string; what: string; remind_at: string; meeting_id: string; done: boolean }>("meetings", db.from("meeting_actions").select("id, what, remind_at, meeting_id, done").eq("user_id", userId).gte("remind_at", from).lt("remind_at", to).order("remind_at").limit(MOST)),
    read<{ id: string; lead_name: string; remind_at: string }>("contacts", db.from("leads").select("id, lead_name, remind_at").eq("user_id", userId).gte("remind_at", from).lt("remind_at", to).order("remind_at").limit(MOST)),
    read<Goal>("goals", db.from("ai_missions").select("id, goal, status, plan_steps, created_at").eq("user_id", userId).in("status", ["planning", "in_progress", "completed"]).order("created_at", { ascending: false }).limit(100)),
  ]);
  const at = (iso: string) => localNow(new Date(iso), timezone);
  return [
    ...tasks.map((t): OfDay => ({ kind: "task", id: t.id, part: null, what: t.title, about: "", day: at(t.due_at).date, time: t.timed ? at(t.due_at).time : null, done: t.done, href: "/dashboard/assistant" })),
    ...agreed.map((m): OfDay => ({ kind: "meeting", id: m.id, part: null, what: m.what, about: "", day: at(m.remind_at).date, time: null, done: m.done, href: `/dashboard/meetings?record=${m.meeting_id}` })),
    ...contacts.map((c): OfDay => ({ kind: "contact", id: c.id, part: null, what: c.lead_name, about: "", day: at(c.remind_at).date, time: null, done: false, href: "/dashboard/sales" })),
    ...goals.flatMap((g) => (g.plan_steps?.steps ?? []).flatMap((s, part): OfDay[] => (s.due && s.due >= first && s.due <= last ? [{ kind: "step", id: g.id, part, what: s.text, about: g.goal, day: s.due, time: null, done: s.status === "completed", href: `/dashboard/mission?mission=${g.id}` }] : []))),
  ].sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? "99").localeCompare(b.time ?? "99"));
}
