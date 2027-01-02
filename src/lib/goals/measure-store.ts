import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Measure } from "@/lib/goals/measure";

const PAGE = 1_000;
/** What a measure that is counted stands at: what came in since the day it was set, or the contacts that were won since. Null for one that is typed. */
export async function countedFor(db: SupabaseClient, userId: string, m: Pick<Measure, "source" | "since">): Promise<number | null> {
  if (m.source === "typed") return null;
  if (m.source === "won") {
    const { count, error } = await db.from("leads").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("stage", "won").gte("stage_changed_at", `${m.since}T00:00:00Z`);
    if (error) throw error;
    return count ?? 0;
  }
  let sum = 0;
  for (let page = 0; page < 50; page++) {
    const { data, error } = await db.from("finance_entries").select("amount").eq("user_id", userId).eq("type", "income").or(`occurred_at.gte.${m.since}T00:00:00Z,and(occurred_at.is.null,created_at.gte.${m.since}T00:00:00Z)`).order("id", { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw error;
    sum += (data ?? []).reduce((n, r) => n + Math.abs(Number(r.amount) || 0), 0);
    if ((data ?? []).length < PAGE) break;
  }
  return Math.round(sum * 100) / 100;
}
