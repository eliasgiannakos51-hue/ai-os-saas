"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MOST, SMALL, TICK_MS, Watcher, grey } from "@/lib/assistant/watch";
import type { useSight } from "@/components/assistant/use-sight";

/**
 * KEEPS LOOKING while the screen or the camera is open. The comparing happens
 * here, on a 48 by 27 copy that never leaves the page; `onChange` is called
 * only when lib/assistant/watch.ts says something changed and settled, and
 * the caller sends that one picture. Closing the picture ends the watch.
 */
export type Watch = { goal: string; looks: number };

export function useWatch(sight: ReturnType<typeof useSight>, onChange: (goal: string, left: number) => void, busy: () => boolean) {
  const [watch, setWatch] = useState<Watch | null>(null);
  const callRef = useRef(onChange);
  callRef.current = onChange;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const goal = watch?.goal ?? null;
  const { open, frame } = sight;

  useEffect(() => {
    if (goal === null) return;
    if (!open) { setWatch(null); return; }
    const watcher = new Watcher();
    const canvas = document.createElement("canvas");
    canvas.width = SMALL.w;
    canvas.height = SMALL.h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const id = window.setInterval(() => {
      const v = frame();
      // While it is answering, a change waits: it is still a change afterwards.
      if (!v || !ctx || busyRef.current()) return;
      ctx.drawImage(v, 0, 0, SMALL.w, SMALL.h);
      if (!watcher.see(grey(ctx.getImageData(0, 0, SMALL.w, SMALL.h).data), performance.now())) return;
      setWatch(watcher.over ? null : { goal, looks: watcher.looks });
      callRef.current(goal, MOST - watcher.looks);
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [goal, open, frame]);

  const begin = useCallback((what: string) => setWatch({ goal: what, looks: 0 }), []);
  const end = useCallback(() => setWatch(null), []);
  return { watch, begin, end };
}
