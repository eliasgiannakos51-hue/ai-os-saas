"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Held, PointerFilter, readHand, type HandReading, type Point } from "@/lib/assistant/gestures";

/**
 * BOTH HANDS, READ FROM THE CAMERA, IN THE BROWSER.
 *
 * MediaPipe's hand landmarker (Apache-2.0, Google) runs on this device, and
 * every camera picture stays here — nothing of it is sent to IONEXA or anyone
 * else. lib/assistant/gestures.ts turns each hand's 21 points into the
 * pointer, the pinch and the open palm.
 *
 * FROM OUR OWN DOMAIN SINCE 2026-12-31: the runtime from the npm package
 * (scripts/copy-vision-wasm.mjs) and the model from public/models. Until then
 * both came from two outside sites at the moment of the press, and a blocker,
 * a company network or a slow line made «Χέρια» fail with no reason given.
 *
 * WHAT STOPPED IT IS SAID: the camera refused, no camera, or the tracker. The
 * graphics card is tried first and the processor second, because some
 * browsers offer the first and then cannot use it.
 *
 * The camera opens only when the person asks, and closes when they ask again,
 * leave the page, or the tab is hidden.
 */

const RUNTIME = "/vendor/mediapipe";
const MODEL = "/models/hand-landmarker.task";
/** How long an open palm is held before it stops everything. */
const PALM_MS = 600;

type Landmarker = { detectForVideo: (v: HTMLVideoElement, t: number) => { landmarks: Point[][] }; close: () => void };

export type HandsState = "off" | "loading" | "on" | "failed";
export type HandsProblem = "denied" | "noCamera" | "busy" | "tracker";

async function openTracker(): Promise<Landmarker> {
  const { FilesetResolver, HandLandmarker } = await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks(RUNTIME);
  const make = (delegate: "GPU" | "CPU") =>
    HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", numHands: 2 }) as unknown as Promise<Landmarker>;
  return make("GPU").catch(() => make("CPU"));
}

export function useHands(on: {
  /** Every camera frame: the hands in it, the pointer already smoothed. */
  hands: (list: HandReading[]) => void;
  pinch: (p: Point) => void;
  release: () => void;
  palm: () => void;
}) {
  const [state, setState] = useState<HandsState>("off");
  const [problem, setProblem] = useState<HandsProblem | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<Landmarker | null>(null);
  const rafRef = useRef(0);
  const runRef = useRef(0);
  const onRef = useRef(on);
  onRef.current = on;

  const stop = useCallback(() => {
    runRef.current += 1;
    cancelAnimationFrame(rafRef.current);
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    try { trackerRef.current?.close(); } catch { /* already gone */ }
    trackerRef.current = null;
    onRef.current.hands([]);
    setState("off");
  }, []);

  const start = useCallback(async (video: HTMLVideoElement): Promise<HandsProblem | null> => {
    stop();
    const run = runRef.current;
    const gone = () => runRef.current !== run;
    const fail = (why: HandsProblem) => { if (!gone()) { stop(); setProblem(why); setState("failed"); } return why; };
    setProblem(null);
    setState("loading");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" }, audio: false });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      return fail(name === "NotAllowedError" ? "denied" : name === "NotReadableError" ? "busy" : "noCamera");
    }
    if (gone()) { for (const t of stream.getTracks()) t.stop(); return null; }
    streamRef.current = stream;
    try {
      video.srcObject = stream;
      await video.play();
      const tracker = await openTracker();
      if (gone()) { tracker.close(); return null; }
      trackerRef.current = tracker;
    } catch {
      return fail("tracker");
    }
    setState("on");
    const filters = [new PointerFilter(), new PointerFilter()];
    const palm = new Held(PALM_MS);
    const was = [false, false];
    let holding = false;
    let lastVideoTime = -1;
    let misses = 0;
    const loop = () => {
      rafRef.current = requestAnimationFrame(loop);
      const tracker = trackerRef.current;
      if (!tracker || video.readyState < 2 || video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;
      const now = performance.now();
      let found: Point[][] = [];
      try { found = tracker.detectForVideo(video, now).landmarks ?? []; misses = 0; }
      catch { if (++misses > 30) fail("tracker"); return; }
      // Left to right on the screen, so the same hand keeps the same filter.
      const list = found.map((lm) => ({ lm, x: lm[0]?.x ?? 0 })).sort((a, b) => b.x - a.x)
        .map(({ lm }, i) => readHand(lm, was[i]))
        .filter((h): h is HandReading => h !== null).slice(0, 2)
        .map((h, i) => ({ ...h, point: filters[i].next(h.point) }));
      for (let i = 0; i < 2; i++) { was[i] = list[i]?.pinch ?? false; if (!list[i]) filters[i].reset(); }
      onRef.current.hands(list);
      const first = list.find((h) => h.pinch);
      if (first && !holding) { holding = true; onRef.current.pinch(first.point); }
      else if (!first && holding) { holding = false; onRef.current.release(); }
      if (palm.step(list.length === 1 && list[0].openPalm, now)) onRef.current.palm();
    };
    rafRef.current = requestAnimationFrame(loop);
    return null;
  }, [stop]);

  useEffect(() => {
    const hidden = () => { if (document.hidden && streamRef.current) stop(); };
    document.addEventListener("visibilitychange", hidden);
    return () => { document.removeEventListener("visibilitychange", hidden); stop(); };
  }, [stop]);

  return { state, problem, start, stop };
}
