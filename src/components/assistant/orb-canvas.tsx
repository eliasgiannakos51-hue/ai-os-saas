"use client";

import { useEffect, useRef } from "react";
import { NeuralOrb } from "@/lib/assistant/orb/neural-orb";
import { OrbParams, resolveOrbState, type HudPhase } from "@/lib/assistant/orb/orb-states";
import type { Drive } from "@/components/assistant/use-brain";

/**
 * THE ASSISTANT'S "NEURAL" CORE on a square canvas. WebGL2 draws the neural
 * orb (ported red, lib/assistant/orb/neural-orb.ts, and tinted to the person's
 * accent); a browser without it gets a soft glowing disc in the same colour,
 * which still breathes with the phase, so the page never shows an empty square.
 */
export function OrbCanvas({ drive, phase, working, accent, still }: { drive: React.MutableRefObject<Drive>; phase: HudPhase; working: boolean; accent: string; still: boolean }) {
  const now = useRef({ phase, working, accent, still });
  now.current = { phase, working, accent, still };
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
      const at = performance.now();
      const { phase: p0, working: w0, accent: a0, still: s0 } = now.current;
      const grown = `scale(${(s0 ? 1 : d.pose.scale).toFixed(3)}) rotate(${(d.pose.yaw * 20).toFixed(1)}deg)`;
      const state = resolveOrbState({ now: at, phase: p0, effort: "normal", tools: w0 ? 1 : 0, wakeAt: d.wakeAt, doneAt: d.doneAt, errorAt: d.errorAt });
      if (state !== lastState) { lastState = state; since = t; }
      const p = params.step(state, dt);
      if (orb) {
        orb.render({
          t, dt, params: p, stateAge: t - since,
          amp: p0 === "speaking" ? d.level : 0,
          listen: p0 === "listening" ? d.level : 0,
          sinceWake: (at - d.wakeAt) / 1000,
          sinceDone: (at - d.doneAt) / 1000,
          accent: a0,
        });
        canvas.style.transform = grown;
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
        style={{ backgroundColor: accent, opacity: 0.55 }}
      />
    </div>
  );
}
