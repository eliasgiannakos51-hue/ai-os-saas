"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Hand, Mic, Minimize2, Power, UserRound } from "lucide-react";
import { CoreView } from "@/components/assistant/core-view";
import { Captions } from "@/components/assistant/jarvis-talk";
import { ClockAndSky, StartButton } from "@/components/assistant/jarvis-home";
import { MissionsCard, NextCard, SystemCard, TasksCard } from "@/components/assistant/jarvis-cards";
import { useWords } from "@/components/assistant/words";
import type { Brain } from "@/components/assistant/use-brain";
import { sentences, speakable } from "@/lib/assistant/speakable";

export const PANELS = ["system", "tasks", "next", "missions"] as const;
export type PanelId = (typeof PANELS)[number];
export type Places = Record<PanelId, { x: number; y: number }>;
export const PLACES: Places = { system: { x: 0.02, y: 0.09 }, tasks: { x: 0.02, y: 0.6 }, next: { x: 0.775, y: 0.09 }, missions: { x: 0.775, y: 0.5 } };

/**
 * FULL SCREEN: nothing but the core, the words, and the panels around it (the
 * owner's videos). The core fills the display and answers to the hands
 * (lib/assistant/two-hands.ts); a panel is moved by a pinch on its top edge,
 * or by the mouse. On a phone the panels step aside: the core and the words
 * have the screen.
 */
export function JarvisFull({ brain, places, onDrag, onExit, onHands, cameraShown, setCameraShown, overlay }: {
  brain: Brain; places: Places; onDrag: (id: PanelId, e: React.PointerEvent) => void; onExit: () => void; onHands: () => void;
  cameraShown: boolean; setCameraShown: (on: boolean) => void;
  /** where the outline around the person is drawn (use-person-glow.ts) */
  overlay: React.RefObject<HTMLCanvasElement | null>;
}) {
  const t = useTranslations("dashboard.assistant");
  const say = useWords();
  const back = useRef<HTMLVideoElement>(null);
  const handsOn = brain.camera.state === "on";
  // The camera behind is the hands' own picture; nothing opens a second one.
  useEffect(() => {
    const v = back.current;
    if (!v) return;
    const eye = document.querySelector<HTMLVideoElement>("[data-hands-eye]");
    v.srcObject = cameraShown && handsOn ? (eye?.srcObject ?? null) : null;
    if (v.srcObject) void v.play().catch(() => {});
  }, [cameraShown, handsOn]);
  const card: Record<PanelId, React.ReactNode> = {
    system: <SystemCard brain={brain} />, tasks: <TasksCard brain={brain} />, next: <NextCard brain={brain} />, missions: <MissionsCard brain={brain} onAgents={onExit} />,
  };
  const last = [...brain.lines].reverse().find((l) => l.who === "assistant" && l.text);
  const round = "jv-over jv-press flex h-12 w-12 items-center justify-center !rounded-full";
  return (
    <div className="jv-ground absolute inset-0 z-20 overflow-hidden" data-testid="assistant-full">
      <video ref={back} muted playsInline className={`absolute inset-0 h-full w-full -scale-x-100 object-cover opacity-30 ${cameraShown && handsOn ? "" : "hidden"}`} />
      <canvas ref={overlay} className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100" aria-hidden="true" />
      <div className="absolute inset-0" data-core-area><CoreView drive={brain.drive} phase={brain.phase} prefs={brain.prefs} lift={0.08} /></div>
      <div className="absolute start-5 top-4"><ClockAndSky brain={brain} /></div>
      <button type="button" onClick={onExit} aria-label={t("full.exit")} title={t("full.exit")} data-testid="assistant-full-exit" className={`${round} absolute end-5 top-4`}><Minimize2 className="h-5 w-5" aria-hidden="true" /></button>
      <div className="hidden lg:block">
        {PANELS.map((id) => (
          <div key={id} className="jv-over absolute w-[21%] min-w-[250px] max-w-[330px]" style={{ left: `${places[id].x * 100}%`, top: `${places[id].y * 100}%` }} data-panel={id}>
            <div className="flex h-5 cursor-grab touch-none items-center justify-center active:cursor-grabbing" onPointerDown={(e) => onDrag(id, e)} data-panel-handle={id}><span className="jv-bar h-1 w-10" /></div>
            <div className="max-h-[38vh] overflow-y-auto [&>section]:border-0 [&>section]:bg-transparent [&>section]:pt-1">{card[id]}</div>
          </div>
        ))}
      </div>
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-4 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-3xl"><Captions brain={brain} big />
          {last && !brain.caption && brain.phase !== "off" && <p className="jv-soft mx-auto mt-1 line-clamp-3 max-w-2xl text-center text-[15px]">{sentences(speakable(last.text)).slice(0, 2).join(" ")}</p>}
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={onHands} aria-label={handsOn ? t("handsClose") : t("handsOpen")} title={handsOn ? t("handsClose") : t("handsOpen")} aria-pressed={handsOn} data-testid="assistant-full-hands" className={`${round} ${handsOn ? "jv-on" : ""}`}><Hand className="h-5 w-5" aria-hidden="true" /></button>
          {brain.on ? (
            <button type="button" onClick={brain.talk} aria-label={t("talk")} aria-pressed={brain.phase === "listening"} data-testid="assistant-full-talk" className={`flex h-16 w-16 items-center justify-center rounded-full ${brain.phase === "listening" ? "jv-go" : "jv-over jv-press !rounded-full"}`}><Mic className="h-7 w-7" aria-hidden="true" /></button>
          ) : <StartButton brain={brain} />}
          {handsOn && <button type="button" onClick={() => setCameraShown(!cameraShown)} aria-label={t("full.camera")} title={t("full.camera")} aria-pressed={cameraShown} className={`${round} ${cameraShown ? "jv-on" : ""}`}><UserRound className="h-5 w-5" aria-hidden="true" /></button>}
          {brain.on && <button type="button" onClick={brain.off} aria-label={t("turnOff")} title={t("turnOff")} className={round}><Power className="h-5 w-5" aria-hidden="true" /></button>}
        </div>
        {brain.notice && <p className="jv-hot max-w-2xl text-center text-sm" role="alert">{brain.notice}</p>}
        {brain.camera.problem && <p className="jv-hot max-w-2xl text-center text-sm" role="alert">{brain.checks.filter((c) => c.key === "camera").map((c) => say.check[c.say])}</p>}
      </div>
    </div>
  );
}
