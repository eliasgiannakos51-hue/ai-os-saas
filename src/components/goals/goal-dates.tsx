"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { VoiceInput } from "@/components/voice/voice-input";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { useToast } from "@/components/toast/toast-context";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import { WorkController } from "@/lib/work/client";
import { MAX_WORDS, plusDays, standing, type Change } from "@/lib/goals/dates";
import type { Mission, MissionPlan } from "@/types/mission";

/** Today where the person is, as the routes count it. */
export const todayHere = (): string => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
export function useDay() {
  const locale = useLocale(), long = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return (day: string) => long.format(new Date(`${day}T00:00:00Z`));
}
type Mine = Pick<Mission, "id" | "goal" | "plan_steps" | "plan_steps_version">;

/** One way to the plan's route, for the panel and for a step's own day: it says when the plan changed somewhere else, and draws it again. */
export function usePlan(mission: Mine) {
  const t = useTranslations("goalDates"), router = useRouter(), { addToast } = useToast(), [busy, setBusy] = useState(false);
  async function send(method: "PATCH" | "PUT" | "POST", body: Record<string, unknown>, more: RequestInit = {}) {
    setBusy(true);
    const d = await fetch("/api/goals/plan", { method, headers: { "Content-Type": "application/json", ...(more.headers as Record<string, string>) }, signal: more.signal, body: JSON.stringify({ id: mission.id, version: mission.plan_steps_version ?? 0, zone: resolveBrowserTimeZone(), ...body }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok) { if (method !== "POST") router.refresh(); return d; }
    if (more.signal?.aborted) return null;
    addToast(d?.code === "changed" ? t("changed") : d?.code === "insufficient_credits" ? t("noCredits") : d?.code === "unusable" ? t("notUnderstood") : d?.code === "rate_limited" ? t("tooMany") : t("failed"), "error");
    if (d?.code === "changed") router.refresh();
    return null;
  }
  return { busy, send };
}

/** A step's own day, changed where it stands. */
export function StepDay({ mission, step, due }: { mission: Mine; step: number; due?: string }) {
  const t = useTranslations("goalDates"), { busy, send } = usePlan(mission), late = Boolean(due) && due! < todayHere();
  return (
    <label className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
      <span className={late ? "text-warning" : ""}>{late ? t("lateStep") : t("day")}</span>
      <input type="date" value={due ?? ""} disabled={busy} data-testid="step-day" onChange={(e) => void send("PUT", { changes: [{ do: "day", step, day: e.target.value || null }] })} className="min-h-[44px] rounded-item bg-panel-hover px-2 text-sm text-foreground" />
    </label>
  );
}

/** WHEN A GOAL HAS TO BE DONE, AND ITS PLAN CHANGED WITH WORDS (docs/QUEUE.md GO45.2; lib/goals/dates.ts). The days are dealt by rule and cost nothing; words are read by a model, and what they change is shown first and made only with a press. */
export function GoalDates({ mission }: { mission: Mine }) {
  const t = useTranslations("goalDates"), day = useDay(), { busy, send } = usePlan(mission), plan = mission.plan_steps, today = todayHere();
  const [words, setWords] = useState(""), [asked, setAsked] = useState<{ changes: Change[]; plan: MissionPlan } | null>(null), [until, setUntil] = useState(""), [again, setAgain] = useState(false), abortRef = useRef<WorkController | null>(null), [asking, setAsking] = useState(false);
  const listed = (plan?.steps ?? []).reduce((n, s) => n + Math.min(s.text.length, 300) + 20, 0), price = useCostEstimate("goalChange", { inputChars: 1_300 + Math.min(mission.goal.length, 400) + listed + words.length, model: "claude-sonnet-4-6" }).credits;
  if (!plan?.steps.length) return null;
  const at = standing(plan, today);
  if (!at.open) return null;
  const dated = at.until !== null && !again, textOf = (i: number) => plan.steps[i]?.text ?? "";
  const deal = async (end: string) => { if (end && (await send("PATCH", { until: end }))) { setAgain(false); setUntil(""); } };
  async function ask() {
    const said = words.trim();
    if (said.length < 2 || busy) return;
    const controller = new WorkController();
    abortRef.current = controller;
    setAsking(true); setAsked(null);
    const d = await send("POST", { words: said }, { signal: controller.signal, headers: controller.headers() });
    setAsking(false);
    if (d) setAsked({ changes: d.changes as Change[], plan: d.plan as MissionPlan });
  }
  const said = (c: Change): string => {
    if (c.do === "add") return c.day ? t("says.addOn", { text: c.text, day: day(c.day) }) : t("says.add", { text: c.text });
    const step = textOf(c.step);
    if (c.do === "remove") return t("says.remove", { step });
    if (c.do === "text") return t("says.text", { step, text: c.text });
    if (c.do === "move") return c.after < 0 ? t("says.first", { step }) : t("says.move", { step, after: textOf(c.after) });
    return c.day ? t("says.day", { step, day: day(c.day) }) : t("says.noDay", { step });
  };
  return (
    <section data-testid="goal-dates" aria-label={t("title")} className="mb-4 rounded-card bg-panel p-4">
      {dated ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p data-testid="goal-until" className="text-sm text-foreground">{t("until", { day: day(at.until!) })}{at.late > 0 && <span data-testid="goal-late" className="text-warning"> · {t("late", { count: at.late })}</span>}</p>
          <button type="button" onClick={() => setAgain(true)} data-testid="goal-again" className="btn-quiet">{at.late > 0 ? t("dealAgain") : t("other")}</button>
        </div>
      ) : (
        <div data-testid="goal-when">
          <p className="text-sm font-semibold text-foreground">{t("when")}</p>
          <p className="mt-0.5 text-[13px] text-muted">{t("whenWhy")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {([["week", 7], ["twoWeeks", 14], ["month", 30]] as const).map(([k, n]) => <button key={k} type="button" disabled={busy} data-testid={`goal-in-${n}`} onClick={() => void deal(plusDays(today, n))} className="btn-outline">{k === "week" ? t("in.week") : k === "twoWeeks" ? t("in.twoWeeks") : t("in.month")}</button>)}
            <input type="date" aria-label={t("when")} min={today} value={until} disabled={busy} data-testid="goal-until-day" onChange={(e) => { setUntil(e.target.value); if (/^20\d\d-/.test(e.target.value) && e.target.value >= today) void deal(e.target.value); }} className="min-h-[44px] rounded-item bg-panel-hover px-3 text-sm text-foreground" />
            {again && <button type="button" onClick={() => setAgain(false)} className="btn-quiet">{t("leave")}</button>}
          </div>
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void ask(); }} className="mt-4">
        <label htmlFor={`goal-words-${mission.id}`} className="text-sm font-semibold text-foreground">{t("words")}</label>
        <div className="mt-1.5 flex items-start gap-2">
          <input id={`goal-words-${mission.id}`} dir="auto" value={words} maxLength={MAX_WORDS} disabled={asking} placeholder={t("wordsLike")} data-testid="goal-words" onChange={(e) => setWords(e.target.value)} className="input min-h-[44px] min-w-0 flex-1" />
          <VoiceInput compact disabled={asking} onTranscript={(text) => setWords((w) => `${w} ${text}`.trim().slice(0, MAX_WORDS))} />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy || words.trim().length < 2} data-testid="goal-ask" className="btn-outline">{asking && <ThinkingIndicator size="sm" />}{t("change")}</button>
          {asking && <button type="button" onClick={() => abortRef.current?.stop()} data-testid="goal-stop" className="btn-quiet">{t("stop")}</button>}
        </div>
        {words.trim().length > 1 && !asked && <CostEstimateHint credits={price} />}
      </form>
      {asked && (
        <div data-testid="goal-asked" role="group" aria-label={t("willChange")} className="mt-4 rounded-item bg-panel-hover p-3">
          <p className="text-sm font-semibold text-foreground">{t("willChange")}</p>
          <ul className="mt-2 flex flex-col gap-1.5">{asked.changes.map((c, i) => <li key={i} dir="auto" data-testid="goal-change" data-do={c.do} className="break-words text-sm text-body">{said(c)}</li>)}</ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} data-testid="goal-yes" onClick={async () => { if (await send("PUT", { changes: asked.changes })) { setAsked(null); setWords(""); } }} className="btn-outline">{t("yes")}</button>
            <button type="button" disabled={busy} data-testid="goal-no" onClick={() => setAsked(null)} className="btn-quiet">{t("leave")}</button>
          </div>
        </div>
      )}
    </section>
  );
}
