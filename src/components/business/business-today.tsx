"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import type { Week } from "@/lib/business/today";
import type { Category } from "@/lib/finance/month";
import type { Line } from "@/lib/morning/note";

/** «Η ΜΕΡΑ» on top of «Η επιχείρησή μου» (docs/QUEUE.md FS47.5; the switch "business-today"): what today has and what waits, each a press away, and what changed this week. Shown with a day that is empty too, in one line. */
export function BusinessToday() {
  const t = useTranslations("businessToday"), names = useTranslations("financeMonth.names"), locale = useLocale();
  const [day, setDay] = useState<{ date: string; lines: Line[]; week: Week | null } | null>(null), [failed, setFailed] = useState(false);
  const read = useCallback(async () => {
    setFailed(false);
    const d = await fetch(`/api/business/today?locale=${locale}&zone=${encodeURIComponent(resolveBrowserTimeZone())}`).then((r) => r.json()).catch(() => null);
    if (d?.ok) setDay({ date: d.date, lines: d.lines, week: d.week }); else setFailed(true);
  }, [locale]);
  useEffect(() => { void read(); }, [read]);

  if (failed) return <p role="alert" data-testid="business-today-failed" className="mb-6 flex flex-wrap items-center gap-3 text-sm text-body">{t("failed")}<button type="button" onClick={() => void read()} className="btn-quiet">{t("again")}</button></p>;
  if (!day) return null;
  const euro = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(n), date = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day.date}T00:00:00Z`));
  const name: Record<Category, string> = { sales: names("sales"), other_income: names("other_income"), goods: names("goods"), rent: names("rent"), utilities: names("utilities"), staff: names("staff"), taxes: names("taxes"), marketing: names("marketing"), travel: names("travel"), equipment: names("equipment"), services: names("services"), other: names("other") };
  const beside = (now: number, was: number | undefined) => (was === undefined ? null : now === was ? t("same") : t(now > was ? "up" : "down", { amount: euro(Math.abs(now - was)) }));
  const w = day.week;
  return (
    <section aria-labelledby="business-today" data-testid="business-today" className="surface mb-6">
      <h2 id="business-today" className="text-base font-semibold text-foreground">{t("title")}</h2>
      <p className="mt-0.5 text-[13px] text-muted">{date}</p>
      {day.lines.length === 0 ? <p data-testid="business-today-quiet" className="mt-3 text-sm text-body">{t("quiet")}</p> : (
        <ul data-testid="business-today-lines" className="mt-2 flex flex-col">
          {day.lines.map((l, i) => <li key={i} className="text-sm text-foreground">{l.href ? <Link href={l.href} dir="auto" className="flex min-h-[44px] items-center hover:underline">{l.text}</Link> : <span dir="auto" className="flex min-h-[44px] items-center">{l.text}</span>}</li>)}
        </ul>
      )}
      {w && (
        <div data-testid="business-today-week" className="mt-4">
          <h3 className="text-[13px] font-medium text-muted">{t("week")}</h3>
          <dl className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {([["income", t("income"), w.income, w.before?.income], ["expense", t("expense"), w.expense, w.before?.expense]] as const).map(([k, label, now, was]) => (
              <div key={k}>
                <dt className="text-[13px] text-muted">{label}</dt>
                <dd data-testid={`business-week-${k}`} className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">{euro(now)}</dd>
                {beside(now, was) && <dd className="text-[13px] text-muted">{beside(now, was)}</dd>}
              </div>
            ))}
          </dl>
          {w.changes.length > 0 && (
            <>
              <h3 className="mt-4 text-[13px] font-medium text-muted">{t("changed")}</h3>
              <ul data-testid="business-week-changes" className="mt-1.5 flex flex-col gap-1 text-sm text-body">{w.changes.map((c) => <li key={`${c.type}:${c.category}`}>{t(c.by > 0 ? "more" : "less", { name: name[c.category], amount: euro(Math.abs(c.by)) })}</li>)}</ul>
            </>
          )}
          <p className="mt-3 text-[13px] text-muted">{w.before ? t("sameDays") : t("noBefore")}</p>
          <Link href="/dashboard/finance" className="inline-flex min-h-[44px] items-center text-sm text-foreground underline underline-offset-4">{t("open")}</Link>
        </div>
      )}
    </section>
  );
}
