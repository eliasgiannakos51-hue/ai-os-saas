"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Held, PointerFilter, readHand, type Point } from "@/lib/assistant/gestures";

/**
 * ONE HAND, READ FROM THE CAMERA, IN THE BROWSER.
 *
 * MediaPipe's hand landmarker (Apache-2.0, Google) runs on this device: the
 * library and its model are fetched once from public CDNs, and every
 * camera picture stays here — nothing of it is sent to IONEXA or anyone
 * else. lib/assistant/gestures.ts turns its 21 points into the pointer,
 * the pinch and the open palm.
 *
 * The camera opens only when the person presses «Χέρια», and closes when
 * they press it again, leave the page, or the tab is hidden.
 */

const VERSION = "0.10.14";
const LIB_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/vision_bundle.mjs`;
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
/** How long an open palm is held before it stops everything. */
const PALM_MS = 450;

type Landmarker = { detectForVideo: (v: HTMLVideoElement, t: number) => { landmarks: Point[][] }; close: () => void };
type VisionLib = {
  FilesetResolver: { forVisionTasks: (url: string) => Promise<unknown> };
  HandLandmarker: { createFromOptions: (fileset: unknown, o: Record<string, unknown>) => Promise<Landmarker> };
};

// Loaded at run time from the CDN, never bundled: kept out of the bundler's sight.
const importFromUrl = new Function("url", "return import(url)") as (url: string) => Promise<VisionLib>;

export type HandsState = "off" | "loading" | "on" | "failed";

export function useHands(on: { point: (p: Point | null) => void; pinch: (p: Point) => void; release: () => void; palm: () => void }) {
  const [state, setState] = useState<HandsState>("off");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<Landmarker | null>(null);
  const rafRef = useRef(0);
  const onRef = useRef(on);
  onRef.current = on;

  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    onRef.current.point(null);
    setState("off");
  }, []);

  const start = useCallback(async (video: HTMLVideoElement) => {
    setState("loading");
    videoRef.current = video;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" }, audio: false });
      streamRef.current = stream;
      video.srcObject = stream;
      await video.play();
      const lib = await importFromUrl(LIB_URL);
      const fileset = await lib.FilesetResolver.forVisionTasks(WASM_URL);
      landmarkerRef.current = await lib.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numHands: 1,
      });
    } catch {
      stop();
      setState("failed");
      return;
    }
    setState("on");
    const filter = new PointerFilter();
    const palm = new Held(PALM_MS);
    let pinching = false;
    let lastVideoTime = -1;
    const loop = () => {
      rafRef.current = requestAnimationFrame(loop);
      const lm = landmarkerRef.current;
      if (!lm || video.readyState < 2 || video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;
      const hand = readHand(lm.detectForVideo(video, performance.now()).landmarks?.[0], pinching);
      if (!hand) {
        if (pinching) { pinching = false; onRef.current.release(); }
        filter.reset();
        palm.step(false, performance.now());
        onRef.current.point(null);
        return;
      }
      const p = filter.next(hand.point);
      onRef.current.point(p);
      if (hand.pinch && !pinching) { pinching = true; onRef.current.pinch(p); }
      else if (!hand.pinch && pinching) { pinching = false; onRef.current.release(); }
      if (palm.step(hand.openPalm, performance.now())) onRef.current.palm();
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [stop]);

  useEffect(() => {
    const hidden = () => { if (document.hidden && streamRef.current) stop(); };
    document.addEventListener("visibilitychange", hidden);
    return () => { document.removeEventListener("visibilitychange", hidden); stop(); };
  }, [stop]);

  return { state, start, stop };
}
