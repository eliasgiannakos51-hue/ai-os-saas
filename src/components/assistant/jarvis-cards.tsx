"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Activity, Bell, CalendarClock, CalendarDays, Check, ChevronLeft, ChevronRight, ListChecks, Plus, Rocket, ScrollText, Sparkles, TrendingUp, X } from "lucide-react";
import { Bar, Card, Ring } from "@/components/assistant/jarvis-ui";
import { useWords } from "@/components/assistant/words";
import type { Brain } from "@/components/assistant/use-brain";
import { nextThings } from "@/lib/assistant/day";
import { loadShares } from "@/lib/iowork/load";
import { hearTask, todayTasks } from "@/lib/assistant/tasks";
import { useVoiceAvailability } from "@/components/voice/voice-availability";

/** The panels around the conversation. Every number in them is one the account or this browser measured. */

export function SystemCard({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const say = useWords();
  const voice = useVoiceAvailability();
  const total = brain.day.state?.credits?.total ?? 0;
  const left = brain.credits;
  const quick = brain.day.ping;
  // The connected computer's own numbers, measured by its IOWork app.
  const busy = brain.day.computer?.load ? loadShares(brain.day.computer.load) : null;
  return (
    <Card title={t("sys.title")} Icon={Activity} testid="assistant-system">
      <div className="mb-3 grid grid-cols-3 gap-2">
        <Ring label={t("sys.credits")} value={left === null || left === undefined ? "–" : left > 9999 ? `${Math.floor(left / 1000)}k` : String(left)} part={typeof left === "number" && total > 0 ? left / total : null} />
        <Ring label={t("sys.voice")} value={voice.limitMinutes > 0 ? t("sys.minutes", { count: Math.floor(voice.remainingSeconds / 60) }) : "–"} part={voice.limitMinutes > 0 ? voice.remainingSeconds / (voice.limitMinutes * 60) : null} />
        <Ring label={t("sys.speed")} value={quick === null ? "–" : `${(quick / 1000).toFixed(1)}s`} part={quick === null ? null : 1 - Math.min(1, quick / 4000)} />
      </div>
      {busy && (
        <div className="mb-3" data-testid="assistant-load">
          <p className="jv-soft mb-2 truncate text-xs">{brain.day.computer?.label}</p>
          <div className="grid grid-cols-3 gap-2">
            <Ring label={t("sys.cpu")} value={`${Math.round(busy.cpu * 100)}%`} part={busy.cpu} />
            <Ring label={t("sys.memory")} value={`${Math.round(busy.memory * 100)}%`} part={busy.memory} />
            <Ring label={t("sys.disk")} value={busy.disk === null ? "–" : `${Math.round(busy.disk * 100)}%`} part={busy.disk} />
          </div>
        </div>
      )}
      <ul className="space-y-1.5" data-testid="assistant-checks">
        {brain.checks.map((c) => (
          <li key={c.key} className="flex items-start gap-2.5 text-[13px]" data-check={c.key} data-level={c.level}>
            <span className="jv-dot mt-[5px]" data-level={c.level} aria-hidden="true" />
            <span className="min-w-0 flex-1"><span className="font-medium">{say.part[c.key]}:</span> <span className="jv-soft">{say.check[c.say]}</span></span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function useWhen() {
  const t = useTranslations("dashboard.assistant");
  const locale = useLocale();
  return (iso: string, allDay: boolean, now: Date): string => {
    const at = new Date(iso);
    const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
    const day = days === 0 ? t("next.today") : days === 1 ? t("next.tomorrow") : at.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
    return allDay ? day : `${day}, ${at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
  };
}

export function TasksCard({ brain, all = false }: { brain: Brain; all?: boolean }) {
  const t = useTranslations("dashboard.assistant");
  const when = useWhen();
  const [draft, setDraft] = useState("");
  const now = brain.now ?? new Date(0);
  const shown = brain.now ? todayTasks(brain.list.tasks, now) : [];
  const add = () => {
    const text = draft.trim();
    if (!text) return;
    // «Τηλέφωνο αύριο στις 6» typed here is read as if it had been said.
    const heard = hearTask(`add task ${text}`, new Date());
    void brain.addTask(heard?.title ?? text, heard?.due ?? null, heard?.timed ?? false);
    setDraft("");
  };
  return (
    <Card title={t("task.title")} Icon={ListChecks} testid="assistant-tasks" aside={<span className="jv-soft text-xs tabular-nums">{shown.filter((x) => x.done).length}/{shown.length}</span>}>
      {shown.length === 0 && <p className="jv-soft mb-3 text-sm">{t("task.none")}</p>}
      <ul className="mb-3 space-y-0.5">
        {(all ? shown : shown.slice(0, 6)).map((task) => (
          <li key={task.id} className="group flex min-h-[44px] items-center gap-2.5">
            <button type="button" role="checkbox" aria-checked={task.done} aria-label={task.title} onClick={() => void brain.list.toggle(task.id)} className="flex h-10 w-7 shrink-0 items-center justify-center" data-testid="assistant-task-check">
              <span className={`flex h-[18px] w-[18px] items-center justify-center rounded-item ${task.done ? "jv-go" : "jv-raised"}`}>{task.done && <Check className="h-3 w-3" aria-hidden="true" />}</span>
            </button>
            <span className={`min-w-0 flex-1 text-sm ${task.done ? "jv-soft line-through" : ""}`}>{task.title}</span>
            {task.dueAt && <span className="jv-soft shrink-0 text-xs">{when(task.dueAt, !task.timed, now)}</span>}
            <button type="button" onClick={() => void brain.list.remove(task.id)} aria-label={t("task.delete", { title: task.title })} className="jv-soft flex h-10 w-7 shrink-0 items-center justify-center opacity-60 hover:opacity-100"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
      <form onSubmit={(e) => { e.preventDefault(); add(); }} className="jv-field flex items-center">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t("task.example")} aria-label={t("task.add")} maxLength={200} className="min-h-[44px] min-w-0 flex-1 bg-transparent px-3 text-sm outline-none" data-testid="assistant-task-field" />
        <button type="submit" aria-label={t("task.add")} disabled={!draft.trim()} className="jv-main flex h-11 w-11 items-center justify-center disabled:opacity-40"><Plus className="h-4 w-4" aria-hidden="true" /></button>
      </form>
      {brain.list.where === "device" && <p className="jv-soft mt-2 text-xs" data-testid="assistant-tasks-device">{t("task.device")}</p>}
    </Card>
  );
}

/** What it noticed by itself, each with the one thing it can do about it. Nothing noticed: no card. */
export function NudgesCard({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const say = useWords();
  if (brain.nudges.length === 0) return null;
  return (
    <Card title={t("nudge.title")} Icon={Sparkles} testid="assistant-nudges">
      <ul className="space-y-4">
        {brain.nudges.slice(0, 3).map((n) => (
          <li key={n.key} data-nudge={n.kind}>
            <p className="text-sm leading-snug">{say.nudge(n)}</p>
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={() => brain.takeNudge(n)} data-testid="assistant-nudge-do" className="jv-raised jv-press min-h-[44px] rounded-item px-4 text-sm">{say.nudgeDo(n)}</button>
              <button type="button" onClick={() => brain.dismissNudge(n.key)} data-testid="assistant-nudge-away" className="jv-soft jv-press min-h-[44px] rounded-item px-3 text-sm">{t("nudge.notNow")}</button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function RemindersCard({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const say = useWords();
  const when = useWhen();
  const now = brain.now;
  const list = now ? brain.list.tasks.filter((x) => x.timed && !x.done && x.dueAt && Date.parse(x.dueAt) > now.getTime()).sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!)).slice(0, 5) : [];
  return (
    <Card title={t("task.reminders")} Icon={Bell} testid="assistant-reminders">
      {list.length === 0 ? <p className="jv-soft text-sm">{t("next.none")}</p> : (
        <ul className="space-y-2.5">
          {list.map((x) => <li key={x.id} className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 truncate">{x.title}</span><span className="jv-main shrink-0 text-xs">{when(x.dueAt!, false, now!)}</span></li>)}
        </ul>
      )}
      <p className="jv-soft mt-3 text-xs" data-testid="assistant-ring" data-ring={brain.list.where === "device" ? "device" : brain.ring}>{brain.list.where === "device" ? t("task.rings") : say.ring[brain.ring]}</p>
      {brain.list.where !== "device" && (brain.ring === "off" || brain.ring === "failed") && <button type="button" onClick={() => void brain.turnOnRing()} data-testid="assistant-ring-on" className="jv-raised jv-press mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-item px-4 text-sm"><Bell className="jv-main h-4 w-4" aria-hidden="true" />{t("ring.turnOn")}</button>}
    </Card>
  );
}

export function MissionsCard({ brain, onAgents }: { brain: Brain; onAgents: () => void }) {
  const t = useTranslations("dashboard.assistant");
  const s = brain.day.state;
  if (!s || (s.missions === null && s.projects === null)) return null;
  const missions = (s.missions ?? []).filter((m) => m.total > 0).slice(0, 4);
  return (
    <Card title={t("missions")} Icon={Rocket} testid="assistant-missions">
      {missions.length === 0 && <button type="button" onClick={onAgents} className="jv-main text-start text-sm underline-offset-4 hover:underline">{t("noMissions")}</button>}
      <ul className="space-y-3">
        {missions.map((m) => (
          <li key={m.id}>
            <Link href="/dashboard/mission" className="block">
              <span className="mb-1.5 flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 truncate">{m.goal}</span><span className="jv-soft shrink-0 text-xs tabular-nums">{Math.round((m.done / m.total) * 100)}%</span></span>
              <Bar part={m.done / m.total} label={m.goal} />
            </Link>
          </li>
        ))}
      </ul>
      {(s.projects ?? []).length > 0 && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {s.projects!.map((p) => <Link key={p.id} href="/dashboard/projects" className="jv-raised jv-press max-w-full truncate rounded-item px-2.5 py-1.5 text-xs">{p.name}</Link>)}
        </div>
      )}
    </Card>
  );
}

export function NextCard({ brain, limit = 4 }: { brain: Brain; limit?: number }) {
  const t = useTranslations("dashboard.assistant");
  const when = useWhen();
  const now = brain.now;
  const list = now ? nextThings(brain.day.state, brain.list.tasks, now, limit) : [];
  const calendar = brain.day.state?.events;
  return (
    <Card title={t("next.title")} Icon={CalendarClock} testid="assistant-next">
      {list.length === 0 && <p className="jv-soft text-sm">{t("next.none")}</p>}
      <ul className="space-y-3">
        {list.map((x, i) => (
          <li key={`${x.kind}-${x.at}-${i}`} className="flex gap-3">
            <span className="jv-dot mt-1.5" data-level={i === 0 ? "busy" : "off"} aria-hidden="true" />
            <span className="min-w-0">
              {x.href?.startsWith("/") ? <Link href={x.href} className="block truncate text-sm hover:underline">{x.title}</Link>
                : x.href ? <a href={x.href} target="_blank" rel="noopener noreferrer" className="block truncate text-sm hover:underline">{x.title}</a>
                : <span className="block truncate text-sm">{x.title}</span>}
              <span className="jv-soft text-xs">{when(x.at, x.allDay, now!)}</span>
            </span>
          </li>
        ))}
      </ul>
      {calendar && !calendar.connected && <Link href="/dashboard/integrations" className="jv-main mt-3 inline-block text-xs underline-offset-4 hover:underline">{t("next.connect")}</Link>}
    </Card>
  );
}

export function WeekCard({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const w = brain.day.state?.week;
  const since = (brain.now?.getTime() ?? 0) - 7 * 86_400_000;
  const done = brain.list.tasks.filter((x) => x.done && Date.parse(x.dueAt ?? x.createdAt) >= since).length;
  const cells: [string, number][] = [[t("week.tasks"), done], ...(w ? [[t("week.chats"), w.chats], [t("missions"), w.missions], [t("week.meetings"), w.meetings], [t("week.runs"), w.runs]] as [string, number][] : [])];
  return (
    <Card title={t("week.title")} Icon={TrendingUp} testid="assistant-week">
      <dl className="grid grid-cols-2 gap-2">
        {cells.map(([label, n]) => <div key={label} className="jv-raised rounded-item px-3 py-2.5"><dt className="jv-soft truncate text-xs">{label}</dt><dd className="mt-0.5 text-xl font-semibold tabular-nums">{n}</dd></div>)}
      </dl>
    </Card>
  );
}

/** A month, Monday first, with a dot on each day that has something. */
export function MonthCard({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const locale = useLocale();
  const [turn, setTurn] = useState(0);
  const now = brain.now;
  const busy = useMemo(() => new Set(now ? nextThings(brain.day.state, brain.list.tasks, now, 200).map((x) => new Date(x.at).toDateString()) : []), [brain.day.state, brain.list.tasks, now]);
  if (!now) return <Card className="min-h-[320px]"><span /></Card>;
  const first = new Date(now.getFullYear(), now.getMonth() + turn, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), i - lead + 1));
  return (
    <Card testid="assistant-month">
      <header className="mb-3 flex items-center justify-between">
        <button type="button" onClick={() => setTurn((n) => n - 1)} aria-label={t("month.prev")} className="jv-press flex h-11 w-11 items-center justify-center rounded-item"><ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" /></button>
        <h2 className="flex items-center gap-2 text-[15px] font-semibold capitalize"><CalendarDays className="jv-main h-4 w-4" aria-hidden="true" />{first.toLocaleDateString(locale, { month: "long", year: "numeric" })}</h2>
        <button type="button" onClick={() => setTurn((n) => n + 1)} aria-label={t("month.next")} className="jv-press flex h-11 w-11 items-center justify-center rounded-item"><ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" /></button>
      </header>
      <div className="grid grid-cols-7 gap-y-1 text-center text-sm">
        {days.slice(0, 7).map((d) => <span key={d.getDay()} className="jv-soft pb-1 text-xs">{d.toLocaleDateString(locale, { weekday: "short" })}</span>)}
        {days.slice(0, lead + new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate() > 35 ? 42 : 35).map((d) => {
          const today = d.toDateString() === now.toDateString();
          return (
            <span key={d.toISOString()} className={`relative mx-auto flex h-9 w-9 items-center justify-center rounded-item tabular-nums ${today ? "jv-go" : d.getMonth() === first.getMonth() ? "" : "jv-soft opacity-50"}`} aria-current={today ? "date" : undefined}>
              {d.getDate()}
              {busy.has(d.toDateString()) && !today && <span className="jv-fill absolute bottom-1 !h-1 w-1" aria-hidden="true" />}
            </span>
          );
        })}
      </div>
    </Card>
  );
}

/** What happened: the account's own agents and missions. */
export function LogCard({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const when = useWhen();
  const log = brain.day.state?.log;
  if (!log || !brain.now) return null;
  return (
    <Card title={t("team.log")} Icon={ScrollText} testid="assistant-log">
      {log.length === 0 && <p className="jv-soft text-sm">{t("team.logEmpty")}</p>}
      <ul className="space-y-2.5">
        {log.slice(0, 6).map((l, i) => (
          <li key={`${l.at}-${i}`} className="flex items-baseline gap-2.5 text-[13px]">
            <span className="jv-dot translate-y-[-1px]" data-level={l.ok === null ? "busy" : l.ok ? "ok" : "bad"} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{l.title || t("nav.agents")}</span>
            <span className="jv-soft shrink-0 text-xs">{when(l.at, false, brain.now!)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
