"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AlarmClock, Trash2 } from "lucide-react";

/**
 * IOWORK WORK ON A SCHEDULE, ON THE SCREEN (2026-12-18, «προγραμματισμένες
 * εργασίες», «καθημερινές αναφορές»). Two parts, both in the IOWork page:
 *
 * - `RepeatThis`, under a list that has run: «Κάν' το αυτόματα» → the days
 *   and a time → api/iowork/schedules makes a schedule FROM THAT COMMAND,
 *   so only steps the person confirmed are ever repeated.
 * - `ScheduleList`, above the conversation when there are any: each
 *   schedule's steps, days, time and next run, and a way to remove it.
 *
 * The colours are pilot-shell.tsx's own, passed in.
 */

type Colours = { onBlue: string; node: string; border: string; text: string; textSub: string; blue: string; green: string; orange: string };
type Schedule = { id: string; summary: string; days: number[]; at_minute: number; time_zone: string; next_run_at: string };

/** Monday first, as people write a week here; the numbers are getDay()'s. */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
/** A day's short name, through literal keys so the message slicer can bound them (lib/i18n/message-slices.ts). */
function dayNames(t: (key: "days.sun" | "days.mon" | "days.tue" | "days.wed" | "days.thu" | "days.fri" | "days.sat") => string): string[] {
  return [t("days.sun"), t("days.mon"), t("days.tue"), t("days.wed"), t("days.thu"), t("days.fri"), t("days.sat")];
}
const SCHEDULES_CHANGED = "iowork-schedules-changed";

function timeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Athens";
  } catch {
    return "Europe/Athens";
  }
}

export function RepeatThis({ commandId, colours: C }: { commandId: string; colours: Colours }) {
  const t = useTranslations("dashboard.pilot.schedule");
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<number[]>([1]);
  const [time, setTime] = useState("09:00");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [next, setNext] = useState<string | null>(null);
  const [failure, setFailure] = useState<string>("");

  const save = async () => {
    if (days.length === 0) return;
    setState("saving");
    const res = await fetch("/api/iowork/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commandId, days, time, timeZone: timeZone() }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { ok?: boolean; nextRunAt?: string; code?: string } | null;
    if (res?.ok && data?.ok && data.nextRunAt) {
      setNext(data.nextRunAt);
      setState("saved");
      window.dispatchEvent(new Event(SCHEDULES_CHANGED));
    } else {
      setFailure(data?.code === "too_many" ? t("tooMany") : data?.code === "migration_missing" ? t("migrationMissing") : t("failed"));
      setState("failed");
    }
  };

  if (state === "saved" && next) {
    return (
      <p className="flex items-center gap-1.5 text-[12px]" style={{ color: C.green }} data-testid="iowork-schedule-saved">
        <AlarmClock className="h-3.5 w-3.5" /> {t("saved", { when: new Date(next).toLocaleString(undefined, { weekday: "long", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }) })}
      </p>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-[44px] items-center gap-2 rounded-item px-3 text-[12px] hover:opacity-80"
        style={{ background: C.node, color: C.text, border: `1px solid ${C.border}` }}>
        <AlarmClock className="h-3.5 w-3.5" style={{ color: C.blue }} /> {t("repeat")}
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-item p-3" style={{ background: C.node, border: `1px solid ${C.border}` }}>
      <p className="text-[12px]" style={{ color: C.textSub }}>{t("which")}</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("which")}>
        {WEEK.map((d) => {
          const on = days.includes(d);
          return (
            <button key={d} type="button" aria-pressed={on} onClick={() => setDays((all) => (on ? all.filter((x) => x !== d) : [...all, d]))}
              className="min-h-[44px] min-w-[44px] rounded-item px-2 text-[12px]"
              style={{ background: on ? C.blue : "transparent", color: on ? C.onBlue : C.text, border: `1px solid ${on ? C.blue : C.border}` }}>
              {dayNames(t)[d]}
            </button>
          );
        })}
        <button type="button" onClick={() => setDays([1, 2, 3, 4, 5, 6, 0])} className="min-h-[44px] rounded-item px-2 text-[12px] underline" style={{ color: C.textSub }}>{t("everyDay")}</button>
      </div>
      <label className="flex items-center gap-2 text-[12px]" style={{ color: C.textSub }}>
        {t("at")}
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="min-h-[44px] rounded-item px-2 text-[13px]"
          style={{ background: "transparent", color: C.text, border: `1px solid ${C.border}` }} />
      </label>
      <p className="text-[11px]" style={{ color: C.textSub }}>{t("how")}</p>
      <div className="flex items-center gap-2">
        <button type="button" disabled={days.length === 0 || state === "saving"} onClick={() => void save()}
          className="min-h-[44px] rounded-item px-3 text-[12px] font-medium disabled:opacity-50" style={{ background: C.blue, color: C.onBlue }}>
          {state === "saving" ? t("saving") : t("save")}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-[44px] px-2 text-[12px]" style={{ color: C.textSub }}>{t("cancel")}</button>
        {state === "failed" && <span className="text-[12px]" style={{ color: C.orange }}>{failure}</span>}
      </div>
    </div>
  );
}

export function ScheduleList({ colours: C }: { colours: Colours }) {
  const t = useTranslations("dashboard.pilot.schedule");
  const [list, setList] = useState<Schedule[]>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/iowork/schedules").catch(() => null);
    const data = (await res?.json().catch(() => null)) as { ok?: boolean; schedules?: Schedule[] } | null;
    if (data?.ok && Array.isArray(data.schedules)) setList(data.schedules);
  }, []);

  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener(SCHEDULES_CHANGED, again);
    return () => window.removeEventListener(SCHEDULES_CHANGED, again);
  }, [load]);

  const remove = async (id: string) => {
    setList((all) => all.filter((s) => s.id !== id));
    await fetch(`/api/iowork/schedules?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
  };

  if (list.length === 0) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <details className="rounded-item px-3 py-2" style={{ background: C.node, border: `1px solid ${C.border}` }} data-testid="iowork-schedules">
      <summary className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[12px]" style={{ color: C.text }}>
        <AlarmClock className="h-3.5 w-3.5" style={{ color: C.blue }} /> {t("listTitle", { count: list.length })}
      </summary>
      <ul className="mt-2 space-y-2">
        {list.map((s) => (
          <li key={s.id} className="flex items-start justify-between gap-3 text-[12px]">
            <div className="min-w-0">
              <p className="break-words" style={{ color: C.text }}>{s.summary.replace(/^⏰\s*/, "")}</p>
              <p style={{ color: C.textSub }}>
                {WEEK.filter((d) => s.days.includes(d)).map((d) => dayNames(t)[d]).join(", ")} · {pad(Math.floor(s.at_minute / 60))}:{pad(s.at_minute % 60)} · {t("next", { when: new Date(s.next_run_at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })}
              </p>
            </div>
            <button type="button" onClick={() => void remove(s.id)} aria-label={t("remove")} className="inline-flex min-h-[44px] min-w-[40px] items-center justify-center rounded-item hover:opacity-80" style={{ color: C.textSub }}>
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
