"use client";

import "@/app/assistant.css";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowLeft, Bell, Bot, Brain as BrainIcon, CalendarDays, Eye, FlaskConical, Home, Maximize2, Monitor, Palette, Power, Settings2, Volume2, VolumeX, type LucideIcon } from "lucide-react";
import { useBrain } from "@/components/assistant/use-brain";
import { useHands } from "@/components/assistant/use-hands";
import { usePersonGlow } from "@/components/assistant/use-person-glow";
import { CoreView } from "@/components/assistant/core-view";
import { Composer, LastWords } from "@/components/assistant/jarvis-talk";
import { JarvisHome } from "@/components/assistant/jarvis-home";
import { JarvisDay } from "@/components/assistant/jarvis-day";
import { JarvisAgents } from "@/components/assistant/jarvis-agents";
import { JarvisComputer, JarvisMemory, JarvisResearch, JarvisStudio, JarvisVision } from "@/components/assistant/jarvis-places";
import { JarvisSettings } from "@/components/assistant/jarvis-settings";
import { JarvisFull, PLACES, type PanelId, type Places } from "@/components/assistant/jarvis-full";
import { MissionsCard, NextCard, NudgesCard, SystemCard, TasksCard } from "@/components/assistant/jarvis-cards";
import type { ToolName } from "@/lib/assistant/decide";
import type { Point } from "@/lib/assistant/gestures";
import type { AssistantPrefs } from "@/lib/assistant/prefs";
import type { AssistantView } from "@/lib/assistant/skills";
import type { AssistantTier } from "@/lib/assistant/tiers";
import { PALETTES, assistantVars } from "@/lib/assistant/theme";
import { holdCore, type Hold } from "@/lib/assistant/two-hands";

const NAV: { view: AssistantView; Icon: LucideIcon }[] = [
  { view: "home", Icon: Home }, { view: "day", Icon: CalendarDays }, { view: "agents", Icon: Bot }, { view: "computer", Icon: Monitor }, { view: "vision", Icon: Eye },
  { view: "research", Icon: FlaskConical }, { view: "studio", Icon: Palette }, { view: "memory", Icon: BrainIcon }, { view: "settings", Icon: Settings2 },
];

/**
 * THE ASSISTANT, AS ONE APPLICATION (the owner, 2026-12-31, with three
 * pictures and three videos): its own navigation, one conversation under every
 * screen, and a full screen where only the core and the words remain. What it
 * knows and does is use-brain.ts; what each screen draws is the file named
 * after it. The camera's hands are held here, because they work on all of it.
 */
