import { ASPECTS, boardSeconds, elementState, sceneAt, type Storyboard, type VideoAspect, type VideoElement } from "@/lib/video/storyboard";
import { SAMPLE_RATE, renderScore } from "@/lib/audio/render";

/**
 * THE PLAYER AND THE RECORDER (2026-12-19). A storyboard
 * (lib/video/storyboard.ts) is drawn frame by frame on a canvas in the
 * person's browser — the same drawing for the preview and for the file —
 * and recorded with the browser's own MediaRecorder, with the music (the
 * Audio tool's synthesiser, lib/audio/render.ts) mixed in. Recording
 * runs in real time: a 30-second video takes 30 seconds. Nothing is sent
 * anywhere.
 */

export type Assets = { svgs: Map<VideoElement, HTMLImageElement>; photos: ImageBitmap[] };

export async function loadAssets(board: Storyboard, photos: ImageBitmap[]): Promise<Assets> {
  const svgs = new Map<VideoElement, HTMLImageElement>();
  await Promise.all(
    board.scenes.flatMap((s) =>
      s.elements
        .filter((e): e is Extract<VideoElement, { kind: "svg" }> => e.kind === "svg")
        .map(
          (e) =>
            new Promise<void>((resolve) => {
              const img = new Image();
              const url = URL.createObjectURL(new Blob([e.svg], { type: "image/svg+xml" }));
              img.onload = () => {
                svgs.set(e, img);
                URL.revokeObjectURL(url);
                resolve();
              };
              img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve();
              };
              img.src = url;
            })
        )
    )
  );
  return { svgs, photos };
}

function wrap(ctx: CanvasRenderingContext2D, line: string, max: number): string[] {
  const words = line.split(/\s+/);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > max && cur) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

export function drawFrame(ctx: CanvasRenderingContext2D, board: Storyboard, t: number, assets: Assets, w: number, h: number) {
  const { index, local } = sceneAt(board, t);
  const scene = board.scenes[index];
  if (scene.background2) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, scene.background);
    g.addColorStop(1, scene.background2);
    ctx.fillStyle = g;
  } else ctx.fillStyle = scene.background;
  ctx.fillRect(0, 0, w, h);
  const short = Math.min(w, h);
  for (const e of scene.elements) {
    const s = elementState(e, local, scene.seconds);
    if (s.opacity <= 0.001) continue;
    ctx.save();
    ctx.globalAlpha = s.opacity;
    if (e.kind === "photo") {
      const bmp = assets.photos[e.photo];
      if (bmp) {
        const cover = Math.max(w / bmp.width, h / bmp.height) * s.scale;
        const dw = bmp.width * cover, dh = bmp.height * cover;
        ctx.drawImage(bmp, (w - dw) / 2 + s.dx * w, (h - dh) / 2, dw, dh);
      }
    } else if (e.kind === "svg") {
      const img = assets.svgs.get(e);
      if (img && img.naturalWidth) {
        const dw = (e.w / 100) * w * s.scale;
        const dh = dw * (img.naturalHeight / img.naturalWidth);
        ctx.drawImage(img, (e.x / 100) * w - dw / 2 + s.dx * w, (e.y / 100) * h - dh / 2 + s.dy * h, dw, dh);
      }
    } else {
      const size = (e.size / 100) * short * s.scale;
      ctx.font = `${e.weight === "bold" ? 700 : 400} ${size}px Inter, "Helvetica Neue", Arial, sans-serif`;
      ctx.fillStyle = e.colour;
      ctx.textAlign = e.align;
      ctx.textBaseline = "middle";
      const shown = e.text.slice(0, s.chars);
      const lines = wrap(ctx, shown, w * 0.86);
      const lh = size * 1.2;
      const x = (e.x / 100) * w + s.dx * w;
      const top = (e.y / 100) * h + s.dy * h - ((lines.length - 1) * lh) / 2;
      lines.forEach((l, i) => ctx.fillText(l, x, top + i * lh));
    }
    ctx.restore();
  }
}

export function sizeOf(aspect: VideoAspect, scale = 1): { w: number; h: number } {
  const [w, h] = ASPECTS[aspect];
  return { w: Math.round(w * scale), h: Math.round(h * scale) };
}

/** The first container this browser can record: MP4 where offered (Safari, newer Chrome), else WebM. */
export function recordingType(): { mime: string; ext: "mp4" | "webm" } | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const [mime, ext] of [
    ["video/mp4;codecs=avc1,mp4a.40.2", "mp4"],
    ["video/mp4", "mp4"],
    ["video/webm;codecs=vp9,opus", "webm"],
    ["video/webm;codecs=vp8,opus", "webm"],
    ["video/webm", "webm"],
  ] as const) {
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  }
  return null;
}

/** The whole video, recorded. `onProgress` gets 0…1. */
export async function recordVideo(board: Storyboard, assets: Assets, aspect: VideoAspect, onProgress: (p: number) => void, signal?: AbortSignal): Promise<{ blob: Blob; ext: "mp4" | "webm" }> {
  const type = recordingType();
  if (!type) throw new Error("no_recorder");
  const { w, h } = sizeOf(aspect, aspect === "1:1" ? 1 : 1);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const stream = canvas.captureStream(30);
  let audioCtx: AudioContext | null = null;
  if (board.music) {
    const channels = await renderScore(board.music);
    audioCtx = new AudioContext({ sampleRate: SAMPLE_RATE });
    const buffer = audioCtx.createBuffer(2, channels[0].length, SAMPLE_RATE);
    buffer.copyToChannel(new Float32Array(channels[0]), 0);
    buffer.copyToChannel(new Float32Array(channels[1]), 1);
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    const dest = audioCtx.createMediaStreamDestination();
    src.connect(dest);
    dest.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
    src.start();
  }
  const recorder = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
  const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
  const total = boardSeconds(board);
  recorder.start(500);
  // A HIDDEN TAB STOPS DRAWING (2026-12-20): the browser pauses
  // requestAnimationFrame there while the clock and the recorder go on, so
  // a person who switched tabs got a frozen stretch and a video that ended
  // early. Now the recorder and the video's own clock pause with the tab
  // and carry on where they were when it comes back.
  let start = performance.now();
  let hiddenAt: number | null = null;
  const onVisibility = () => {
    if (document.hidden) {
      hiddenAt = performance.now();
      if (recorder.state === "recording") recorder.pause();
      void audioCtx?.suspend();
    } else if (hiddenAt !== null) {
      start += performance.now() - hiddenAt;
      hiddenAt = null;
      if (recorder.state === "paused") recorder.resume();
      void audioCtx?.resume();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  await new Promise<void>((resolve) => {
    const tick = () => {
      if (signal?.aborted) return resolve();
      if (hiddenAt !== null) return void requestAnimationFrame(tick);
      const t = (performance.now() - start) / 1000;
      if (t >= total) return resolve();
      drawFrame(ctx, board, t, assets, w, h);
      onProgress(t / total);
      requestAnimationFrame(tick);
    };
    tick();
  });
  document.removeEventListener("visibilitychange", onVisibility);
  recorder.stop();
  await done;
  stream.getTracks().forEach((track) => track.stop());
  await audioCtx?.close();
  if (signal?.aborted) throw new Error("stopped");
  return { blob: new Blob(chunks, { type: type.mime.split(";")[0] }), ext: type.ext };
}
