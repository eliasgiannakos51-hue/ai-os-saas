"use client";

import type { ReactNode } from "react";
import { Expand, Hand, Mic, MicOff, Send, Square } from "lucide-react";
import { type OrbDrive } from "@/components/assistant/orb-canvas";
import { JarvisCore } from "@/components/assistant/jarvis-core";

type Line = { id: number; who: "you" | "assistant"; text: string };
type Pending = { command: { kind: string; args: unknown }; steps: string[]; device: { id: string; label: string } };
type Job = { id: string; status: string } | null;
type T = (key: string, vars?: Record<string, string | number>) => string;

/**
 * THE FULL-SCREEN «Iron Man mode» (the owner, 2026-12-29): a black canvas,
 * the orb in the middle, and panels floating around it that the hand grabs
 * and moves (components/assistant/assistant-shell.tsx holds the grab and
 * the camera behind this). The brain is the shell's; this only draws.
 *
 * Panels sit at a fractional top-left on a wide screen, draggable; on a
 * narrow one nothing overlaps: the clock and the credits side by side on
 * top, the core in the space between, the state and the answer below it
 * (2026-12-31: stacked over the core, they covered it).
 */
function Panel({
  id, title, children, panels, wide, onDrag,
}: {
  id: string; title: string; children: ReactNode;
  panels: Record<string, { x: number; y: number }>; wide: boolean;
  onDrag: (id: string, e: React.PointerEvent) => void;
}) {
  const pos = panels[id];
  return (
    <section
      data-panel-handle={id}
      onPointerDown={wide ? (e) => onDrag(id, e) : undefined}
      className={`rounded-card bg-panel/85 p-3 ring-1 ring-border ${wide ? "absolute w-56 cursor-grab touch-none" : "w-full"}`}
      style={wide ? { left: `${pos.x * 100}vw`, top: `${pos.y * 100}vh` } : undefined}
    >
      <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted">{title}</p>
      {children}
    </section>
  );
}

