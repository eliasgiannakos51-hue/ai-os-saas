"use client";

import { useCallback, useRef, useState } from "react";

/**
 * THE HOLOGRAPHIC PERSON — a glowing outline around whoever is on camera, the
 * look from the owner's reel (2026-12-30). It reads the same camera the hands
 * use, runs MediaPipe's selfie segmentation to tell the person from the
 * background, and paints a blurred accent-coloured edge on an overlay canvas
 * in front of the dimmed camera.
 *
 * SAME SOURCE AS THE HAND TRACKER (use-hands.ts): the library and model come
 * from the pinned MediaPipe CDN at run time, never bundled; the version and
 * the Apache-2.0 credit are in THIRD-PARTY-NOTICES.md. Everything here fails
 * SOFT — if the model will not load, or a frame cannot be read, the glow just
 * does not draw, and the camera and the hands carry on untouched.
 */

const VERSION = "0.10.14";
const LIB_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/vision_bundle.mjs`;
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

/** The segmenter runs at this many frames a second, not every frame — one ML
 *  model already runs for the hands, and the glow does not need 60 fps. */
const FPS = 12;

type Mask = { getAsFloat32Array?: () => Float32Array; getAsUint8Array?: () => Uint8Array; width: number; height: number; close?: () => void };
type SegResult = { confidenceMasks?: Mask[]; categoryMask?: Mask; close?: () => void };
type Segmenter = { segmentForVideo: (v: HTMLVideoElement, ts: number, cb: (r: SegResult) => void) => void; close: () => void };
type VisionLib = {
  FilesetResolver: { forVisionTasks: (url: string) => Promise<unknown> };
  ImageSegmenter: { createFromOptions: (fileset: unknown, o: Record<string, unknown>) => Promise<Segmenter> };
};
const importFromUrl = new Function("url", "return import(url)") as (url: string) => Promise<VisionLib>;

export type GlowState = "off" | "loading" | "on";

export function usePersonGlow(accent: string) {
  const [state, setState] = useState<GlowState>("off");
  const segRef = useRef<Segmenter | null>(null);
  const rafRef = useRef(0);
  const runningRef = useRef(false);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const stop = useCallback(() => {
    runningRef.current = false;
    cancelAnimationFrame(rafRef.current);
    try { segRef.current?.close(); } catch { /* already gone */ }
    segRef.current = null;
    setState("off");
  }, []);

  const start = useCallback(async (video: HTMLVideoElement, overlay: HTMLCanvasElement) => {
    if (runningRef.current) return;
    runningRef.current = true;
    setState("loading");
    try {
      const lib = await importFromUrl(LIB_URL);
      const fileset = await lib.FilesetResolver.forVisionTasks(WASM_URL);
      segRef.current = await lib.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    } catch {
      runningRef.current = false;
      setState("off"); // soft fail — no glow, camera untouched
      return;
    }
    if (!runningRef.current) { try { segRef.current?.close(); } catch { /* */ } segRef.current = null; return; }
    setState("on");

    let last = 0;
    const loop = (ms: number) => {
      if (!runningRef.current) return;
      rafRef.current = requestAnimationFrame(loop);
      if (ms - last < 1000 / FPS) return;
      last = ms;
      const seg = segRef.current;
      if (!seg || video.readyState < 2 || !video.videoWidth) return;
      try {
        seg.segmentForVideo(video, ms, (res) => {
          try { paint(res, overlay, video, accent, maskCanvasRef); } finally { try { res.close?.(); } catch { /* */ } }
        });
      } catch { /* a dropped frame is fine */ }
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [accent]);

  return { state, start, stop };
}

/** Draw the glowing edge from a segmentation result onto the overlay canvas. */
function paint(res: SegResult, overlay: HTMLCanvasElement, video: HTMLVideoElement, accent: string, scratchRef: { current: HTMLCanvasElement | null }) {
  const mask = res.confidenceMasks?.[0] ?? res.categoryMask;
  if (!mask) return;
  const mw = mask.width, mh = mask.height;
  const data = mask.getAsFloat32Array ? mask.getAsFloat32Array() : mask.getAsUint8Array?.();
  if (!data || !mw || !mh) return;
  // selfie_segmenter: float 0..1 (person probability) or 0/255 as bytes.
  const isFloat = mask.getAsFloat32Array != null;
  const threshold = isFloat ? 0.5 : 128;

  if (!scratchRef.current) scratchRef.current = document.createElement("canvas");
  const sc = scratchRef.current;
  if (sc.width !== mw || sc.height !== mh) { sc.width = mw; sc.height = mh; }
  const sctx = sc.getContext("2d");
  if (!sctx) return;
  // Build an accent-coloured silhouette: alpha = person, RGB painted accent.
  const img = sctx.createImageData(mw, mh);
  for (let i = 0; i < mw * mh; i++) img.data[i * 4 + 3] = (data[i] as number) >= threshold ? 255 : 0;
  sctx.globalCompositeOperation = "source-over";
  sctx.putImageData(img, 0, 0);
  sctx.globalCompositeOperation = "source-in";
  sctx.fillStyle = accent;
  sctx.fillRect(0, 0, mw, mh);
  sctx.globalCompositeOperation = "source-over";

  const octx = overlay.getContext("2d");
  if (!octx) return;
  if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
    overlay.width = video.videoWidth; overlay.height = video.videoHeight;
  }
  const w = overlay.width, h = overlay.height;
  octx.save();
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, w, h);
  // The camera is mirrored (-scale-x-100), so mirror the glow to match.
  octx.translate(w, 0); octx.scale(-1, 1);
  octx.globalCompositeOperation = "lighter";
  // The halo — the silhouette blurred wide, so it reads as a glowing edge.
  octx.globalAlpha = 0.6;
  octx.filter = `blur(${Math.max(2, Math.round(h / 60))}px)`;
  octx.drawImage(sc, 0, 0, w, h);
  // A fainter sharp fill inside, so the body glows, not just the rim.
  octx.filter = "none";
  octx.globalAlpha = 0.22;
  octx.drawImage(sc, 0, 0, w, h);
  octx.restore();
}
