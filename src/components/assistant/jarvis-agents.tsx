"use client";

import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Brain as BrainIcon, CalendarRange, Code2, Palette, Search, ShieldCheck, Sigma, Square, Target, type LucideIcon } from "lucide-react";
import { MessageContent } from "@/components/chat/message-content";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { Bar, Card, Chip, Page } from "@/components/assistant/jarvis-ui";
import { LogCard } from "@/components/assistant/jarvis-cards";
import { Confirm } from "@/components/assistant/jarvis-talk";
import { useWords } from "@/components/assistant/words";
import type { Brain } from "@/components/assistant/use-brain";
import type { Member, TeamRun } from "@/components/assistant/use-team";
import { GOAL_MAX, ROLE_CAN, TEAM_LIMITS, TEAM_ROLES, type TeamRoleKey } from "@/lib/assistant/team";

const ICON: Record<TeamRoleKey, LucideIcon> = { research: Search, planning: CalendarRange, data: Sigma, coding: Code2, creative: Palette, security: ShieldCheck };
type Shown = { at: number; role: TeamRoleKey; status: Member["status"] | "ready"; member?: Member };
const LEVEL: Record<Shown["status"], string> = { ready: "off", waiting: "off", working: "busy", done: "ok", failed: "bad" };

/** The share of the mission that is finished: the plan, each agent, the check. */
export function teamPart(run: TeamRun): number {
  if (run.main === "done") return 1;
  if (run.members.length === 0) return run.main === "planning" ? 0.06 : 0;
  const over = run.members.filter((m) => m.status === "done" || m.status === "failed").length;
  return (1 + over + (run.main === "checking" ? 0.5 : 0)) / (run.members.length + 2);
}

/**
 * AGENTS: who is on the mission, what each is doing now, what came out (the
 * owner's second picture). The lines move only while that agent works, the
 * times are the server's, and an agent that failed says so.
 */