export function ImmersiveHud({
  t, name, now, locale, wide, credits, panels, status, interim, lines, pending, job, phase,
  listeningNow, handsOn, drive, onDrag, onTalk, onStop, onHands, onConfirm, onExit, onSubmit,
}: {
  t: T; name: string; now: Date; locale: string; wide: boolean; credits: number | null;
  panels: Record<string, { x: number; y: number }>; status: string; interim: string;
  lines: Line[]; pending: Pending | null; job: Job; phase: string;
  listeningNow: boolean; handsOn: boolean; drive: React.MutableRefObject<OrbDrive>;
  onDrag: (id: string, e: React.PointerEvent) => void;
  onTalk: () => void; onStop: () => void; onHands: () => void; onConfirm: () => void; onExit: () => void;
  onSubmit: (v: string) => void;
}) {
  const lastAnswer = [...lines].reverse().find((l) => l.who === "assistant");
  const jobText = job
    ? job.status === "approve" ? t("computer.approve") : job.status === "running" ? t("computer.running") : job.status === "notPicked" ? t("computer.notPicked") : t("computer.waiting")
    : null;

  const topPanels = (
    <>
      <Panel id="clock" title={name} panels={panels} wide={wide} onDrag={onDrag}>
        <p className="text-2xl font-semibold tabular-nums text-foreground">{now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</p>
        <p className="text-xs text-muted">{now.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })}</p>
      </Panel>
      <Panel id="credits" title={t("immersive.panels.credits")} panels={panels} wide={wide} onDrag={onDrag}>
        <p className="text-2xl font-semibold tabular-nums text-foreground">{credits === null ? "—" : credits.toLocaleString(locale)}</p>
      </Panel>
    </>
  );
  const livePanels = (
    <>
      <Panel id="now" title={t("immersive.panels.now")} panels={panels} wide={wide} onDrag={onDrag}>
        <p className="text-sm text-foreground" data-testid="immersive-status">{interim ? `“${interim}”` : status}</p>
        {pending && (
          <div className="mt-2 space-y-1">
            <ol className="list-decimal ps-4 text-xs text-muted">{pending.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
            <button type="button" onClick={onConfirm} data-testid="immersive-confirm" className="rounded-item bg-panel-hover px-3 py-1 text-xs font-medium text-foreground ring-1 ring-foreground">{t("computer.send")}</button>
          </div>
        )}
        {jobText && <p className="mt-1 text-xs text-muted">{jobText}</p>}
      </Panel>
      <Panel id="result" title={t("immersive.panels.result")} panels={panels} wide={wide} onDrag={onDrag}>
        <p className="line-clamp-6 text-sm text-foreground">{lastAnswer?.text ?? t("emptyHistory")}</p>
      </Panel>
    </>
  );

  return (
    <div className="fixed inset-0 z-[70] flex flex-col" data-testid="assistant-hud" data-phase={phase}>
      {/* THE JARVIS CORE, centred and large; on a phone, between the panels. */}
      {wide ? (
        <>
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-[62vmin] w-[62vmin] -translate-x-1/2 -translate-y-1/2">
            <JarvisCore drive={drive} />
          </div>
          {topPanels}
          {livePanels}
        </>
      ) : (
        <>
          <div className="z-10 grid grid-cols-2 gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))]">{topPanels}</div>
          <div className="pointer-events-none relative mx-4 my-3 min-h-[180px] flex-1" data-testid="immersive-core">
            <JarvisCore drive={drive} />
          </div>
          <div className="z-10 max-h-[32dvh] space-y-2 overflow-y-auto px-4 py-0.5">{livePanels}</div>
        </>
      )}

      {/* THE CONTROLS, along the bottom. */}
      <div className="z-10 mt-auto flex flex-col items-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {wide && <p className="text-center text-xs text-muted">{t("immersive.hint")}</p>}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={onTalk} data-testid="immersive-talk" aria-pressed={listeningNow} className={`flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium ring-1 ${listeningNow ? "bg-panel-hover text-foreground ring-foreground" : "bg-panel text-foreground ring-border"}`}>
            {listeningNow ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
            {listeningNow ? t("stopTalk") : t("talk")}
          </button>
          <button type="button" onClick={onStop} data-testid="immersive-stop" className="flex items-center gap-2 rounded-full bg-panel px-4 py-2.5 text-sm text-foreground ring-1 ring-border">
            <Square className="h-3.5 w-3.5" aria-hidden="true" />{t("stop")}
          </button>
          <button type="button" onClick={onHands} aria-pressed={handsOn} className={`flex items-center gap-2 rounded-full px-4 py-2.5 text-sm ring-1 ${handsOn ? "bg-panel-hover text-foreground ring-foreground" : "bg-panel text-muted ring-border"}`}>
            <Hand className="h-4 w-4" aria-hidden="true" />{handsOn ? t("handsOn") : t("hands")}
          </button>
          <button type="button" onClick={onExit} data-testid="immersive-exit" className="flex items-center gap-2 rounded-full bg-panel px-4 py-2.5 text-sm text-muted ring-1 ring-border">
            <Expand className="h-4 w-4" aria-hidden="true" />{t("immersive.exit")}
          </button>
        </div>
        <form
          onSubmit={(e) => { e.preventDefault(); const input = e.currentTarget.elements.namedItem("say") as HTMLInputElement; const v = input.value; input.value = ""; onSubmit(v); }}
          className="flex w-full max-w-lg gap-2"
        >
          <input name="say" placeholder={t("typePlaceholder")} data-testid="immersive-input" className="min-w-0 flex-1 rounded-full bg-input px-4 py-2 text-sm" />
          <button type="submit" aria-label={t("send")} className="rounded-full bg-panel-hover p-2.5 text-foreground ring-1 ring-border">
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
