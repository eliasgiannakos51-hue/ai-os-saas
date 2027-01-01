import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingColumn } from "@/lib/assistant/missing-table";
import { localNow } from "@/lib/business/profile";
import { startOf } from "@/lib/morning/note";
import { MOST_ENTRIES, changesSince, learnedFrom, monthBy, monthOf, toEntry, type Entry, type Row } from "@/lib/finance/month";

/** A month and the one before it, in the person's own time, through their own client. `ready`: a category can be put right (20270116000000_finance_month.sql has been run). */
export async function loadMonth(db: SupabaseClient, userId: string, month: string, timezone: string) {
  const from = startOf(`${monthBy(month, -1)}-01`, timezone), to = startOf(`${monthBy(month, 1)}-01`, timezone);
  // An entry with no day of its own is of the day it was written.
  const [{ data, error }, said] = await Promise.all([
    db.from("finance_entries").select("*").eq("user_id", userId).or(`and(occurred_at.gte.${from},occurred_at.lt.${to}),and(occurred_at.is.null,created_at.gte.${from},created_at.lt.${to})`).order("created_at", { ascending: false }).limit(MOST_ENTRIES),
    db.from("finance_entries").select("description, type, category").eq("user_id", userId).not("category", "is", null).is("source_ref", null).order("updated_at", { ascending: false }).limit(1_000),
  ]);
  if (error) throw error;
  if (said.error && !isMissingColumn(said.error)) throw said.error;
  const learned = learnedFrom((said.data ?? []) as Row[]), day = (iso: string) => localNow(new Date(iso), timezone).date;
  const all = ((data ?? []) as Row[]).flatMap((r): Entry[] => { const e = toEntry(r, learned, day); return e ? [e] : []; });
  const entries = all.filter((e) => e.day.startsWith(month)).sort((a, b) => b.day.localeCompare(a.day)), before = all.filter((e) => e.day.startsWith(monthBy(month, -1)));
  const now = monthOf(entries), was = monthOf(before);
  return { month, ready: !said.error, entries, ...now, before: before.length > 0 ? { income: was.income, expense: was.expense } : null, changes: before.length > 0 ? changesSince(now, was) : [], cut: (data ?? []).length >= MOST_ENTRIES };
}
