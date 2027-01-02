import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadMetricInputs } from "@/lib/billing/revenue-history";
import { sendOwnerAlert } from "@/lib/email/owner-alert";
import { notThere } from "@/lib/reports/store";
import { getSiteUrl } from "@/lib/site-url";
import { logApiError } from "@/lib/log-error";
import { cameBack, fiveWorst, ownerWeekEmail, worthSaying, type Trouble, type Week } from "@/lib/admin/week";

const WEEK_MS = 7 * 86_400_000;

/** Seven days back from `now`, read with the service role: numbers of the whole deployment, no line of anybody's. */
export async function loadOwnerWeek(users: readonly Pick<User, "id" | "created_at">[], now: Date): Promise<{ week: Week; worst: Trouble[] }> {
  const admin = createAdminClient(), since = new Date(now.getTime() - WEEK_MS).toISOString(), earlier = new Date(now.getTime() - 2 * WEEK_MS).toISOString();
  const [spent, metrics, said, open, disliked, faults] = await Promise.all([
    admin.from("ai_cost_log").select("user_id, real_cost_eur, created_at").gte("created_at", earlier).order("created_at", { ascending: false }).limit(50_000),
    loadMetricInputs(now),
    admin.from("reports").select("kind, reason, page").gte("created_at", since).limit(2_000),
    admin.from("reports").select("id", { count: "exact", head: true }).is("closed_at", null),
    admin.from("chat_messages").select("id", { count: "exact", head: true }).eq("rating", -1).gte("created_at", since),
    admin.from("production_errors").select("route, occurrence_count, first_seen_at").eq("resolved", false).gte("occurred_at", since).order("occurrence_count", { ascending: false }).limit(200),
  ]);
  if (spent.error) throw spent.error;
  // A list that could not be read is an empty one here, and a line in the log: one missing number is no reason for no email.
  for (const [stage, error] of [["reports", said.error], ["open", open.error], ["disliked", disliked.error], ["faults", faults.error]] as const) if (error && !notThere(error)) logApiError("/api/weekly-digest", error, { stage: `owner_week_${stage}` });
  const mine = (spent.data ?? []).filter((r) => r.created_at >= since), sum = (rows: { real_cost_eur: number | string | null }[]) => rows.reduce((t, r) => t + Number(r.real_cost_eur ?? 0), 0);
  return {
    week: {
      cost: sum(mine), before: sum((spent.data ?? []).filter((r) => r.created_at < since)), actions: mine.length, active: new Set(mine.map((r) => r.user_id)).size,
      joined: users.filter((u) => u.created_at >= since).length, accounts: users.length,
      month: metrics.mrrComplete ? metrics.mrrEur : null, paying: metrics.payingSubscribers, open: open.count ?? 0,
      second: cameBack(users, spent.data ?? [], now, 2), fourth: cameBack(users, spent.data ?? [], now, 4),
    },
    worst: fiveWorst((said.data ?? []) as { kind: string; reason: string; page: string }[], disliked.count ?? 0, (faults.data ?? []).map((f) => ({ route: String(f.route), times: Number(f.occurrence_count ?? 0), old: String(f.first_seen_at) < since }))),
  };
}

export async function sendOwnerWeek(users: readonly Pick<User, "id" | "created_at">[], now: Date): Promise<"sent" | "quiet" | "not_sent"> {
  const { week, worst } = await loadOwnerWeek(users, now);
  if (!worthSaying(week, worst)) return "quiet";
  return (await sendOwnerAlert("owner-week", ownerWeekEmail(week, worst, getSiteUrl()))).ok ? "sent" : "not_sent";
}
