import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { MONTH, monthSheets, type Category } from "@/lib/finance/month";
import { loadMonth } from "@/lib/finance/load-month";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { buildXlsx } from "@/lib/sheets/xlsx";

export const dynamic = "force-dynamic";

/** The same month as an Excel file, for the accountant (lib/finance/month.ts monthSheets), behind "finance-month". */
export async function GET(request: Request) {
  const supabase = await createClient(), q = new URL(request.url).searchParams, month = q.get("month") ?? "", zone = q.get("zone") ?? "";
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("finance-month", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  if (!MONTH.test(month)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const { allowed } = await checkRateLimit({ scope: "finance_export", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const t = await getTranslations("financeMonth"), made = await loadMonth(supabase, user.id, month, isValidTimeZone(zone) ? zone : "Europe/Athens");
    const names: Record<Category, string> = { sales: t("names.sales"), other_income: t("names.other_income"), goods: t("names.goods"), rent: t("names.rent"), utilities: t("names.utilities"), staff: t("names.staff"), taxes: t("names.taxes"), marketing: t("names.marketing"), travel: t("names.travel"), equipment: t("names.equipment"), services: t("names.services"), other: t("names.other") };
    const bytes = buildXlsx(monthSheets(made.entries, made, { vat: t("file.vat"), taxNumber: t("file.taxNumber"), vatIncome: t("vatIncome"), vatExpense: t("vatExpense"), summary: t("file.summary"), entries: t("file.entries"), income: t("income"), expense: t("expense"), left: t("left"), day: t("file.day"), kind: t("file.kind"), what: t("file.what"), category: t("file.category"), amount: t("file.amount"), note: t("file.note"), names }));
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="ionexa-${month}.xlsx"`, "Cache-Control": "no-store" } });
  } catch (err) {
    logApiError("/api/finance/month/export", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
