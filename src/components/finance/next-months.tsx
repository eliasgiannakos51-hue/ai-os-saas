"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import { MOST_EXTRA, MOST_PERCENT, WAYS, readOwn, wayOf, type Ahead, type Way } from "@/lib/finance/next-months";

/**
 * THE NEXT THREE MONTHS (lib/finance/next-months.ts), on Finances and on Predictions, behind "next-months": four ways it may
 * go, each saying what it takes for granted, beside the months there were. `stamp` changes when the entries do.
 */
export function NextMonths({ currency, stamp = "" }: { currency: string; stamp?: string }) {
  const t = useTranslations("nextMonths"), locale = useLocale();
  const [data, setData] = useState<Ahead | null>(null), [failed, setFailed] = useState(false), [way, setWay] = useState<Way>("usual"), [income, setIncome] = useState(""), [expense, setExpense] = useState("");
  useEffect(() => {
    let live = true;
    setFailed(false);
    void fetch(`/api/finance/ahead?zone=${encodeURIComponent(resolveBrowserTimeZone())}`).then((r) => r.json()).then((d) => { if (live) { if (d?.ok) setData(d.ahead as Ahead); else setFailed(true); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [stamp]);
  const money = useMemo(() => { const f = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }); return (n: number) => f.format(n); }, [locale, currency]);
  const month = useMemo(() => { const f = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }); return (m: string) => f.format(new Date(`${m}-15T00:00:00Z`)); }, [locale]);
  if (failed) return <section className="surface mb-6"><p role="alert" data-testid="ahead-failed" className="text-sm text-body">{t("failed")}</p></section>;
  if (!data) return null;
  if (!data.ok) return <section className="surface mb-6" data-testid="ahead-few"><h2 className="text-sm font-semibold text-foreground">{t("title")}</h2><p className="mt-2 text-sm text-muted">{t("few", { months: data.months, need: data.need })}</p></section>;

  const names: Record<Way, string> = { usual: t("ways.usual"), good: t("ways.good"), hard: t("ways.hard"), own: t("ways.own") }, why: Record<Way, string> = { usual: t("why.usual"), good: t("why.good"), hard: t("why.hard"), own: t("why.own") };
  const more = readOwn(income, MOST_PERCENT), extra = readOwn(expense, MOST_EXTRA), rows = wayOf(data.months, way, { income: more ?? 0, expense: extra ?? 0 }), sum = rows.reduce((n, r) => n + r.left, 0);
  const bars = [...data.past.map((p) => ({ ...p, ahead: false })), ...rows.map((r) => ({ month: r.month, left: r.left, ahead: true }))], top = Math.max(1, ...bars.map((b) => Math.abs(b.left)));
  return (
    <section aria-labelledby="next-months" data-testid="next-months" className="surface mb-6">
      <h2 id="next-months" className="text-sm font-semibold text-foreground">{t("title")}</h2>
      <div role="radiogroup" aria-label={t("how")} className="mt-3 flex flex-wrap gap-1.5">
        {WAYS.map((w) => <button key={w} type="button" role="radio" aria-checked={way === w} data-testid="ahead-way" data-way={w} onClick={() => setWay(w)} className="min-h-[44px] rounded-item px-3 text-sm text-muted hover:text-foreground aria-checked:bg-panel-hover aria-checked:text-foreground lg:min-h-9">{names[w]}</button>)}
      </div>
      <p data-testid="ahead-why" className="mt-2 text-[13px] text-muted">{why[way]}</p>
      {way === "own" && (
        <div className="mt-2 flex flex-wrap gap-3">
          <label className="text-[13px] text-muted">{t("moreIncome")}<input inputMode="text" value={income} placeholder="0" aria-invalid={more === null} data-testid="ahead-income" onChange={(e) => setIncome(e.target.value.slice(0, 8))} className="input mt-1 w-32" /></label>
          <label className="text-[13px] text-muted">{t("moreExpense")}<input inputMode="text" value={expense} placeholder="0" aria-invalid={extra === null} data-testid="ahead-expense" onChange={(e) => setExpense(e.target.value.slice(0, 10))} className="input mt-1 w-32" /></label>
          {(more === null || extra === null) && <p role="alert" className="w-full text-[13px] text-warning">{t("noNumber")}</p>}
        </div>
      )}
      <p className="mt-4 text-[13px] text-muted">{t("inAll")}</p>
      <p data-testid="ahead-sum" className={`text-2xl font-semibold tabular-nums ${sum < 0 ? "text-danger" : "text-foreground"}`}>{money(sum)}</p>
      <div aria-hidden="true" data-testid="ahead-bars" className="mt-4 flex h-28 items-stretch gap-1">
        {bars.map((b) => (
          <div key={b.month} className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-1 items-end">{b.left > 0 && <div style={{ height: `${(b.left / top) * 100}%` }} className={`w-full ${b.ahead ? "bg-foreground" : "bg-muted/50"}`} />}</div>
            <div className="h-px bg-muted/50" />
            <div className="flex flex-1 items-start">{b.left < 0 && <div style={{ height: `${(-b.left / top) * 100}%` }} className={`w-full ${b.ahead ? "bg-danger" : "bg-danger/50"}`} />}</div>
          </div>
        ))}
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead><tr className="text-[13px] text-muted"><th scope="col" className="py-1 text-start font-normal">{t("month")}</th><th scope="col" className="py-1 text-end font-normal">{t("income")}</th><th scope="col" className="py-1 text-end font-normal">{t("expense")}</th><th scope="col" className="py-1 text-end font-normal">{t("left")}</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.month} data-testid="ahead-row" className="align-top">
                <th scope="row" className="py-2 text-start font-normal text-foreground">{month(r.month)}</th>
                {([["income", r.income], ["expense", r.expense]] as const).map(([k, n]) => <td key={k} className="py-2 text-end text-foreground">{money(n)}{way === "usual" && <span className="block text-[12px] text-muted">{money(data.months[i]![k].low)} – {money(data.months[i]![k].high)}</span>}</td>)}
                <td className={`py-2 text-end ${r.left < 0 ? "text-danger" : "text-foreground"}`}>{money(r.left)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[13px] text-muted">{data.seasonal ? t("fromSeason", { months: data.from }) : t("from", { months: data.from })}</p>
    </section>
  );
}