export function JarvisApp({ initialName, initialPrefs, initialView, tools, toolLabels, tier, unlimited, vapidPublicKey }: {
  initialName: string; initialPrefs: AssistantPrefs; initialView: AssistantView; tools: ToolName[]; toolLabels: Record<string, string>; tier: AssistantTier; unlimited: boolean; vapidPublicKey: string | null;
}) {
  const t = useTranslations("dashboard.assistant");
  const [view, setViewNow] = useState<AssistantView>(initialView);
  const [full, setFullNow] = useState(false);
  const setView = useCallback((v: AssistantView) => {
    setViewNow(v);
    // The address follows, so a reload or a saved link opens the same screen.
    window.history.replaceState(null, "", v === "home" ? "/dashboard/assistant" : `/dashboard/assistant?view=${v}`);
  }, []);
  const setFull = useCallback((on: boolean) => {
    setFullNow(on);
    // Fullscreen may be refused (an embedded view, a spoken command is not a
    // press); the core still covers the page, so a refusal changes nothing.
    try {
      const done = on ? document.documentElement.requestFullscreen?.() : document.fullscreenElement ? document.exitFullscreen() : undefined;
      done?.catch?.(() => {});
    } catch { /* no fullscreen here */ }
  }, []);
  const brain = useBrain({ initialName, initialPrefs, tools, toolLabels, tier, unlimited, vapidPublicKey, view, setView, setFull });

  useEffect(() => {
    if (!full) return;
    // The phone's bottom bar would sit over the controls: src/app/globals.css hides it on this.
    document.documentElement.dataset.fullScreenTool = "on";
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    const change = () => { if (!document.fullscreenElement) setFullNow(false); };
    window.addEventListener("keydown", key);
    document.addEventListener("fullscreenchange", change);
    return () => { delete document.documentElement.dataset.fullScreenTool; window.removeEventListener("keydown", key); document.removeEventListener("fullscreenchange", change); };
  }, [full, setFull]);

  // ------------------------------------------------------------ hands
  const eye = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const [pointers, setPointers] = useState<{ p: Point; pinch: boolean }[]>([]);
  const [places, setPlaces] = useState<Places>(PLACES);
  const [cameraShown, setCameraShown] = useState(false);
  const grab = useRef<{ id: PanelId; dx: number; dy: number } | null>(null);
  const hold = useRef<Hold>({ kind: "none" });
  const fullRef = useRef(full);
  fullRef.current = full;
  const placesRef = useRef(places);
  placesRef.current = places;
  const { drive } = brain;
  const under = (p: Point) => document.elementFromPoint(p.x * window.innerWidth, p.y * window.innerHeight);
  const drag = useCallback((p: Point) => {
    const g = grab.current;
    if (g) setPlaces((all) => ({ ...all, [g.id]: { x: Math.min(0.9, Math.max(0, p.x - g.dx)), y: Math.min(0.9, Math.max(0, p.y - g.dy)) } }));
  }, []);
  const take = useCallback((id: PanelId, p: Point) => { const at = placesRef.current[id]; grab.current = { id, dx: p.x - at.x, dy: p.y - at.y }; }, []);
  const hands = useHands({
    hands: (list) => {
      setPointers(list.map((h) => ({ p: h.point, pinch: h.pinch })));
      if (grab.current) { const h = list.find((x) => x.pinch); if (h) drag(h.point); return; }
      // Only a pinch on the core itself turns it; two hands stretch it from anywhere.
      const step = holdCore(hold.current, drive.current.pose, list, (p) => Boolean(under(p)?.closest("[data-core-area], [data-testid=assistant-core]")));
      hold.current = step.hold;
      drive.current.pose = step.pose;
      drive.current.held = step.hold.kind !== "none";
      if (eye.current) eye.current.dataset.coreScale = step.pose.scale.toFixed(2);
    },
    pinch: (p) => {
      const el = under(p);
      const handle = el?.closest<HTMLElement>("[data-panel-handle], [data-panel]");
      const control = el?.closest<HTMLElement>("button, a, input, textarea, select, [role=button]");
      if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) control.focus();
      else if (control) control.click();
      else if (fullRef.current && handle) take((handle.dataset.panelHandle ?? handle.dataset.panel) as PanelId, p);
    },
    release: () => { grab.current = null; },
    palm: () => { void brain.stop(); },
  });
  const { state: handsState, problem: handsProblem, start: handsStart, stop: handsStop } = hands;
  const { setCamera, handsRef } = brain;
  useEffect(() => { setCamera({ state: handsState, problem: handsProblem }); }, [handsState, handsProblem, setCamera]);
  handsRef.current = (open) => { if (!open) handsStop(); else if (eye.current && handsState !== "on") void handsStart(eye.current); };
  const toggleHands = () => handsRef.current(handsState !== "on" && handsState !== "loading");
  const mouseDrag = (id: PanelId, e: React.PointerEvent) => {
    const at = (ev: { clientX: number; clientY: number }): Point => ({ x: ev.clientX / window.innerWidth, y: ev.clientY / window.innerHeight });
    take(id, at(e));
    const move = (ev: PointerEvent) => drag(at(ev));
    const up = () => { grab.current = null; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // The light around the person, over their own camera picture, in full screen.
  const { start: glowStart, stop: glowStop } = usePersonGlow(PALETTES[brain.prefs.accent].main);
  useEffect(() => {
    if (full && cameraShown && handsState === "on" && eye.current && overlay.current) void glowStart(eye.current, overlay.current);
    else glowStop();
    return glowStop;
  }, [full, cameraShown, handsState, glowStart, glowStop]);

  const label: Record<AssistantView, string> = {
    home: t("nav.home"), day: t("nav.day"), agents: t("nav.agents"), computer: t("nav.computer"), vision: t("nav.vision"), research: t("nav.research"), studio: t("nav.studio"), memory: t("nav.memory"), settings: t("nav.settings"),
  };
  const screen = {
    home: <JarvisHome brain={brain} go={setView} />,
    day: <JarvisDay brain={brain} onAgents={() => setView("agents")} />,
    agents: <JarvisAgents brain={brain} />,
    computer: <JarvisComputer brain={brain} />,
    vision: <JarvisVision brain={brain} onHands={toggleHands} />,
    research: <JarvisResearch brain={brain} />,
    studio: <JarvisStudio brain={brain} />,
    memory: <JarvisMemory brain={brain} />,
    settings: <JarvisSettings brain={brain} />,
  }[view];
  // A screen that does not show the conversation has its last words above the field.
  const apart = view !== "home" && view !== "computer" && view !== "vision" && brain.lines.length > 0;
  const unread = brain.day.state?.unread ?? 0;
  const icon = "jv-press flex h-11 w-11 items-center justify-center rounded-item";

  // The same few controls: in the top row on a phone, over the work on a wide screen.
  const controls = (
    <>
      <Link href="/dashboard/activity" aria-label={t("brief.unread", { count: unread })} className={`${icon} relative`}><Bell className="h-5 w-5" aria-hidden="true" />{unread > 0 && <span className="jv-go absolute end-1 top-1 min-w-[18px] rounded-full px-1 text-center text-[10px] leading-[18px]">{unread > 99 ? "99+" : unread}</span>}</Link>
      <button type="button" onClick={() => { if (!brain.muted) brain.silence(); brain.setMuted(!brain.muted); }} aria-label={brain.muted ? t("unmute") : t("mute")} title={brain.muted ? t("unmute") : t("mute")} aria-pressed={brain.muted} data-testid="assistant-mute" className={icon}>{brain.muted ? <VolumeX className="jv-hot h-5 w-5" aria-hidden="true" /> : <Volume2 className="h-5 w-5" aria-hidden="true" />}</button>
      <button type="button" onClick={() => setFull(true)} aria-label={t("full.enter")} title={t("full.enter")} data-testid="assistant-full-enter" className={icon}><Maximize2 className="h-5 w-5" aria-hidden="true" /></button>
      {brain.on && <button type="button" onClick={brain.off} aria-label={t("turnOff")} title={t("turnOff")} data-testid="assistant-off" className={icon}><Power className="h-5 w-5" aria-hidden="true" /></button>}
    </>
  );

  return (
    <div className="jv fixed inset-0 z-[60] flex flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:flex-row md:pb-0" style={assistantVars(brain.prefs.accent) as React.CSSProperties} data-testid="assistant-shell" data-phase={brain.phase} data-view={view} data-full={full}>
      {/* THE NAVIGATION: a column on a wide screen, a strip on a phone. */}
      <nav className="jv-rail flex shrink-0 flex-col md:w-[216px]" aria-label={brain.name}>
        <div className="flex items-center gap-2 px-3 py-2 md:gap-3 md:px-4 md:py-5">
          <Link href="/dashboard/overview" aria-label={t("nav.back")} className={`${icon} jv-soft shrink-0 md:hidden`}><ArrowLeft className="h-5 w-5 rtl:rotate-180" aria-hidden="true" /></Link>
          <div className="relative h-10 w-10 shrink-0 md:h-12 md:w-12"><CoreView drive={brain.drive} phase={brain.phase} prefs={{ ...brain.prefs, core: brain.prefs.core === "neural" ? "reactor" : brain.prefs.core }} still /></div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-bold leading-tight" data-testid="assistant-called">{brain.name}</p>
            <p className="jv-soft flex items-center gap-1.5 text-xs"><span className="jv-dot" data-level={brain.on ? "ok" : "off"} aria-hidden="true" />{brain.on ? t("online") : t("offlineState")}</p>
          </div>
          <div className="flex shrink-0 md:hidden">{controls}</div>
        </div>
        <ul className="flex gap-1 overflow-x-auto px-3 pb-2 md:flex-1 md:flex-col md:overflow-y-auto md:pb-3">
          {NAV.map(({ view: v, Icon }) => (
            <li key={v} className="shrink-0"><button type="button" onClick={() => setView(v)} aria-current={view === v ? "page" : undefined} data-testid={`assistant-nav-${v}`} className={`jv-press flex min-h-[44px] w-full items-center gap-3 whitespace-nowrap rounded-item px-3 text-sm ${view === v ? "jv-on font-semibold" : ""}`}><Icon className={`h-[18px] w-[18px] ${view === v ? "jv-main" : "jv-soft"}`} aria-hidden="true" />{label[v]}</button></li>
          ))}
        </ul>
        <Link href="/dashboard/overview" className="jv-soft jv-press hidden min-h-[52px] items-center gap-2.5 px-5 text-[13px] md:flex"><ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />{t("nav.back")}</Link>
      </nav>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="hidden items-center justify-end gap-1 px-6 pt-3 md:flex">{controls}</header>
        <div className="flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 md:px-6" key={view}>{screen}</div>
            <div className="shrink-0 px-4 pb-4 pt-1 md:px-6">{apart && <LastWords brain={brain} onOpen={() => setView("home")} />}<Composer brain={brain} /></div>
          </div>
          {view === "home" && (
            <aside className="hidden w-[330px] shrink-0 space-y-4 overflow-y-auto py-3 pe-6 xl:block" data-testid="assistant-side">
              <NudgesCard brain={brain} />
              <SystemCard brain={brain} /><TasksCard brain={brain} /><MissionsCard brain={brain} onAgents={() => setView("agents")} /><NextCard brain={brain} />
            </aside>
          )}
        </div>
      </div>

      {full && <JarvisFull brain={brain} places={places} onDrag={mouseDrag} onExit={() => setFull(false)} onHands={toggleHands} cameraShown={cameraShown} setCameraShown={setCameraShown} overlay={overlay} />}
      {/* The hands' own camera picture, and where each hand points. */}
      <video ref={eye} muted playsInline data-hands-eye className={`pointer-events-none fixed bottom-28 end-6 z-30 w-40 -scale-x-100 rounded-card md:w-48 ${handsState === "on" && !(full && cameraShown) ? "opacity-80" : "opacity-0"}`} />
      {pointers.map((x, i) => <span key={i} className={`pointer-events-none fixed z-40 -ms-3.5 -mt-3.5 h-7 w-7 rounded-full ${x.pinch ? "jv-go" : "jv-on"}`} style={{ left: `${x.p.x * 100}%`, top: `${x.p.y * 100}%` }} data-testid="assistant-pointer" data-pinch={x.pinch} aria-hidden="true" />)}
    </div>
  );
}
