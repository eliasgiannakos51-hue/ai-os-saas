import type { Clip, ClipFilter } from "@/lib/editing/clips";
import { FILTER_CSS, cropFor } from "@/lib/editing/clips";

/**
 * A CLIP AS A GIF (2026-12-22): the clip editor's «GIF» button turns one
 * clip into an animated GIF on the device (npm gifenc, MIT), with the same
 * crop, look and caption as its video. A GIF has no sound and only 256
 * colours, so it is kept short and small: at most 15 seconds, 12 frames a
 * second, 480 pixels on its long side — a reaction, a how-to step, a
 * product turning. The page says so (dashboard.editing.clips.gif.note).
 *
 * Pure above the line (scripts/tests/round-1222.test.mjs, section 5).
 */
export const GIF_MAX_SECONDS = 15;
export const GIF_FPS = 12;
export const GIF_MAX_SIDE = 480;

/** The moments to take a frame at: GIF_FPS a second from start, never past GIF_MAX_SECONDS or the clip's end. */
export function gifFrameTimes(clip: Clip, fps = GIF_FPS): number[] {
  const end = Math.min(clip.end, clip.start + GIF_MAX_SECONDS);
  const out: number[] = [];
  for (let t = clip.start; t < end - 1e-6; t += 1 / fps) out.push(Math.round(t * 1000) / 1000);
  return out;
}

/** The GIF's size: the clip's own shape, its long side at most GIF_MAX_SIDE, both sides even. */
export function gifSize(outW: number, outH: number): { w: number; h: number } {
  const scale = Math.min(1, GIF_MAX_SIDE / Math.max(outW, outH));
  return { w: Math.max(2, Math.round((outW * scale) / 2) * 2), h: Math.max(2, Math.round((outH * scale) / 2) * 2) };
}

/** Frame delay in hundredths of a second, as GIF stores it (12 fps → 8, i.e. 80 ms). */
export function gifDelayMs(fps = GIF_FPS): number {
  return Math.round(100 / fps) * 10;
}

// ---------------------------------------------------------------- the browser

export async function makeGif(
  src: string,
  clip: Clip,
  opts: { vertical: boolean; filter: ClipFilter; caption: string },
  onProgress: (share: number) => void,
  signal?: AbortSignal
): Promise<Blob> {
  const { GIFEncoder, quantize, applyPalette } = await import("gifenc");
  const { drawCaption } = await import("@/lib/editing/record");
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = src;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error("unreadable"));
  });
  const crop = cropFor(video.videoWidth, video.videoHeight, opts.vertical);
  const { w, h } = gifSize(crop.outW, crop.outH);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const gif = GIFEncoder();
  const times = gifFrameTimes(clip);
  const delay = gifDelayMs();
  for (let i = 0; i < times.length; i++) {
    if (signal?.aborted) throw new Error("stopped");
    video.currentTime = times[i];
    await new Promise<void>((resolve) => (video.onseeked = () => resolve()));
    ctx.filter = FILTER_CSS[opts.filter];
    ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h);
    ctx.filter = "none";
    if (opts.caption) drawCaption(ctx, opts.caption, w, h, opts.vertical);
    const { data } = ctx.getImageData(0, 0, w, h);
    // A palette per frame: a clip whose colours change keeps them, at the price of a slightly larger file.
    const palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), w, h, { palette, delay, repeat: 0 });
    onProgress((i + 1) / times.length);
  }
  gif.finish();
  video.removeAttribute("src");
  video.load();
  return new Blob([new Uint8Array(gif.bytes())], { type: "image/gif" });
}
