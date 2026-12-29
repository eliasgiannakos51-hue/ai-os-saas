"use client";

import { useEffect, useRef } from "react";
import { NeuralOrb } from "@/lib/assistant/orb/neural-orb";
import { OrbParams, resolveOrbState, type HudPhase, type Effort } from "@/lib/assistant/orb/orb-states";

/** IONEXA's blue; the orb (ported red, lib/assistant/orb/neural-orb.ts) is tinted to it. */
const ACCENT = "#38bdf8";

export type OrbDrive = {
  phase: HudPhase;
  /** a tool or a computer job is running */
  working: boolean;
  effort: Effort;
  /** 0..1: the person's voice while listening, the assistant's while speaking */
  level: number;
  wakeAt: number;
  doneAt: number;
  errorAt: number;
};

/**
 * THE ASSISTANT'S ORB on a square canvas. WebGL2 draws the neural orb; a
 * browser without it gets a soft glowing disc in the same colour, which
 * still breathes with the phase, so the page never shows an empty square.
 */
export function OrbCanvas({ drive }: { drive: React.MutableRefObject<OrbDrive> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fallbackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const orb = NeuralOrb.create(canvas, window.innerWidth < 640 ? 48000 : 96000);
    if (!orb && fallbackRef.current) fallbackRef.current.hidden = false;
    const params = new OrbParams();
    let raf = 0;
    let last = 0;
    let since = 0;
    let lastState = "";
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const size = () => {
      const box = canvas.parentElement?.getBoundingClientRect();
      const css = Math.max(120, Math.min(box?.width ?? 300, box?.height ?? 300));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.style.width = canvas.style.height = `${css}px`;
      canvas.width = canvas.height = Math.round(css * dpr);
    };
    size();
    const observer = new ResizeObserver(size);
    if (canvas.parentElement) observer.observe(canvas.parentElement);

    const frame = (ms: number) => {
      raf = requestAnimationFrame(frame);
      const t = (reduced ? 0.3 : 1) * ms / 1000;
      const dt = last ? (ms - last) / 1000 : 0;
      last = ms;
      const d = drive.current;
      const now = performance.now();
      const state = resolveOrbState({ now, phase: d.phase, effort: d.effort, tools: d.working ? 1 : 0, wakeAt: d.wakeAt, doneAt: d.doneAt, errorAt: d.errorAt });
      if (state !== lastState) { lastState = state; since = t; }
      const p = params.step(state, dt);
      if (orb) {
        orb.render({
          t, dt, params: p, stateAge: t - since,
          amp: d.phase === "speaking" ? d.level : 0,
          listen: d.phase === "listening" ? d.level : 0,
          sinceWake: d.wakeAt ? (now - d.wakeAt) / 1000 : Infinity,
          sinceDone: d.doneAt ? (now - d.doneAt) / 1000 : Infinity,
          accent: ACCENT,
        });
      } else if (fallbackRef.current) {
        const scale = 1 + 0.04 * Math.sin(t * 1.6) + 0.12 * d.level;
        fallbackRef.current.style.transform = `scale(${scale.toFixed(3)})`;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      orb?.dispose();
    };
  }, [drive]);

  return (
    <div className="relative flex h-full w-full items-center justify-center" aria-hidden="true">
      <canvas ref={canvasRef} data-testid="assistant-orb" className="block" />
      <div
        ref={fallbackRef}
        hidden
        className="absolute h-1/2 w-1/2 rounded-full"
        style={{ backgroundColor: ACCENT, opacity: 0.55 }}
      />
    </div>
  );
}
