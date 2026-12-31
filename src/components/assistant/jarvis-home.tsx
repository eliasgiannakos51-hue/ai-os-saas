"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Bot, Cloud, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Clapperboard, Code2, FlaskConical, Image as ImageIcon, LayoutGrid, Monitor, Moon, Power, RotateCcw, Sun, type LucideIcon } from "lucide-react";
import { CoreView } from "@/components/assistant/core-view";
import { Captions, Conversation } from "@/components/assistant/jarvis-talk";
import { useWords } from "@/components/assistant/words";
import type { Brain } from "@/components/assistant/use-brain";
import { partOfDay } from "@/lib/assistant/day";
import type { AssistantView } from "@/lib/assistant/skills";
import { makerVisible } from "@/lib/assistant/tiers";
import { cityName, type Weather } from "@/lib/assistant/weather";

const SKY: Record<Weather["sky"], [LucideIcon, LucideIcon]> = { clear: [Sun, Moon], partly: [CloudSun, CloudMoon], cloudy: [Cloud, Cloud], rain: [CloudRain, CloudRain], snow: [CloudSnow, CloudSnow], storm: [CloudLightning, CloudLightning], fog: [CloudFog, CloudFog] };

/** The clock, the day, and the weather when there is one. */
export function ClockAndSky({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const locale = useLocale();
  const w = brain.day.weather;
  const Icon = w ? SKY[w.now.sky][w.now.night ? 1 : 0] : null;
  return (
    <div className="flex items-center gap-6" data-testid="assistant-clock">
      <div>
        <p className="text-[26px] font-semibold leading-none tabular-nums">{brain.now ? brain.now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "\u2007"}</p>
        <p className="jv-soft mt-1.5 text-xs">{brain.now?.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" }) ?? "\u2007"}</p>
      </div>
      {w && Icon && (
        <div className="flex items-center gap-2.5" title={t("weatherBy")} data-testid="assistant-weather">
          <Icon className="jv-main h-7 w-7" aria-hidden="true" />
          <div><p className="text-lg font-semibold leading-none tabular-nums">{w.now.temp}°C</p><p className="jv-soft mt-1 text-xs">{cityName(w.city, locale)}</p></div>
        </div>
      )}
    </div>
  );
}

export function Greeting({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  const say = useWords();
  const hello = brain.now ? say.greet[partOfDay(brain.now)].replace(/[.。]$/, "") : "";
  return (
    <div className="min-w-0">
      <h1 className="text-2xl font-bold leading-tight md:text-3xl">{hello}{hello && brain.prefs.callMe ? `, ${brain.prefs.callMe}` : ""}</h1>
      <p className="jv-soft mt-1 hidden text-[15px] md:block">{t("subtitle", { name: brain.name })}</p>
    </div>
  );
}

/**
 * HOME: the conversation and what surrounds it (the owner's first picture).
 * Before a word is said, the core has the room; once there is a conversation
 * it sits at its head, small, with the live words beside it.
 */
export function JarvisHome({ brain, go }: { brain: Brain; go: (v: AssistantView) => void }) {
  const t = useTranslations("dashboard.assistant");
  const router = useRouter();
  const tiles: { key: string; label: string; Icon: LucideIcon; run: () => void; maker?: string }[] = [
    { key: "code", label: t("tiles.code"), Icon: Code2, run: () => router.push("/dashboard/coding") },
    { key: "research", label: t("tiles.research"), Icon: FlaskConical, run: () => go("research") },
    { key: "image", label: t("tiles.image"), Icon: ImageIcon, run: () => router.push("/dashboard/images"), maker: "image" },
    { key: "video", label: t("tiles.video"), Icon: Clapperboard, run: () => router.push("/dashboard/editing?cine=1"), maker: "editing" },
    { key: "computer", label: t("tiles.computer"), Icon: Monitor, run: () => go("computer") },
    { key: "agents", label: t("nav.agents"), Icon: Bot, run: () => go("agents") },
    { key: "tools", label: t("tiles.tools"), Icon: LayoutGrid, run: () => router.push("/dashboard/tools") },
  ];
  const shown = tiles.filter((x) => !x.maker || brain.tier === "ultimate" || makerVisible(x.maker, brain.tier));
  const talking = brain.lines.length > 0;
  return (
    <div className="flex min-h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4"><Greeting brain={brain} /><ClockAndSky brain={brain} /></div>
      <div className="order-last flex gap-2.5 overflow-x-auto pb-1 md:order-none" data-testid="assistant-tiles">
        {shown.map((x) => (
          <button key={x.key} type="button" onClick={x.run} data-testid={`assistant-tile-${x.key}`} className="jv-card jv-press flex min-h-[88px] min-w-[112px] flex-1 flex-col items-center justify-center gap-2 px-2 py-3 text-center text-[13px] leading-tight">
            <x.Icon className="jv-main h-6 w-6" aria-hidden="true" />{x.label}
          </button>
        ))}
      </div>
      <section className="jv-card flex min-h-[min(440px,56dvh)] flex-1 flex-col md:min-h-[420px]" data-testid="assistant-stage" data-talking={talking}>
        {talking ? (
          <>
            <div className="jv-bottom flex items-center gap-4 px-4 py-2.5">
              <div className="relative h-[88px] w-[88px] shrink-0"><CoreView drive={brain.drive} phase={brain.phase} prefs={brain.prefs} still /></div>
              <div className="min-w-0 flex-1"><Captions brain={brain} /></div>
              {!brain.on && <StartButton brain={brain} />}
              <button type="button" onClick={brain.newConversation} aria-label={t("newChat")} title={t("newChat")} className="jv-soft jv-press flex h-11 w-11 shrink-0 items-center justify-center rounded-item"><RotateCcw className="h-4 w-4" aria-hidden="true" /></button>
            </div>
            <div className="min-h-0 flex-1 px-4 py-5"><Conversation brain={brain} /></div>
          </>
        ) : (
          <div className="relative flex flex-1 flex-col items-center px-4 pb-6">
            <div className="relative min-h-[190px] w-full flex-1 md:min-h-[260px]"><CoreView drive={brain.drive} phase={brain.phase} prefs={brain.prefs} /></div>
            <div className="flex w-full max-w-xl flex-col items-center gap-4"><Captions brain={brain} big />{!brain.on && <StartButton brain={brain} />}</div>
          </div>
        )}
      </section>
    </div>
  );
}

/** THE START: one press that opens its ears and its voice, and has it greet. */
export function StartButton({ brain }: { brain: Brain }) {
  const t = useTranslations("dashboard.assistant");
  return (
    <button type="button" onClick={() => void brain.start()} data-testid="assistant-start" className="jv-go inline-flex min-h-[48px] items-center gap-2.5 rounded-full px-7 text-[15px]">
      <Power className="h-[18px] w-[18px]" aria-hidden="true" />{t("start")}
    </button>
  );
}
