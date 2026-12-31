"use client";

import { useLocale, useTranslations } from "next-intl";
import { CalendarCheck2, Search, ListChecks, MonitorPlay, Lightbulb, type LucideIcon } from "lucide-react";
import { CoreView } from "@/components/assistant/core-view";
import { Card } from "@/components/assistant/jarvis-ui";
import { Captions } from "@/components/assistant/jarvis-talk";
import { ClockAndSky, Greeting, StartButton } from "@/components/assistant/jarvis-home";
import { MissionsCard, MonthCard, NextCard, NudgesCard, RemindersCard, TasksCard, WeekCard } from "@/components/assistant/jarvis-cards";
import type { Brain } from "@/components/assistant/use-brain";

/** Far hills behind the greeting, drawn from the accent: the same line three times, nearer each time. */
function Hills() {
  return (
    <svg viewBox="0 0 900 160" preserveAspectRatio="none" className="jv-main pointer-events-none absolute inset-x-0 bottom-0 h-full w-full" aria-hidden="true">
      <path d="M0 160V118l90-30 70 22 96-58 60 34 88-66 74 60 60-24 96 46 82-52 84 40 100-24v94z" fill="currentColor" opacity="0.07" />
      <path d="M0 160v-20l120-26 84 16 110-44 92 40 78-20 120 34 96-30 100 26 100-14v38z" fill="currentColor" opacity="0.09" />
      <path d="M0 160v-6l160-18 140 12 150-22 170 20 140-12 140 10v16z" fill="currentColor" opacity="0.12" />
    </svg>
  );
}

/** MY DAY: the personal dashboard (the owner's third picture). */
export function JarvisDay({ brain, onAgents }: { brain: Brain; onAgents: () => void }) {
  const t = useTranslations("dashboard.assistant");
  const locale = useLocale();
  // Each is a sentence it understands, sent as if said. Reminders are read on
  // the device in Greek and English (lib/assistant/tasks.ts); in another
  // language the sentence is not offered, because Chat cannot keep one.
  const phrases: [string, LucideIcon][] = [[t("say.today"), CalendarCheck2], ...(locale === "el" || locale === "en" ? [[t("say.newTask"), ListChecks] as [string, LucideIcon]] : []), [t("say.research"), Search], [t("look.screen"), MonitorPlay], [t("say.ideas"), Lightbulb]];
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_280px]" data-testid="assistant-day">
      <div className="min-w-0 space-y-4">
        <section className="jv-card relative flex min-h-[140px] items-center overflow-hidden p-5">
          <Hills />
          <div className="relative flex w-full flex-wrap items-center justify-between gap-5"><Greeting brain={brain} /><ClockAndSky brain={brain} /></div>
        </section>
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          <NudgesCard brain={brain} />
          <TasksCard brain={brain} all />
          <MonthCard brain={brain} />
          <NextCard brain={brain} limit={6} />
          <MissionsCard brain={brain} onAgents={onAgents} />
          <RemindersCard brain={brain} />
          <WeekCard brain={brain} />
        </div>
      </div>
      <Card className="flex flex-col items-center gap-4 text-center xl:sticky xl:top-0 xl:self-start" testid="assistant-day-talk">
        <div className="relative h-[190px] w-full"><CoreView drive={brain.drive} phase={brain.phase} prefs={brain.prefs} still /></div>
        <Captions brain={brain} />
        {!brain.on && <StartButton brain={brain} />}
        <div className="w-full space-y-2">
          {phrases.map(([text, Icon]) => (
            <button key={text} type="button" onClick={() => void brain.run(text)} className="jv-raised jv-press flex min-h-[46px] w-full items-center gap-3 rounded-item px-3.5 text-start text-sm"><Icon className="jv-main h-4 w-4 shrink-0" aria-hidden="true" />«{text}»</button>
          ))}
        </div>
      </Card>
    </div>
  );
}
