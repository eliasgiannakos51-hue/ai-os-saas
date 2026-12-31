"use client";

import { useEffect, useRef } from "react";
import { CoreArt, type CorePhase } from "@/lib/assistant/core/core-art";
import { PALETTES } from "@/lib/assistant/theme";
import type { AssistantPrefs } from "@/lib/assistant/prefs";
import type { Drive, Phase } from "@/components/assistant/use-brain";
import { OrbCanvas } from "@/components/assistant/orb-canvas";

const SHOWN: Record<Phase, CorePhase> = { off: "idle", idle: "idle", sleeping: "idle", listening: "listening", thinking: "thinking", working: "thinking", speaking: "speaking" };

/**
 * THE CORE ON THE PAGE, filling the box it is given: small beside a
 * conversation, large on the first screen, the whole display in full screen.
 * It reads one drive (use-brain.ts), so every place it appears moves alike.
 */
export function CoreView({ drive, phase, prefs, still = false, lift = 0 }: { drive: React.MutableRefObject<Drive>; phase: Phase; prefs: AssistantPrefs; /** keeps its own size whatever the hands do */ still?: boolean; /** how far above the middle it floats, as a share of the height */ lift?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ phase, still });
  now.current = { phase, still };
  const { core, accent } = prefs;

  useEffect(() => {
    const el = canvas.current, frame = box.current;
    const ctx = el?.getContext("2d");
    if (!el || !frame || !ctx || core === "neural") return;
    const art = new CoreArt(core, window.innerWidth < 700);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.5 : 2);
      el.width = Math.max(1, Math.round(frame.clientWidth * dpr));
      el.height = Math.max(1, Math.round(frame.clientHeight * dpr));
    };
    size();
    const watch = new ResizeObserver(size);
    watch.observe(frame);
    let raf = 0;
    let last = 0;
    const draw = (ms: number) => {
      raf = requestAnimationFrame(draw);
      if (document.hidden) { last = ms; return; }
      const d = drive.current, at = performance.now(), { phase: p, still: fixed } = now.current;
      art.draw(ctx, el.width, el.height, {
        dt: ((reduced ? 0.2 : 1) * (last ? ms - last : 16)) / 1000, phase: SHOWN[p], level: d.level, working: p === "working",
        pose: fixed ? { ...d.pose, scale: 1 } : d.pose, held: d.held,
        sinceWake: (at - d.wakeAt) / 1000, sinceDone: (at - d.doneAt) / 1000, sinceError: (at - d.errorAt) / 1000,
      }, PALETTES[accent], lift);
      last = ms;
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); };
  }, [accent, core, drive, lift]);

  return (
    <div ref={box} className="absolute inset-0" aria-hidden="true" data-testid="assistant-core" data-core={core}>
      {core === "neural" ? <OrbCanvas drive={drive} phase={SHOWN[phase]} working={phase === "working"} accent={PALETTES[accent].main} still={still} /> : <canvas ref={canvas} className="absolute inset-0 h-full w-full" />}
    </div>
  );
}
