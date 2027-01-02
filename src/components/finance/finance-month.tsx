"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useToast } from "@/components/toast/toast-context";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import { kindsOf, monthBy, vatOf, type Category, type Entry, type Month } from "@/lib/finance/month";

type Loaded = Month & { month: string; ready: boolean; entries: Entry[]; before: { income: number; expense: number } | null; changes: { category: Category; type: "income" | "expense"; by: number }[]; cut: boolean };
/** This month where the person is, as «2027-01». */
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const SHOWN = 40;

/**
 * THE MONTH on Finances (lib/finance/month.ts; the switch "finance-month"): what came in, what went out and for
 * what, what changed, and the same as an Excel file for the accountant. `stamp` changes when the
 * list under it does, and the month is read again.
 */
export function FinanceMonth({ stamp }: { stamp: string }) {
  const t = useTranslations("financeMonth"), locale = useLocale(), { addToast } = useToast();
  const [month, setMonth] = useState<string | null>(null), [data, setData] = useState<Loaded | null>(null), [failed, setFailed] = useState(false), [busy, setBusy] = useState<string | null>(null), [all, setAll] = useState(false);
  useEffect(() => { setMonth(thisMonth()); }, []);
  const read = useCallback(async (which: string) => {
    setFailed(false);
    const d = await fetch(`/api/finance/month?month=${which}&zone=${encodeURIComponent(resolveBrowserTimeZone())}`).then((r) => r.json()).catch(() => null);
    if (d?.ok) setData(d as Loaded); else setFailed(true);
  }, []);
  useEffect(() => { if (month) void read(month); }, [month, stamp, read]);

  const euro = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(n);
  const name: Record<Category, string> = { sales: t("names.sales"), other_income: t("names.other_income"), goods: t("names.goods"), rent: t("names.rent"), utilities: t("names.utilities"), staff: t("names.staff"), taxes: t("names.taxes"), marketing: t("names.marketing"), travel: t("names.travel"), equipment: t("names.equipment"), services: t("names.services"), other: t("names.other") };
  async function put(e: Entry, category: string) {
    if (!data || busy) return;
    setBusy(e.id);
    const d = await fetch("/api/finance/month", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: e.id, category }) }).then((r) => r.json()).catch(() => null);
    if (d?.ok) await read(data.month); else addToast(t("notSaved"), "error");
    setBusy(null);
  }

  if (!month) return null;
  const [y, m] = month.split("-").map(Number), said = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  const shown = data?.month === month ? data : null, day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const arrow = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-foreground hover:bg-panel-hover disabled:opacity-40";
  return (
    <section aria-labelledby="finance-month" data-testid="finance-month" data-month={month} className="surface mb-6">
      <div className="flex items-center justify-between gap-2">
        <h2 id="finance-month" className="min-w-0 text-sm font-semibold text-foreground">{t("title")}: <span className="font-normal" data-testid="month-name">{said}</span></h2>
        <div className="-me-2 flex shrink-0">
          <button type="button" onClick={() => setMonth(monthBy(month, -1))} aria-label={t("previous")} data-testid="month-previous" className={arrow}><ChevronLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" /></button>
          <button type="button" onClick={() => setMonth(monthBy(month, 1))} disabled={month >= thisMonth()} aria-label={t("next")} data-testid="month-next" className={arrow}><ChevronRight className="h-5 w-5 rtl:rotate-180" aria-hidden="true" /></button>
        </div>
      </div>
      {failed && <p role="alert" data-testid="month-failed" className="mt-2 flex flex-wrap items-center gap-3 text-sm text-body">{t("failed")}<button type="button" onClick={() => void read(month)} className="btn-quiet">{t("tryAgain")}</button></p>}
      {shown && shown.entries.length === 0 && !failed && <p data-testid="month-empty" className="mt-2 text-sm text-muted">{t("empty")}</p>}
      {shown && shown.entries.length > 0 && (
        <>
          <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {([["income", shown.income], ["expense", shown.expense], ["left", shown.left]] as const).map(([k, n]) => (
              <div key={k} className="flex items-baseline justify-between gap-3 sm:block">
                <dt className="text-[13px] text-muted">{k === "income" ? t("income") : k === "expense" ? t("expense") : t("left")}</dt>
                <dd data-testid={`month-${k}`} className="text-lg font-semibold tabular-nums text-foreground sm:mt-0.5">{euro(n)}</dd>
              </div>
            ))}
          </dl>
          {shown.cut && <p role="status" className="mt-3 text-sm text-body">{t("cut")}</p>}
          {(["income", "expense"] as const).map((type) => {
            const own = shown.shares.filter((s) => s.type === type), most = own[0]?.total ?? 0;
            return own.length > 0 && (
              <div key={type} className="mt-5">
                <h3 className="text-[13px] font-medium text-muted">{type === "income" ? t("income") : t("expense")}</h3>
                <ul className="mt-2 flex flex-col gap-2.5">
                  {own.map((s) => (
                    <li key={s.category} data-testid="month-share" data-category={s.category} className="text-sm">
                      <span className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words text-foreground">{name[s.category]}</span><span className="shrink-0 tabular-nums text-foreground">{euro(s.total)}</span></span>
                      <span aria-hidden="true" className="mt-1 block h-1.5 rounded-item bg-panel-hover"><span className="block h-full min-w-[2px] rounded-item bg-foreground/60" style={{ width: `${most > 0 ? Math.max(1, (s.total / most) * 100) : 0}%` }} /></span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {(["expense", "income"] as const).map((type) => {
            const vat = vatOf(shown.entries.filter((e) => e.type === type));
            return vat > 0 && <p key={type} data-testid={`month-vat-${type}`} className="mt-4 flex items-baseline justify-between gap-3 text-sm text-body"><span className="min-w-0">{type === "income" ? t("vatIncome") : t("vatExpense")}</span><span className="shrink-0 tabular-nums text-foreground">{euro(vat)}</span></p>;
          })}
          {shown.changes.length > 0 && (
            <div className="mt-5">
              <h3 className="text-[13px] font-medium text-muted">{t("changed")}</h3>
              <ul data-testid="month-changes" className="mt-1.5 flex flex-col gap-1 text-sm text-body">
                {shown.changes.map((c) => <li key={`${c.type}:${c.category}`}>{t(c.by > 0 ? "more" : "less", { name: name[c.category], amount: euro(Math.abs(c.by)) })}</li>)}
              </ul>
            </div>
          )}
          <details data-testid="month-entries" className="mt-4">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-medium text-foreground underline underline-offset-4">{t("entries", { count: shown.entries.length })}</summary>
            {shown.ready && <p className="mt-1 text-[13px] text-muted">{t("why")}</p>}
            <ul className="mt-2 flex flex-col">
              {(all ? shown.entries : shown.entries.slice(0, SHOWN)).map((e) => {
                const what = e.description || t("unnamed");
                return (
                  <li key={e.id} data-testid="month-entry" data-category={e.category} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 basis-40"><span dir="auto" className="block break-words text-foreground">{what}</span><span className="text-xs text-muted">{[day.format(new Date(`${e.day}T00:00:00Z`)), e.vat !== null && t("entryVat", { amount: euro(e.vat) }), e.taxNumber && t("entryTaxNumber", { number: e.taxNumber })].filter(Boolean).join(" · ")}</span></span>
                    <span className="shrink-0 tabular-nums text-foreground">{e.type === "income" ? "+" : "−"}{euro(e.amount)}</span>
                    {shown.ready ? (
                      <select value={e.category} disabled={busy !== null} onChange={(x) => void put(e, x.target.value)} aria-label={t("categoryOf", { what })} data-testid="month-category" className="input disabled:opacity-60 sm:w-56">
                        {kindsOf(e.type).map((k) => <option key={k} value={k}>{name[k]}</option>)}
                      </select>
                    ) : <span className="w-full text-[13px] text-muted sm:w-56">{name[e.category]}</span>}
                  </li>
                );
              })}
            </ul>
            {!all && shown.entries.length > SHOWN && <button type="button" onClick={() => setAll(true)} className="btn-quiet mt-2">{t("entries", { count: shown.entries.length })}</button>}
          </details>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href={`/api/finance/month/export?month=${month}&zone=${encodeURIComponent(resolveBrowserTimeZone())}`} download data-testid="month-excel" className="btn-outline">{t("forAccountant")}</a>
            <p className="min-w-0 flex-1 basis-52 text-[13px] text-muted">{t("tax")}</p>
          </div>
        </>
      )}
    </section>
  );
}
