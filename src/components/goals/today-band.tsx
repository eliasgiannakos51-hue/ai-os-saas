"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useToast } from "@/components/toast/toast-context";
import { OPEN_GOAL, isLate, type TodayItem } from "@/lib/goals/today";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";

type Day = { items: TodayItem[]; left: number; from: string };
const keyOf = (x: TodayItem) => `${x.kind}:${x.id}:${x.part ?? ""}`;

/** «ΣΗΜΕΡΑ» on top of Goals (lib/goals/today.ts): two to four things, each done with one press and undone with the next. With nothing for today it is not there. */
export function TodayBand() {
  const t = useTranslations("goalsToday"), locale = useLocale(), { addToast } = useToast();
  const [day, setDay] = useState<Day | null>(null), [done, setDone] = useState<readonly string[]>([]), [busy, setBusy] = useState<string | null>(null);
  const read = useCallback(async () => {
    const d = await fetch(`/api/goals/today?zone=${encodeURIComponent(resolveBrowserTimeZone())}`).then((r) => r.json()).catch(() => null);
    if (d?.ok) setDay({ items: d.items, left: d.left, from: d.from });
  }, []);
  useEffect(() => { void read(); }, [read]);

  async function tick(x: TodayItem) {
    const key = keyOf(x), now = !done.includes(key);
    // What was said about a contact's reminder cannot be unsaid here: it is set again in Sales.
    if (busy || (!now && x.kind === "contact")) return;
    setBusy(key);
    const d = await fetch("/api/goals/today", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: x.kind, id: x.id, part: x.part, what: x.what, done: now }) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (d?.ok) return setDone((all) => (now ? [...all, key] : all.filter((k) => k !== key)));
    addToast(d?.code === "changed" || d?.code === "not_found" ? t("changed") : t("failed"), "error");
    await read();
  }

  if (!day || day.items.length === 0) return null;
  const hour = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }), date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const dayOf = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const note = (x: TodayItem) => (x.kind === "step" ? (x.due ? `${t("ofGoal", { goal: x.about })} · ${dayOf.format(new Date(`${x.due}T00:00:00Z`))}` : t("ofGoal", { goal: x.about })) : isLate(x, day.from) ? t("late", { day: date.format(new Date(x.at!)) }) : x.timed ? hour.format(new Date(x.at!)) : x.kind === "meeting" ? t("fromMeeting") : x.kind === "contact" ? t("inSales") : "");
  return (
    <section aria-labelledby="goals-today" data-testid="goals-today" className="mb-8">
      <h2 id="goals-today" className="text-lg font-semibold text-foreground">{t("title")}</h2>
      <ul className="mt-2 flex flex-col gap-1">
        {day.items.map((x) => {
          const key = keyOf(x), on = done.includes(key), what = x.kind === "contact" ? t("talkTo", { name: x.what }) : x.what;
          return (
            <li key={key} data-testid="today-item" data-kind={x.kind} data-late={isLate(x, day.from)} data-done={on} className="flex min-h-[52px] items-center gap-2 rounded-item bg-panel px-2">
              <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                <input type="checkbox" data-testid="today-tick" checked={on} disabled={busy !== null || (on && x.kind === "contact")} onChange={() => void tick(x)} aria-label={what} className="h-5 w-5 accent-current" />
              </label>
              <Link href={x.href} onClick={() => { if (x.kind === "step") window.dispatchEvent(new CustomEvent(OPEN_GOAL, { detail: x.id })); }} className="min-w-0 flex-1 py-2">
                <span dir="auto" className={`block break-words text-sm ${on ? "text-muted line-through" : "text-foreground"}`}>{what}</span>
                {note(x) && <span dir="auto" className="mt-0.5 line-clamp-1 block text-xs text-muted">{note(x)}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
      {day.left > 0 && <p data-testid="today-left" className="mt-2 text-xs text-muted">{t("left", { count: day.left })}</p>}
    </section>
  );
}
