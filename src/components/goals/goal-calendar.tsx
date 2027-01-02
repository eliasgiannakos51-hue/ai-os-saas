"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import { monthDays, otherMonth } from "@/lib/goals/dates";
import { OPEN_GOAL } from "@/lib/goals/today";
import type { OfDay } from "@/lib/goals/load-month";

/** THE CALENDAR ON GOALS (docs/QUEUE.md GO45.1; lib/goals/load-month.ts): a month of what Ionexa already knows of, and one day at a time under it. */
export function GoalCalendar() {
  const t = useTranslations("goalDates"), locale = useLocale(), [data, setData] = useState<{ month: string; today: string; items: OfDay[] } | null>(null), [chosen, setChosen] = useState<string | null>(null), [failed, setFailed] = useState(false);
  const read = useCallback(async (month: string) => {
    const d = await fetch(`/api/goals/month?month=${month}&zone=${encodeURIComponent(resolveBrowserTimeZone())}`).then((r) => r.json()).catch(() => null);
    setFailed(!d?.ok);
    if (d?.ok) { setData(d); setChosen((c) => (c && String(c).slice(0, 7) === d.month ? c : d.today.slice(0, 7) === d.month ? d.today : null)); }
  }, []);
  useEffect(() => { void read(""); }, [read]);
  if (!data) return failed ? <p className="mb-8 text-sm text-body">{t("calendar.failed")}</p> : null;
  const days = monthDays(data.month), of = (day: string) => data.items.filter((x) => x.day === day), utc = (day: string) => new Date(`${day}T00:00:00Z`);
  const title = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }), week = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }), whole = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }), digit = new Intl.NumberFormat(locale);
  const list = chosen ? of(chosen) : [], note = (x: OfDay) => [x.time, x.kind === "step" ? t("calendar.step", { goal: x.about }) : x.kind === "meeting" ? t("calendar.meeting") : x.kind === "contact" ? t("calendar.contact") : t("calendar.task")].filter(Boolean).join(" · ");
  return (
    <section data-testid="goal-calendar" aria-labelledby="goal-calendar" className="mb-8 rounded-card bg-panel p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="goal-calendar" className="text-base font-semibold text-foreground first-letter:uppercase">{title.format(utc(`${data.month}-01`))}</h2>
        <div className="flex">
          <button type="button" aria-label={t("calendar.before")} data-testid="month-before" onClick={() => void read(otherMonth(data.month, -1))} className="flex h-11 w-11 items-center justify-center rounded-item text-foreground hover:bg-panel-hover rtl:-scale-x-100">‹</button>
          <button type="button" aria-label={t("calendar.after")} data-testid="month-after" onClick={() => void read(otherMonth(data.month, 1))} className="flex h-11 w-11 items-center justify-center rounded-item text-foreground hover:bg-panel-hover rtl:-scale-x-100">›</button>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-7 text-center text-[11px] text-muted" aria-hidden="true">{days.slice(0, 7).map((d) => <span key={d} className="py-1">{week.format(utc(d))}</span>)}</div>
      <div className="grid grid-cols-7 gap-0.5">
        {days.map((d) => {
          const has = of(d), open = has.filter((x) => !x.done).length, out = d.slice(0, 7) !== data.month;
          return (
            <button key={d} type="button" data-testid="calendar-day" data-day={d} data-count={has.length} aria-pressed={d === chosen} aria-label={`${whole.format(utc(d))}${has.length ? `, ${t("calendar.things", { count: has.length })}` : ""}`} onClick={() => setChosen(d)}
              className={`flex min-h-[46px] flex-col items-center justify-center rounded-item text-sm tabular-nums hover:bg-panel-hover ${d === chosen ? "bg-foreground text-background hover:bg-foreground" : out ? "text-muted" : "text-foreground"} ${d === data.today ? "font-semibold underline underline-offset-4" : ""}`}>
              {digit.format(Number(d.slice(8)))}
              <span aria-hidden="true" className={`mt-0.5 h-1.5 w-1.5 rounded-full ${has.length === 0 ? "invisible" : d === chosen ? "bg-background" : open ? "bg-foreground" : "bg-muted"}`} />
            </button>
          );
        })}
      </div>
      {chosen && (
        <div data-testid="calendar-list" className="mt-3">
          <h3 className="text-sm font-semibold text-foreground first-letter:uppercase">{whole.format(utc(chosen))}</h3>
          {list.length === 0 ? <p className="mt-1 text-sm text-muted">{t("calendar.nothing")}</p> : (
            <ul className="mt-1 flex flex-col">
              {list.map((x) => (
                <li key={`${x.kind}:${x.id}:${x.part ?? ""}`}>
                  <Link href={x.href} data-testid="calendar-item" onClick={() => { if (x.kind === "step") window.dispatchEvent(new CustomEvent(OPEN_GOAL, { detail: x.id })); }} className="flex min-h-[44px] flex-col justify-center rounded-item px-1 py-1.5 hover:bg-panel-hover">
                    <span dir="auto" className={`break-words text-sm ${x.done ? "text-muted line-through" : "text-foreground"}`}>{x.what}</span>
                    <span dir="auto" className="text-[13px] text-muted">{note(x)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
