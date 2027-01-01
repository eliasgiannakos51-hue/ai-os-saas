import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { localNow } from "@/lib/business/profile";
import { keepsIt, nextDay } from "@/lib/business/calendar";
import { profileFor } from "@/lib/business/store";
import { logApiError } from "@/lib/log-error";
import { IDEA_DAYS, NOTHING, daysBack, startOf, type Facts, type Say } from "@/lib/morning/note";
import { PLATFORMS, parseStoredPostSet } from "@/lib/posts/platforms";
import { CLIENT_HOME, type ClientKind } from "@/lib/client-link/rules";

/**
 * WHAT A MORNING HAS IN IT (lib/morning/note.ts says how it is said), read from the account's own
 * tables. Every query names the account, because the cron holds the server's own client; and each
 * stands by itself: a table that is not there yet, or that does not answer, leaves its line out and
 * the rest of the note goes.
 */
const MOST_ROWS_READ = 200;

export async function morningFacts(db: SupabaseClient, userId: string, o: { now: Date; timezone: string; locale: string; say: Say }): Promise<Facts> {
  const { now, timezone, locale, say } = o, { date, day } = localNow(now, timezone), from = startOf(date, timezone), to = startOf(daysBack(date, -1), timezone), yesterday = startOf(daysBack(date), timezone);
  const safe = async <T>(name: string, read: () => Promise<T>, none: T): Promise<T> => {
    try { return await read(); } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code !== "42P01" && code !== "42703" && code !== "PGRST205" && code !== "PGRST204") logApiError("morning:collect", err, { userId, name });
      return none;
    }
  };
  const ok = <T>(r: { data: T | null; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };
  const many = (r: { count: number | null; error: unknown }): number => { if (r.error) throw r.error; return r.count ?? 0; };
  const hour = (iso: string) => localNow(new Date(iso), timezone).time;
  const sum = (rows: { type: string; amount: number | string }[], type: string) => Math.round(rows.filter((r) => r.type === type).reduce((n, r) => n + Number(r.amount), 0) * 100) / 100;
  // Written by hand it may have no date of its own, and then it is of the day it was written; a file that was brought in with no dates is of no day.
  const entries = (a: string, b: string) => db.from("finance_entries").select("type, amount").eq("user_id", userId).or(`and(occurred_at.gte.${a},occurred_at.lt.${b}),and(occurred_at.is.null,import_id.is.null,created_at.gte.${a},created_at.lt.${b})`).limit(5_000).then((r) => ok(r) as { type: string; amount: number }[]);

  const [tasks, meetings, leads, coming, asking, sets, comments, forms, money, week, made, idea] = await Promise.all([
    safe("tasks", async () => (ok(await db.from("assistant_tasks").select("title, due_at, timed").eq("user_id", userId).eq("done", false).gte("due_at", from).lt("due_at", to).limit(MOST_ROWS_READ)) as { title: string; due_at: string; timed: boolean }[]).map((t) => ({ kind: "task" as const, what: t.title, at: t.timed ? hour(t.due_at) : null })), []),
    safe("meetings", async () => (ok(await db.from("meeting_actions").select("what, remind_at").eq("user_id", userId).eq("done", false).gte("remind_at", from).lt("remind_at", to).limit(MOST_ROWS_READ)) as { what: string; remind_at: string }[]).map((t) => ({ kind: "meeting" as const, what: t.what, at: hour(t.remind_at) })), []),
    safe("leads", async () => (ok(await db.from("leads").select("lead_name, remind_at").eq("user_id", userId).gte("remind_at", from).lt("remind_at", to).limit(MOST_ROWS_READ)) as { lead_name: string }[]).map((t) => ({ kind: "lead" as const, what: t.lead_name, at: null })), []),
    safe("bookings", async () => (ok(await db.from("business_bookings").select("name, hour, people").eq("user_id", userId).eq("status", "yes").eq("day", date).limit(MOST_ROWS_READ)) as { name: string; hour: string; people: number | null }[]).map((b) => ({ kind: "booking" as const, what: say("comes", { who: b.people ? `${b.name} (${b.people})` : b.name }), at: b.hour || null })), []),
    safe("asking", async () => many(await db.from("business_bookings").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "waiting").gte("day", date)), 0),
    safe("posts", async () => (ok(await db.from("generated_posts").select("posts").eq("user_id", userId).order("created_at", { ascending: false }).limit(40)) as { posts: unknown }[]).flatMap((r) => parseStoredPostSet(r.posts)?.posts ?? []), []),
    safe("comments", async () => {
      const { data, count, error } = await db.from("client_comments").select("link_id", { count: "exact" }).eq("user_id", userId).is("done_at", null).order("created_at", { ascending: false }).limit(1);
      if (error) throw error;
      const newest = data?.[0]?.link_id, link = newest ? (ok(await db.from("client_links").select("kind, item_id").eq("id", newest).eq("user_id", userId).maybeSingle()) as { kind: ClientKind; item_id: string } | null) : null;
      return { count: count ?? 0, at: link ? `${CLIENT_HOME[link.kind]}${link.item_id}` : null };
    }, { count: 0, at: null as string | null }),
    safe("forms", async () => many(await db.from("website_form_submissions").select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", yesterday).lt("created_at", from)), 0),
    safe("money", async () => { const rows = await entries(yesterday, from), income = sum(rows, "income"), expense = sum(rows, "expense"); return income || expense ? { income, expense } : null; }, null),
    // Monday morning looks at the seven days that ended last night.
    day === 0 ? safe("week", async () => { const a = startOf(daysBack(date, 7), timezone), b = startOf(daysBack(date, 14), timezone), [last, before] = await Promise.all([entries(a, from), entries(b, a)]); return { income: sum(last, "income"), before: sum(before, "income") }; }, null) : null,
    date.endsWith("-01") ? safe("made", async () => {
      const a = startOf(`${daysBack(date).slice(0, 7)}-01`, timezone), count = async (table: string) => many(await db.from(table).select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", a).lt("created_at", from));
      const [documents, images, posts, slides, sites] = await Promise.all(["user_documents", "generated_images", "generated_posts", "ai_presentations", "user_websites"].map((t) => count(t)));
      return { month: new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(new Date(`${daysBack(date)}T00:00:00Z`)), documents, images, posts, slides, sites };
    }, null) : null,
    safe("idea", async () => {
      const p = await profileFor(db, userId), next = p && keepsIt(p.timezone) ? nextDay(date, p.answered, p.closed) : null;
      return next && IDEA_DAYS.includes(next.inDays) ? { says: say("idea", { day: say(`names.${next.key}`), count: next.inDays }), href: "/dashboard/my-business" } : null;
    }, null),
  ]);
  const planned = sets.filter((x) => x.at && x.at >= from), tomorrow = startOf(daysBack(date, -2), timezone);
  return {
    ...NOTHING,
    today: [...tasks, ...meetings, ...leads, ...coming, ...planned.filter((x) => x.approvedAt && x.at! < to).map((x) => ({ kind: "post" as const, what: say("postOn", { platform: PLATFORMS[x.platform].label }), at: hour(x.at!) }))],
    waiting: { comments: comments.count, commentsAt: comments.at, forms, bookings: asking, posts: planned.filter((x) => !x.approvedAt && x.at! < tomorrow).length },
    money, week, made, idea,
  };
}
