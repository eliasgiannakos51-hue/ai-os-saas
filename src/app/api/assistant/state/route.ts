import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { resolveEffectivePlan } from "@/lib/billing/credits";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import { getUsableAccessToken } from "@/lib/integrations/store";
import { readCalendar, readWaitingMail } from "@/lib/integrations/read";
import { isMissingTable } from "@/lib/assistant/missing-table";
import { missionProgress, readEvent, type AssistantState, type DayAgent, type DayEvent, type DayLog, type DayMission } from "@/lib/assistant/day";

export const dynamic = "force-dynamic";

/**
 * EVERYTHING THE ASSISTANT'S SCREENS SHOW, read once (lib/assistant/day.ts
 * is the shape). Reads only, on the person's own client, so RLS holds every
 * row; no model is asked and nothing is spent. Each part stands alone: one
 * that cannot be read is null, and the others still arrive.
 *
 * `?calendar=1` also asks Google (Calendar, and Gmail for letters with no
 * answer), when the person has connected it. The page
 * asks for it on opening and every few minutes, not on every refresh.
 */
const DAY = 86_400_000;
type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const orNull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("assistant-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const params = new URL(request.url).searchParams;
  const tz = params.get("tz") ?? "";
  const timeZone = tz.length <= 64 && isValidTimeZone(tz) ? tz : "UTC";
  const week = new Date(Date.now() - 7 * DAY).toISOString();
  const mine = user.id;

  /** One part: its rows, or null when it could not be read (said in the log unless its table is simply not there yet). */
  async function part<T>(stage: string, run: () => Promise<T>): Promise<T | null> {
    try { return await run(); }
    catch (err) {
      if (!isMissingTable(err as { code?: string })) logApiError("/api/assistant/state", err, { stage });
      return null;
    }
  }
  const rows = async (q: PromiseLike<{ data: unknown; error: unknown }>): Promise<Row[]> => {
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []) as Row[];
  };
  const count = async (q: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> => {
    const { count: n, error } = await q;
    if (error) throw error;
    return n ?? 0;
  };

  const [plan, credits, projects, missionRows, agentRows, runRows, actions, memory, unread, weekly, events, mail] = await Promise.all([
    part("plan", () => resolveEffectivePlan(user)),
    part("credits", async () => {
      const [r] = await rows(supabase.from("user_credits").select("credits_remaining, credits_total").eq("user_id", mine).limit(1));
      return r ? { left: Number(r.credits_remaining) || 0, total: Number(r.credits_total) || 0 } : null;
    }),
    part("projects", async () => (await rows(supabase.from("projects").select("id, name").eq("user_id", mine).eq("status", "active").order("updated_at", { ascending: false }).limit(5)))
      .map((r) => ({ id: str(r.id), name: str(r.name) }))),
    part("missions", () => rows(supabase.from("ai_missions").select("id, goal, status, plan_steps, updated_at").eq("user_id", mine).order("updated_at", { ascending: false }).limit(12))),
    part("agents", () => rows(supabase.from("user_agents").select("id, name, status, last_run_at, next_run_at, consecutive_failures, processing_started_at").eq("user_id", mine).order("created_at", { ascending: true }).limit(12))),
    part("runs", () => rows(supabase.from("agent_runs").select("id, agent_id, status, started_at, finished_at, output").eq("user_id", mine).order("started_at", { ascending: false }).limit(12))),
    part("actions", async () => (await rows(supabase.from("meeting_actions").select("id, what, due_date, meeting_id").eq("user_id", mine).eq("done", false).order("due_date", { ascending: true, nullsFirst: false }).limit(8)))
      .map((r) => ({ id: str(r.id), what: str(r.what), due: orNull(r.due_date), meeting: str(r.meeting_id) }))),
    part("memory", async () => {
      const [n, latest] = await Promise.all([
        count(supabase.from("chat_memory").select("id", { count: "exact", head: true }).eq("user_id", mine)),
        rows(supabase.from("chat_memory").select("id, memory_text").eq("user_id", mine).order("last_seen_at", { ascending: false }).limit(60)),
      ]);
      return { count: n, latest: latest.map((r) => ({ id: str(r.id), text: str(r.memory_text) })) };
    }),
    part("unread", () => count(supabase.from("user_notifications").select("id", { count: "exact", head: true }).eq("user_id", mine).is("read_at", null))),
    part("week", async () => {
      const since = (table: string, column: string) => count(supabase.from(table).select("id", { count: "exact", head: true }).eq("user_id", mine).gte(column, week));
      const [chats, missions, meetings, runs] = await Promise.all([since("chat_conversations", "created_at"), since("ai_missions", "created_at"), since("meetings", "created_at"), since("agent_runs", "started_at")]);
      return { chats, missions, meetings, runs };
    }),
    params.get("calendar") !== "1" ? Promise.resolve(null) : part("calendar", async (): Promise<{ connected: boolean; list: DayEvent[] }> => {
      const token = await getUsableAccessToken(mine, "google_calendar");
      if (!token.ok) return { connected: false, list: [] };
      const day = (n: number) => new Date(Date.now() + n * DAY).toLocaleDateString("en-CA", { timeZone });
      const read = await readCalendar(token.accessToken, "*", 30, { from: day(0), to: day(31), timeZone });
      return { connected: true, list: read.ok ? read.items.map(readEvent).filter((e): e is DayEvent => e !== null) : [] };
    }),
    params.get("calendar") !== "1" ? Promise.resolve(null) : part("mail", async () => {
      const token = await getUsableAccessToken(mine, "gmail");
      if (!token.ok) return null;
      const read = await readWaitingMail(token.accessToken);
      return read.ok ? { waiting: read.waiting } : null;
    }),
  ]);

  const outputs = new Map<string, Row>();
  for (const r of runRows ?? []) if (!outputs.has(str(r.agent_id))) outputs.set(str(r.agent_id), r);
  const agents: DayAgent[] | null = agentRows?.map((a) => {
    const last = outputs.get(str(a.id));
    const working = last?.status === "running" || Boolean(a.processing_started_at);
    return {
      id: str(a.id), name: str(a.name),
      status: working ? "working" : a.status !== "active" ? "paused" : Number(a.consecutive_failures) > 0 ? "failing" : "active",
      lastRunAt: orNull(a.last_run_at), nextRunAt: orNull(a.next_run_at),
      lastOutput: last ? str(last.output).slice(0, 160) || null : null,
    };
  }) ?? null;
  const missions: DayMission[] | null = missionRows?.map((m) => ({ id: str(m.id), goal: str(m.goal).slice(0, 200), status: str(m.status), updatedAt: str(m.updated_at), ...missionProgress(m.plan_steps) })) ?? null;
  const names = new Map((agentRows ?? []).map((a) => [str(a.id), str(a.name)]));
  const log: DayLog[] | null = runRows === null && missions === null ? null : [
    ...(runRows ?? []).map((r) => ({ at: str(r.finished_at) || str(r.started_at), kind: "agent" as const, title: names.get(str(r.agent_id)) ?? "", ok: r.status === "running" ? null : r.status === "success", href: "/dashboard/agents" })),
    ...(missions ?? []).map((m) => ({ at: m.updatedAt, kind: "mission" as const, title: m.goal, ok: m.status === "failed" ? false : m.status === "completed" ? true : null, href: "/dashboard/mission" })),
  ].filter((l) => l.at).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 12);

  const state: AssistantState = { plan: plan?.slug ?? "free", credits, projects, missions, agents, log, actions, events, mail, memory, unread, week: weekly };
  return NextResponse.json({ ok: true, state });
}