export function JarvisAgents({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const say = useWords();
  const locale = useLocale();
  const [goal, setGoal] = useState("");
  const [big, setBig] = useState(false);
  const [openAt, setOpenAt] = useState<number | null>(null);
  const { run, busy } = brain.team;
  const limits = TEAM_LIMITS[brain.tier];
  const shown: Shown[] = run && run.members.length > 0 ? run.members.map((m, at) => ({ at, role: m.role, status: m.status, member: m })) : TEAM_ROLES.map((role, at) => ({ at, role, status: "ready" as const }));
  const words: Record<Shown["status"], string> = { ready: t("team.ready"), waiting: t("team.waiting"), working: t("team.working"), done: t("team.done"), failed: t("team.failedOne") };
  const main = !run ? t("team.ready") : run.main === "planning" ? t("team.planning") : run.main === "delegating" ? t("team.overseeing") : run.main === "checking" ? t("team.checking") : run.main === "done" ? t("team.done") : t("team.failedOne");
  const mainLevel = !run ? "off" : run.main === "done" ? "ok" : run.main === "failed" ? "bad" : "busy";
  const mine = brain.day.state?.agents;
  const mineWords = { working: t("team.working"), active: t("team.active"), paused: t("team.paused"), failing: t("team.failing") };
  const left = shown.filter((_, i) => i % 2 === 0), right = shown.filter((_, i) => i % 2 === 1);
  const send = () => { const g = goal.trim(); if (!g || busy) return; setGoal(""); setOpenAt(null); void brain.startTeam(g, big && brain.bigTeam > 0); };

  // Sixteen of them stand closer together than five.
  const crowd = shown.length > 8;
  const node = (s: Shown) => {
    const Icon = ICON[s.role];
    return (
      <div key={s.at} className={`jv-raised flex items-center gap-3 rounded-card px-3.5 ${crowd ? "min-h-[52px] py-1.5" : "min-h-[68px] py-2.5"}`} data-testid="assistant-agent-node" data-role={s.role} data-status={s.status}>
        <span className={`jv-card flex shrink-0 items-center justify-center ${crowd ? "h-8 w-8" : "h-10 w-10"}`}><Icon className="jv-main h-5 w-5" aria-hidden="true" /></span>
        <span className="min-w-0"><span className="block truncate text-sm font-semibold">{say.role[s.role]}</span><span className="mt-0.5 flex items-center gap-1.5 text-xs"><span className="jv-dot" data-level={LEVEL[s.status]} aria-hidden="true" />{words[s.status]}</span></span>
      </div>
    );
  };
  const wires = (side: Shown[], from: "left" | "right") => (
    <svg viewBox="0 0 100 300" preserveAspectRatio="none" className="hidden h-full w-full lg:block" aria-hidden="true">
      {side.map((s, i) => {
        const y = ((i + 0.5) / side.length) * 300, x = from === "left" ? [0, 100] : [100, 0];
        return <path key={s.at} className="jv-wire" vectorEffect="non-scaling-stroke" data-on={s.status === "working" ? 1 : s.status === "done" ? 2 : 0} d={`M${x[0]} ${y} C50 ${y} 50 150 ${x[1]} 150`} />;
      })}
    </svg>
  );

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]" data-testid="assistant-agents">
      <div className="min-w-0 space-y-4">
        <Page title={t("team.title")} hint={t("team.hint")}>
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="jv-field flex flex-wrap items-end gap-2 p-2">
            <textarea value={goal} onChange={(e) => setGoal(e.target.value)} rows={2} maxLength={GOAL_MAX} placeholder={t("team.placeholder")} aria-label={t("team.placeholder")} data-testid="assistant-team-goal" className="min-h-[56px] min-w-[200px] flex-1 resize-none bg-transparent px-2 py-2 text-[15px] outline-none" />
            {busy
              ? <button type="button" onClick={() => void brain.stop()} data-testid="assistant-team-stop" className="jv-raised jv-press inline-flex min-h-[44px] items-center gap-2 rounded-item px-4 text-sm"><Square className="h-3.5 w-3.5" aria-hidden="true" />{t("team.stop")}</button>
              : <button type="submit" disabled={!goal.trim()} data-testid="assistant-team-send" className="jv-go min-h-[44px] rounded-item px-5 text-sm">{t("team.go")}</button>}
          </form>
          <div className="flex flex-wrap items-center gap-3">
            {brain.bigTeam > 0 && !busy && <div className="flex gap-2" role="group" aria-label={t("team.size")}><Chip active={!big} onClick={() => setBig(false)} testid="assistant-team-usual">{t("pack.agents", { count: limits.agents })}</Chip><Chip active={big} onClick={() => setBig(true)} testid="assistant-team-big">{t("pack.agents", { count: brain.bigTeam })}</Chip></div>}
            <CostEstimateHint credits={big && brain.bigTeam > 0 ? brain.teamPrice.big : brain.teamPrice.usual} />
          </div>
          {brain.askedGoal && <Confirm brain={brain} />}
          <section className="jv-card grid items-center gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_64px_190px_64px_minmax(0,1fr)] lg:gap-0" data-testid="assistant-team-graph">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">{left.map(node)}</div>
            {wires(left, "left")}
            <div className="jv-on order-first rounded-card px-3 py-6 text-center lg:order-none" data-testid="assistant-main-agent" data-status={run?.main ?? "ready"}>
              <BrainIcon className="jv-main mx-auto h-10 w-10" aria-hidden="true" />
              <p className="mt-2 text-[15px] font-bold">{t("team.main")}</p>
              <p className="jv-soft text-xs">{brain.name}</p>
              <p className="mt-2 flex items-center justify-center gap-1.5 text-xs"><span className="jv-dot" data-level={mainLevel} aria-hidden="true" />{main}</p>
            </div>
            {wires(right, "right")}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">{right.map(node)}</div>
          </section>
          <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {shown.map((s, i) => {
              const Icon = ICON[s.role];
              const m = s.member;
              return (
                <article key={s.at} className="jv-card flex flex-col gap-2.5 p-4" data-testid="assistant-agent-card">
                  <header className="flex items-center gap-2.5"><Icon className="jv-main h-5 w-5" aria-hidden="true" /><h3 className="flex-1 truncate text-sm font-semibold">{say.role[s.role]}</h3><span className="flex items-center gap-1.5 text-xs"><span className="jv-dot" data-level={LEVEL[s.status]} aria-hidden="true" />{words[s.status]}</span></header>
                  <p className="text-[13px] leading-snug">{m?.headline ?? m?.task ?? say.does[s.role]}</p>
                  <p className="jv-soft mt-auto text-xs">{ROLE_CAN[s.role].web ? t("team.webOnly") : t("team.noAccess")}{m?.searches ? ` · ${t("team.searches", { count: m.searches })}` : ""}{m?.seconds ? ` · ${t("team.seconds", { count: m.seconds })}` : ""}</p>
                  {m?.work && <button type="button" onClick={() => setOpenAt(openAt === i ? null : i)} aria-expanded={openAt === i} className="jv-main min-h-[44px] self-start text-xs underline-offset-4 hover:underline">{t("team.answer")}</button>}
                  {m?.work && openAt === i && <div className="max-h-80 overflow-y-auto jv-top pt-3 text-sm"><MessageContent content={m.work} /></div>}
                </article>
              );
            })}
          </div>
          {run?.answer && <Card title={t("team.answer")} Icon={Target} testid="assistant-team-answer"><div className="text-[15px] leading-relaxed"><MessageContent content={run.answer} /></div></Card>}
        </Page>
      </div>
      <aside className="min-w-0 space-y-4">
        {run && (
          <Card title={t("team.current")} Icon={Target} testid="assistant-team-current">
            <p className="mb-3 text-sm font-semibold">{run.title}</p>
            <div className="flex items-center gap-3"><Bar part={teamPart(run)} label={run.title} /><span className="text-xs tabular-nums">{Math.round(teamPart(run) * 100)}%</span></div>
            <p className="jv-soft mt-3 text-xs">{new Date(run.startedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} · {t("team.seconds", { count: run.seconds ?? Math.max(0, Math.round(((brain.now?.getTime() ?? run.startedAt) - run.startedAt) / 1000)) })}{run.credits !== null ? ` · ${run.credits} ${t("sys.credits")}` : ""}</p>
            <ul className="jv-top mt-4 space-y-2.5 pt-4 text-[13px]" data-testid="assistant-team-log">
              {run.log.map((l, i) => <li key={`${l.at}-${i}`} className="flex gap-2.5"><span className="jv-soft shrink-0 tabular-nums">{new Date(l.at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}</span><span><span className="font-semibold">{l.who === "main" ? t("team.main") : say.role[l.who]}</span> {say.did[l.what]}</span></li>)}
            </ul>
          </Card>
        )}
        {!run && <Card title={t("pack.yours")} Icon={BrainIcon}><p className="text-sm">{t("pack.agents", { count: limits.agents })}</p><p className="jv-soft mt-1 text-sm">{t("pack.searches", { count: limits.searches })}</p></Card>}
        <Card title={t("team.mine")} Icon={CalendarRange} testid="assistant-my-agents">
          {(mine ?? []).length === 0 && <p className="jv-soft text-sm">{t("team.mineNone")}</p>}
          <ul className="space-y-3">{(mine ?? []).map((a) => <li key={a.id} className="text-sm"><p className="flex items-center justify-between gap-2"><span className="truncate font-medium">{a.name}</span><span className="flex shrink-0 items-center gap-1.5 text-xs"><span className="jv-dot" data-level={a.status === "working" ? "busy" : a.status === "active" ? "ok" : a.status === "failing" ? "warn" : "off"} aria-hidden="true" />{mineWords[a.status]}</span></p>{a.lastOutput && <p className="jv-soft mt-1 line-clamp-2 text-xs">{a.lastOutput}</p>}</li>)}</ul>
          <Link href="/dashboard/agents" className="jv-main mt-3 inline-block text-sm underline-offset-4 hover:underline">{t("team.open")}</Link>
        </Card>
        <LogCard brain={brain} />
      </aside>
    </div>
  );
}
