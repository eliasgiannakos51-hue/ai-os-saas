"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import type { Said } from "@/lib/week/note";

/** Monday first; 3 January 2027 is a Sunday. */
const DAYS = [1, 2, 3, 4, 5, 6, 0], HOURS = Array.from({ length: 18 }, (_, i) => i + 5);
type Shown = { had: Said[]; goals: Said[]; next: Said[] };
type Wish = { weekly: boolean; day: number; hour: number; telegram: boolean };

/** «Η ΕΒΔΟΜΑΔΑ ΣΟΥ» in Settings (docs/BUILD-SPECS.md 3Γ Εβδομάδα; the switch "week-note"), under the evening's: on or off, on which day, at what hour; and what it would say now. */
export function WeekSettings() {
  const t = useTranslations("week.settings"), locale = useLocale(), { addToast } = useToast();
  const [wish, setWish] = useState<Wish | null>(null), [ready, setReady] = useState(true), [hasTelegram, setHasTelegram] = useState(false), [shown, setShown] = useState<Shown | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { void fetch("/api/week").then((r) => r.json()).then((d) => { if (d?.ok) { setWish(d.wish); setReady(d.ready); setHasTelegram(d.hasTelegram); } }).catch(() => undefined); }, []);
  async function put(next: Wish) {
    const before = wish;
    setWish(next);
    const d = await fetch("/api/week", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...next, timezone: resolveBrowserTimeZone() }) }).then((r) => r.json()).catch(() => null);
    if (d?.ok) return;
    setWish(before);
    addToast(d?.code === "not_ready" ? t("notReady") : t("failed"), "error");
  }
  async function show() {
    setBusy(true);
    const d = await fetch(`/api/week?show=1&locale=${locale}&timezone=${encodeURIComponent(resolveBrowserTimeZone())}`).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok) setShown({ had: d.had, goals: d.goals, next: d.next }); else addToast(t("failed"), "error");
  }
  if (!wish) return null;
  const row = "flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-foreground", box = "h-5 w-5 shrink-0 accent-foreground";
  return (
    <section id="week" aria-labelledby="week-title" data-testid="week" className="mb-6 surface">
      <h2 id="week-title" className="text-base font-semibold text-foreground">{t("title")}</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted">{t("why")}</p>
      {!ready && <p className="mt-3 text-sm text-muted">{t("notReady")}</p>}
      <div className="mt-3 flex flex-col">
        <label className={row}><input type="checkbox" checked={wish.weekly} disabled={!ready} data-testid="week-wanted" onChange={(e) => void put({ ...wish, weekly: e.target.checked })} className={box} />{t("wanted")}</label>
        {wish.weekly && (
          <>
            <label className={row}>{t("day")}
              <select value={wish.day} data-testid="week-day" onChange={(e) => void put({ ...wish, day: Number(e.target.value) })} className="min-h-[44px] rounded-item bg-panel px-3 text-sm text-foreground">
                {DAYS.map((d) => <option key={d} value={d}>{new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2027, 0, 3 + d)))}</option>)}
              </select>
            </label>
            <label className={row}>{t("hour")}
              <select value={wish.hour} data-testid="week-hour" onChange={(e) => void put({ ...wish, hour: Number(e.target.value) })} className="min-h-[44px] rounded-item bg-panel px-3 text-sm text-foreground">
                {HOURS.map((h) => <option key={h} value={h}>{new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(2027, 0, 1, h)))}</option>)}
              </select>
            </label>
            {hasTelegram && <label className={row}><input type="checkbox" checked={wish.telegram} data-testid="week-telegram" onChange={(e) => void put({ ...wish, telegram: e.target.checked })} className={box} />{t("telegram")}</label>}
          </>
        )}
      </div>
      <button type="button" data-testid="week-show" disabled={busy} onClick={() => void show()} className="btn-quiet mt-2 disabled:opacity-40">{busy && <ThinkingIndicator size="sm" />}{t("show")}</button>
      {shown && (
        <div data-testid="week-shown" className="mt-3 flex flex-col gap-3">
          {(["had", "goals", "next"] as const).filter((k) => shown[k].length > 0).map((k) => (
            <div key={k}>
              {k !== "had" && <h3 className="text-sm font-semibold text-foreground">{t(k)}</h3>}
              <ul data-testid={`week-${k}`} className="flex flex-col">
                {shown[k].map((l, i) => <li key={i} dir="auto" className="text-sm text-body">{l.href ? <Link href={l.href} className="inline-flex min-h-[44px] items-center text-foreground hover:underline">{l.text}</Link> : <span className="inline-flex min-h-[44px] items-center">{l.text}</span>}</li>)}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
