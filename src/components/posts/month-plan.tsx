"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarDays, Trash2 } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { useHandSave } from "@/components/shell/use-hand-save";
import { WorkController } from "@/lib/work/client";
import { PLATFORMS, POST_PLATFORMS, postsEstimateInputChars, type PostPlatform, type PostSet } from "@/lib/posts/platforms";
import { MAX_ANGLE, MAX_TOPIC, PER_WEEK, briefOf, hourOf, isDay, weeksOf, type MonthRow, type PerWeek } from "@/lib/posts/month";

export type MonthPlanRow = { id: string | null; about: string; rows: MonthRow[]; at: string };
export type Written = { id: string; set: PostSet; platform: PostPlatform };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/**
 * THE MONTH, FOR THE POSTS SCREEN (lib/posts/month.ts), behind "posts-month": what was planned, the plan that is open, and
 * what may be done with it. A line becomes a post only when it is pressed, at the price of a post; the post takes the day
 * of its line. Nothing is published by any of it.
 */
export function useMonth({ on, platforms, onWritten }: { on: boolean; platforms: PostPlatform[]; onWritten: (w: Written) => void }) {
  const locale = useLocale();
  const [plans, setPlans] = useState<MonthPlanRow[] | null>(null), [ready, setReady] = useState(true), [plan, setPlan] = useState<MonthPlanRow | null>(null);
  const [from, setFrom] = useState(today), [perWeek, setPerWeek] = useState<PerWeek>(3), [writing, setWriting] = useState<string | null>(null), [failed, setFailed] = useState<string | null>(null);
  const abort = useRef<WorkController | null>(null), now = useRef<MonthPlanRow | null>(null);
  now.current = plan;
  const { saving, later, now: saveNow } = useHandSave<readonly MonthRow[]>((id, rows) => fetch("/api/posts/month", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, rows }), keepalive: true }).then((r) => r.ok));

  useEffect(() => {
    if (!on || plans) return;
    void fetch("/api/posts/month").then((r) => r.json()).then((d) => {
      setReady(d?.ready !== false);
      const list = (d?.ok ? d.plans : []) as MonthPlanRow[];
      setPlans(list);
      setPlan((p) => p ?? list[0] ?? null);
    }).catch(() => setPlans([]));
  }, [on, plans]);

  const keep = useCallback((next: MonthPlanRow) => {
    setPlan(next);
    setPlans((list) => [next, ...(list ?? []).filter((p) => p.id !== next.id)]);
  }, []);
  /** Rows changed by hand: on the screen now, on the account a moment later. */
  const edit = (rows: MonthRow[]) => {
    if (!plan) return;
    keep({ ...plan, rows });
    if (plan.id) later(plan.id, rows);
  };
  /** A new month, or the one that is open changed with words. The refusal's code when it did not come. */
  async function ask(words: string, signal: WorkController): Promise<string | null> {
    if (plan?.id && !(await saveNow())) return "not_saved";
    const body = plan ? { id: plan.id, words } : { about: words, from, perWeek, platforms, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, locale };
    const d = await fetch("/api/posts/month", { method: "POST", headers: signal.headers({ "Content-Type": "application/json" }), signal: signal.signal, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
    if (!d?.ok) return String(d?.code ?? "failed");
    if (d.kept === false) setReady(false);
    keep(d.plan as MonthPlanRow);
    return null;
  }
  /** One line written as a post on its own day. */
  async function write(row: MonthRow): Promise<boolean> {
    const at = now.current;
    if (!at) return false;
    const controller = new WorkController();
    abort.current = controller;
    setWriting(row.id); setFailed(null);
    try {
      const d = await fetch("/api/posts/generate", { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ description: briefOf(at.about, row), platforms: [row.platform], locale }) }).then((r) => r.json()).catch(() => null);
      if (!d?.ok || !d.id) { if (!controller.signal.aborted) setFailed(String(d?.error ?? d?.code ?? "failed")); return false; }
      const timed = await fetch(`/api/posts/${d.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ posts: [{ platform: row.platform, at: hourOf(row) }] }) }).then((r) => r.json()).catch(() => null);
      const set = (timed?.ok ? timed.set : d.set) as PostSet, latest = now.current ?? at, rows = latest.rows.map((r) => (r.id === row.id ? { ...r, postsId: String(d.id) } : r));
      keep({ ...latest, rows });
      if (latest.id) later(latest.id, rows);
      onWritten({ id: String(d.id), set, platform: row.platform });
      return true;
    } finally {
      setWriting(null);
      if (abort.current === controller) abort.current = null;
    }
  }
  async function writeAll(rows: readonly MonthRow[]) { for (const r of rows) if (!r.postsId && !(await write(r))) return; }
  async function remove() {
    if (!plan) return;
    if (plan.id) await fetch("/api/posts/month", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: plan.id }) }).catch(() => undefined);
    const left = (plans ?? []).filter((p) => p.id !== plan.id);
    setPlans(left); setPlan(left[0] ?? null);
  }
  return { plans, ready, plan, setPlan, from, setFrom, perWeek, setPerWeek, writing, failed, saving, edit, ask, write, writeAll, remove, stop: () => abort.current?.stop() };
}
export type Month = ReturnType<typeof useMonth>;

/** When the month begins and how many posts a week: under the field, while a new month is asked for. */
export function MonthChoices({ month }: { month: Month }) {
  const t = useTranslations("postsMonth");
  const each: Record<PerWeek, string> = { 2: t("perWeek", { count: 2 }), 3: t("perWeek", { count: 3 }), 5: t("perWeek", { count: 5 }) };
  return (
    <>
      <label className="chip-link gap-1.5"><span>{t("from")}</span><input type="date" value={month.from} min={today()} data-testid="month-from" onChange={(e) => isDay(e.target.value) && month.setFrom(e.target.value)} className="bg-transparent text-foreground outline-none" /></label>
      <label className="chip-link gap-1.5"><span className="sr-only">{t("howOften")}</span><select value={month.perWeek} data-testid="month-per-week" onChange={(e) => month.setPerWeek(Number(e.target.value) as PerWeek)} className="bg-transparent text-foreground outline-none">{PER_WEEK.map((n) => <option key={n} value={n}>{each[n]}</option>)}</select></label>
    </>
  );
}

export function MonthPlan({ month, busy, onOpen }: { month: Month; busy: boolean; onOpen: (postsId: string) => void }) {
  const t = useTranslations("postsMonth"), locale = useLocale();
  const { plan, writing } = month, blocked = busy || writing !== null;
  const price = useCostEstimate("postsGenerate", { inputChars: postsEstimateInputChars((plan?.about.length ?? 0) + 250, [POST_PLATFORMS[0]]) }).credits;
  if (!plan) return null;
  const change = (id: string, part: Partial<MonthRow>) => month.edit(plan.rows.map((r) => (r.id === id ? { ...r, ...part } : r)));
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
  return (
    <div data-testid="month-plan" className="mx-auto w-full max-w-3xl p-4">
      {!month.ready && <p role="status" data-testid="month-not-kept" className="mb-3 text-sm text-warning">{t("notKept")}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 break-words text-sm text-body" dir="auto">{plan.about}</p>
        <button type="button" onClick={() => void month.remove()} disabled={blocked} aria-label={t("delete")} title={t("delete")} data-testid="month-delete" className="inline-flex h-11 w-11 items-center justify-center rounded-item text-muted hover:text-foreground"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
      </div>
      {(month.plans?.length ?? 0) > 1 && (
        <label className="mt-1 flex items-center gap-2 text-[13px] text-muted">{t("other")}
          <select value={plan.id ?? ""} disabled={blocked} data-testid="month-pick" onChange={(e) => month.setPlan(month.plans!.find((p) => p.id === e.target.value) ?? plan)} className="input min-w-0 flex-1">{month.plans!.map((p) => <option key={p.id ?? "new"} value={p.id ?? ""}>{p.about.slice(0, 60)}</option>)}</select>
        </label>
      )}
      <p role="status" data-testid="month-saved" data-state={month.saving ?? "none"} className={`min-h-5 text-xs ${month.saving === "failed" ? "text-danger" : "text-muted"}`}>{month.saving === "failed" ? t("notSaved") : month.saving === "saving" ? t("saving") : ""}</p>
      {month.failed && <p role="alert" className="text-sm text-danger">{month.failed === "insufficient_credits" ? t("noCredits") : t("failed")}</p>}
      {weeksOf(plan.rows).map((rows, w) => {
        const left = rows.filter((r) => !r.postsId);
        return (
          <section key={rows[0]!.id} className="mt-5" aria-label={t("week", { number: w + 1 })}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t("week", { number: w + 1 })}</h3>
              {left.length > 1 && <button type="button" disabled={blocked} data-testid="month-write-week" onClick={() => void month.writeAll(left)} className="btn-quiet">{t("writeWeek", { count: left.length, credits: price * left.length })}</button>}
            </div>
            <ul className="row-list">
              {rows.map((r) => (
                <li key={r.id} data-testid="month-row" data-written={r.postsId ? "true" : "false"} className="py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
                    <label className="relative inline-flex min-h-[44px] items-center gap-1.5 rounded-item hover:text-foreground lg:min-h-8">
                      <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="tabular-nums">{day(r.day)}</span>
                      <input type="date" value={r.day} disabled={blocked || Boolean(r.postsId)} aria-label={t("dayOf", { topic: r.topic })} data-testid="month-day" onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* it is still a field to type in */ } }} onChange={(e) => isDay(e.target.value) && change(r.id, { day: e.target.value })} className="absolute inset-0 h-full w-full cursor-pointer opacity-0 focus-visible:opacity-100" />
                    </label>
                    <select value={r.platform} disabled={blocked || Boolean(r.postsId)} aria-label={t("network")} data-testid="month-network" onChange={(e) => change(r.id, { platform: e.target.value as PostPlatform })} className="min-h-[44px] bg-transparent text-foreground outline-none lg:min-h-8">{POST_PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORMS[p].label}</option>)}</select>
                    <button type="button" disabled={blocked && writing !== r.id} data-testid={r.postsId ? "month-open" : "month-write"} onClick={() => (writing === r.id ? month.stop() : r.postsId ? onOpen(r.postsId) : void month.write(r))} className="btn-quiet ms-auto">{writing === r.id ? <><ThinkingIndicator size="sm" />{t("stop")}</> : r.postsId ? t("open") : t("write", { credits: price })}</button>
                  </div>
                  <textarea dir="auto" rows={Math.ceil((r.topic.length + 1) / 45)} value={r.topic} maxLength={MAX_TOPIC} disabled={blocked || Boolean(r.postsId)} aria-label={t("topic")} data-testid="month-topic" onChange={(e) => change(r.id, { topic: e.target.value })} className="w-full [field-sizing:content] resize-none bg-transparent text-base text-foreground outline-none" />
                  <textarea dir="auto" rows={Math.ceil((r.angle.length + 1) / 60)} value={r.angle} maxLength={MAX_ANGLE} disabled={blocked || Boolean(r.postsId)} aria-label={t("angle")} data-testid="month-angle" onChange={(e) => change(r.id, { angle: e.target.value })} className="w-full [field-sizing:content] resize-none bg-transparent text-sm text-body outline-none" />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
