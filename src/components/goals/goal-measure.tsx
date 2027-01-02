"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useToast } from "@/components/toast/toast-context";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import { readValue } from "@/lib/sales/pipeline";
import { SOURCES, lineOf, type Measure, type Source, type Standing } from "@/lib/goals/measure";

type Loaded = { ready: boolean; measure: Measure | null; standing?: Standing };
/** A number as it is typed, and under nothing too: what is owed may be. */
const typed = (s: string): number | null => { const minus = /^\s*[-−]/.test(s), n = readValue(s.replace(/^\s*[-−]/, "")); return n === null || n === undefined ? null : minus ? -n : n; };

/** THE NUMBER OF A GOAL (lib/goals/measure.ts), behind "goal-measure": set once, looked at once a week, and where it stands on the way to its day. `until`: the day of the goal's own steps, offered for it. */
export function GoalMeasure({ goalId, until }: { goalId: string; until: string | null }) {
  const t = useTranslations("goalMeasure"), locale = useLocale(), { addToast } = useToast();
  const [data, setData] = useState<Loaded | null>(null), [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [now, setNow] = useState("");
  const [name, setName] = useState(""), [source, setSource] = useState<Source>("typed"), [start, setStart] = useState("0"), [target, setTarget] = useState(""), [by, setBy] = useState("");
  const number = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }), [locale]), day = useMemo(() => { const f = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }); return (d: string) => f.format(new Date(`${d}T00:00:00Z`)); }, [locale]);
  const read = useCallback(() => fetch(`/api/goals/measure?goal=${goalId}&zone=${encodeURIComponent(resolveBrowserTimeZone())}`).then((r) => r.json()).then((d) => { if (d?.ok) setData(d as Loaded); }).catch(() => undefined), [goalId]);
  useEffect(() => { setData(null); setEditing(false); void read(); }, [read]);
  async function send(method: "PUT" | "PATCH" | "DELETE", body: Record<string, unknown>) {
    setBusy(true);
    const d = await fetch("/api/goals/measure", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal: goalId, zone: resolveBrowserTimeZone(), ...body }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (!d?.ok) { addToast(d?.code === "invalid" ? t("invalid") : t("failed"), "error"); return; }
    setEditing(false); setNow("");
    if (method === "DELETE") setData({ ready: true, measure: null }); else setData(d as Loaded);
  }
  if (!data?.ready) return null;
  const m = data.measure, s = data.standing, from: Record<Source, string> = { typed: t("source.typed"), income: t("source.income"), won: t("source.won") };
  function begin() {
    setName(m?.name ?? ""); setSource(m?.source ?? "typed"); setStart(String(m?.start ?? 0)); setTarget(m ? String(m.target) : ""); setBy(m?.by ?? until ?? ""); setEditing(true);
  }
  if (!m && !editing) return <button type="button" data-testid="measure-begin" onClick={begin} className="btn-quiet mb-4">{t("begin")}</button>;
  if (editing) {
    const a = source === "typed" ? typed(start) : 0, z = typed(target), ready = name.trim() !== "" && a !== null && z !== null && a !== z;
    return (
      <form data-testid="measure-form" aria-label={t("begin")} onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void send("PUT", { name, source, start: a, target: z, by: by || null }); }} className="mb-4 rounded-card bg-panel p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-[13px] text-muted">{t("what")}<input dir="auto" value={name} maxLength={80} placeholder={t("whatLike")} data-testid="measure-name" onChange={(e) => setName(e.target.value)} className="input mt-1 w-full" /></label>
          <label className="text-[13px] text-muted">{t("where")}<select value={source} data-testid="measure-source" onChange={(e) => setSource(e.target.value as Source)} className="input mt-1 w-full">{SOURCES.map((x) => <option key={x} value={x}>{from[x]}</option>)}</select></label>
          {source === "typed" && <label className="text-[13px] text-muted">{t("start")}<input inputMode="text" value={start} data-testid="measure-start" onChange={(e) => setStart(e.target.value)} className="input mt-1 w-full" /></label>}
          <label className="text-[13px] text-muted">{t("target")}<input inputMode="text" value={target} data-testid="measure-target" onChange={(e) => setTarget(e.target.value)} className="input mt-1 w-full" /></label>
          <label className="text-[13px] text-muted">{t("by")}<input type="date" value={by} data-testid="measure-by" onChange={(e) => setBy(e.target.value)} className="input mt-1 w-full" /></label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="submit" disabled={!ready || busy} data-testid="measure-save" className="btn-outline">{t("save")}</button>
          <button type="button" disabled={busy} onClick={() => setEditing(false)} className="btn-quiet">{t("leave")}</button>
          {m && <button type="button" disabled={busy} data-testid="measure-delete" onClick={() => void send("DELETE", {})} className="btn-quiet ms-auto">{t("delete")}</button>}
        </div>
      </form>
    );
  }
  if (!m || !s) return null;
  const line = m.source === "typed" ? lineOf(m) : [], values = line.map((r) => r.value), low = Math.min(...values, m.target), high = Math.max(...values, m.target), first = Date.parse(line[0]?.day ?? m.since), span = Math.max(1, Date.parse(line.at(-1)?.day ?? m.since) - first), y = (v: number) => 38 - ((v - low) / (high - low || 1)) * 34;
  return (
    <section aria-label={m.name} data-testid="goal-measure" data-pace={s.done ? "done" : s.pace ?? "none"} className="mb-4 rounded-card bg-panel p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 dir="auto" className="text-sm font-semibold text-foreground">{m.name}</h3>
        <button type="button" data-testid="measure-edit" onClick={begin} className="btn-quiet">{t("change")}</button>
      </div>
      <p className="tabular-nums text-foreground"><span data-testid="measure-now" className="text-2xl font-semibold">{number.format(s.now)}</span> <span className="text-sm text-muted">{t("of", { target: number.format(m.target) })}</span></p>
      <div role="progressbar" aria-label={m.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, s.percent))} className="mt-2 h-1.5 overflow-hidden rounded-full bg-panel-hover"><div className="h-full bg-foreground" style={{ width: `${Math.min(100, Math.max(0, s.percent))}%` }} /></div>
      <p data-testid="measure-says" className={`mt-2 text-sm ${s.pace === "behind" || s.over ? "text-warning" : "text-body"}`}>
        {s.done ? t("done") : s.over ? t("over", { day: day(m.by!) }) : s.pace === null ? t("noDay", { percent: s.percent }) : `${s.pace === "ahead" ? t("ahead") : s.pace === "behind" ? t("behind") : t("on")} ${t("need", { amount: number.format(s.aWeek ?? 0), day: day(m.by!) })}`}
      </p>
      {line.length > 2 && <svg viewBox="0 0 200 42" preserveAspectRatio="none" aria-hidden="true" data-testid="measure-line" className="mt-3 h-12 w-full text-foreground"><line x1="0" x2="200" y1={y(m.target)} y2={y(m.target)} stroke="currentColor" strokeDasharray="3 3" opacity="0.4" vectorEffect="non-scaling-stroke" /><polyline fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" points={line.map((r) => `${((Date.parse(r.day) - first) / span) * 200},${y(r.value)}`).join(" ")} /></svg>}
      {m.source === "typed" ? !s.done && (
        <form onSubmit={(e) => { e.preventDefault(); const v = typed(now); if (v !== null && !busy) void send("PATCH", { value: v }); }} className="mt-3 flex flex-wrap items-end gap-2">
          <label className={`text-[13px] ${s.look ? "text-foreground" : "text-muted"}`}>{s.look ? t("look", { name: m.name }) : t("today")}<input inputMode="text" value={now} data-testid="measure-value" onChange={(e) => setNow(e.target.value)} className="input mt-1 block w-36" /></label>
          <button type="submit" disabled={busy || typed(now) === null} data-testid="measure-put" className="btn-outline">{t("put")}</button>
          {s.lastDay && <span className="pb-3 text-[13px] text-muted">{t("last", { day: day(s.lastDay) })}</span>}
        </form>
      ) : <p className="mt-2 text-[13px] text-muted">{m.source === "income" ? t("fromIncome", { day: day(m.since) }) : t("fromWon", { day: day(m.since) })}</p>}
    </section>
  );
}
