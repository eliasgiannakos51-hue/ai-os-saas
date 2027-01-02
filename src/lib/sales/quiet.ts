import "server-only";
import type { User } from "@supabase/supabase-js";
import type { createAdminClient } from "@/lib/supabase/admin";
import { isMissingColumn } from "@/lib/assistant/missing-table";
import { isFeatureOn } from "@/lib/flags/flags";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";
import { createNotification } from "@/lib/notifications/store";
import { suspendedIn } from "@/lib/auth/suspended-accounts";
import { OPEN_STAGES, QUIET_DAYS } from "@/lib/sales/pipeline";

/** One run's ceiling: the quarter-hour schedule goes on with the rest. */
const MOST = 300;

/**
 * WHO HAS BEEN LEFT ALONE FOR TWO WEEKS (docs/BUILD-SPECS.md 3Δ Πωλήσεις, scenario 3), told once in the bell: one note for a
 * person however many contacts there are, with the names of the first three. Marked before it is told, so that a run that dies
 * half-way leaves one untold rather than told twice; the mark goes when the contact is touched (public.lead_touched).
 *
 * Run by api/cron/lead-reminders, for whoever "sales-board" is open to. Nothing is sent to the contacts.
 */
export async function tellQuiet(admin: ReturnType<typeof createAdminClient>, now: Date, suspended: Parameters<typeof suspendedIn>[0]): Promise<number> {
  const iso = now.toISOString();
  const { data, error } = await admin.from("leads").select("id, user_id, lead_name, remind_at").in("stage", [...OPEN_STAGES]).is("quiet_told_at", null).lt("touched_at", new Date(now.getTime() - QUIET_DAYS * 86_400_000).toISOString()).not("user_id", "in", suspendedIn(suspended)).order("touched_at", { ascending: true }).limit(MOST);
  // Before 20270130000000_lead_board.sql has run there is nothing to look at.
  if (isMissingColumn(error)) return 0;
  if (error) throw error;
  const by = new Map<string, { id: string; name: string }[]>();
  // One with a reminder ahead is in somebody's mind already.
  for (const l of data ?? []) if (!l.remind_at || String(l.remind_at) <= iso) by.set(String(l.user_id), [...(by.get(String(l.user_id)) ?? []), { id: String(l.id), name: String(l.lead_name ?? "").slice(0, 80) }]);
  let told = 0;
  for (const [userId, leads] of by) {
    const { data: account } = await admin.auth.admin.getUserById(userId);
    if (!account?.user || !(await isFeatureOn("sales-board", account.user as User))) continue;
    const { data: claimed, error: claimError } = await admin.from("leads").update({ quiet_told_at: iso }).in("id", leads.map((l) => l.id)).eq("user_id", userId).is("quiet_told_at", null).select("id");
    if (claimError) throw claimError;
    const mine = leads.filter((l) => (claimed ?? []).some((c) => c.id === l.id));
    if (mine.length === 0) continue;
    const t = emailTranslator(await emailLocaleFor(userId)), names = mine.slice(0, 3).map((l) => l.name).join(", ");
    await createNotification({ userId, source: "sales", title: t("salesBoard.note.title", { count: mine.length, days: QUIET_DAYS }), body: mine.length > 3 ? t("salesBoard.note.more", { names, count: mine.length - 3 }) : names, url: "/dashboard/sales" });
    told++;
  }
  return told;
}
