import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { localNow } from "@/lib/business/profile";
import { emailTranslator } from "@/lib/email/email-locale";
import { learnedFrom, toEntry, type Category, type Row } from "@/lib/finance/month";
import { isLeadStage } from "@/lib/sales/stages";
import { readBooks } from "@/lib/sheets/saved";
import { sheetToTable } from "@/lib/dashboards/sources";
import type { LiveSource } from "@/lib/dashboards/source";
import type { Table } from "@/lib/dashboards/spec";

/** As many rows as one reading holds, the newest. */
export const MOST_LIVE_ROWS = 5_000;
const NAMES: Record<Category, string> = { sales: "names.sales", other_income: "names.other_income", goods: "names.goods", rent: "names.rent", utilities: "names.utilities", staff: "names.staff", taxes: "names.taxes", marketing: "names.marketing", travel: "names.travel", equipment: "names.equipment", services: "names.services", other: "names.other" };

/**
 * The table as it is now, of this person alone: every query names them, so it is the same through their own
 * client and through the server's (the cron). Null when it is gone or there is nothing in it.
 */
export async function liveTable(db: SupabaseClient, userId: string, from: LiveSource, timezone: string): Promise<{ table: Table; name: string } | null> {
  const t = emailTranslator(from.locale), day = (iso: string) => localNow(new Date(iso), timezone).date;
  if (from.kind === "sheet") {
    const { data, error } = await db.from("user_sheets").select("title, books").eq("id", from.id).eq("user_id", userId).maybeSingle();
    if (error) throw error;
    const books = data ? readBooks(data.books) : null, table = books?.[1] ? sheetToTable(books[1]) : null;
    return table ? { table, name: String(data?.title ?? "") || t("dashboard.dashboards.sheet") } : null;
  }
  if (from.kind === "finance") {
    const { data, error } = await db.from("finance_entries").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(MOST_LIVE_ROWS);
    if (error) throw error;
    const all = (data ?? []) as Row[], learned = learnedFrom(all);
    const rows = all.flatMap((r) => { const e = toEntry(r, learned, day); return e ? [[e.day, t(e.type === "income" ? "financeMonth.income" : "financeMonth.expense"), e.description, t(`financeMonth.${NAMES[e.category]}`), String(e.amount)]] : []; });
    return rows.length ? { table: { headers: ["day", "kind", "what", "category", "amount"].map((k) => t(`financeMonth.file.${k}`)), rows }, name: t("dashboardLive.finance") } : null;
  }
  const { data, error } = await db.from("leads").select("lead_name, stage, created_at, stage_changed_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(MOST_LIVE_ROWS);
  if (error) throw error;
  const rows = (data ?? []).map((r) => [String(r.lead_name ?? ""), t(`dashboard.sales.stages.${isLeadStage(r.stage) ? r.stage : "new"}`), day(String(r.created_at)), day(String(r.stage_changed_at ?? r.created_at))]);
  return rows.length ? { table: { headers: [t("dashboardLive.columns.contact"), t("dashboardLive.columns.stage"), t("dashboardLive.columns.added"), t("dashboardLive.columns.moved")], rows }, name: t("dashboardLive.sales") } : null;
}
