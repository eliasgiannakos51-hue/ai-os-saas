"use client";

import { useEffect, useRef, useState } from "react";
import { drawJarvisHud, turnRings } from "@/lib/assistant/hud/jarvis-hud";
import { OrbCanvas, type OrbDrive } from "@/components/assistant/orb-canvas";

/**
 * THE JARVIS CORE on the page: the Iron-Man HUD (lib/assistant/hud/jarvis-hud.ts)
 * drawn on a square canvas, with the neural orb as its heart in the middle.
 * The square fits the space it is given, on a phone and on a wide screen, and
 * both layers read the same drive — phase, voice level, work — so the rings,
 * the voice bars and the orb move together.
 */
export function JarvisCore({ drive }: { drive: React.MutableRefObject<OrbDrive> }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [side, setSide] = useState(0);

  // The largest square that fits.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => {
      const r = box.getBoundingClientRect();
      setSide(Math.max(160, Math.floor(Math.min(r.width, r.height))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // The HUD's own frame loop.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !side) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(side * dpr);
    canvas.width = canvas.height = px;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = 0;
    let ring = { rot: 0, speed: 0 };
    const frame = (ms: number) => {
      raf = requestAnimationFrame(frame);
      const d = drive.current;
      const now = performance.now();
      ring = turnRings(ring, d.phase, d.working, last ? ((reduced ? 0.25 : 1) * (ms - last)) / 1000 : 0);
      last = ms;
      drawJarvisHud(ctx, px, {
        rot: ring.rot,
        t: ((reduced ? 0.25 : 1) * ms) / 1000,
        phase: d.phase,
        level: d.level,
        working: d.working,
        sinceWake: d.wakeAt ? (now - d.wakeAt) / 1000 : Infinity,
        sinceDone: d.doneAt ? (now - d.doneAt) / 1000 : Infinity,
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [side, drive]);

  return (
    <div ref={boxRef} className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
      {side > 0 && (
        <div className="relative" style={{ width: side, height: side }}>
          <canvas ref={canvasRef} data-testid="assistant-hud-core" className="absolute inset-0 h-full w-full" />
          <div className="absolute inset-[13%]">
            <OrbCanvas drive={drive} />
          </div>
        </div>
      )}
    </div>
  );
}
