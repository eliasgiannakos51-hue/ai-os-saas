import { FILTER_CSS, cropFor, type Clip, type ClipFilter } from "@/lib/editing/clips";
import { recordingType } from "@/lib/video/render";
import { composeFrame, loadSegmenter, type Background } from "@/lib/editing/background";

/**
 * ONE CLIP, RECORDED AGAIN IN THE BROWSER (2026-12-19). The person's video
 * plays from the clip's start in a hidden element, each frame is drawn
 * onto a canvas (cut to 9:16 when asked, with the chosen look and
 * caption), its sound is taken through Web Audio, and MediaRecorder
 * writes the result — MP4 where the browser offers it, else WebM
 * (lib/video/render.ts recordingType). Real time: a 30-second clip takes
 * 30 seconds. Nothing leaves the device.
 */

/** The caption burned into a frame, white with a dark edge; the GIF maker (lib/editing/gif.ts) draws it the same way. */
export function drawCaption(ctx: CanvasRenderingContext2D, caption: string, outW: number, outH: number, vertical: boolean): void {
  const size = Math.round(outW * (vertical ? 0.06 : 0.04));
  ctx.font = `700 ${size}px Inter, "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = size / 6;
  ctx.strokeStyle = "rgba(0,0,0,0.75)";
  ctx.fillStyle = "#ffffff";
  const y = outH * (vertical ? 0.78 : 0.86);
  ctx.strokeText(caption, outW / 2, y, outW * 0.9);
  ctx.fillText(caption, outW / 2, y, outW * 0.9);
}

export async function recordClip(
  src: string,
  clip: Clip,
  opts: { vertical: boolean; filter: ClipFilter; caption: string; background?: Background; upscale?: boolean },
  onProgress: (p: number) => void,
  signal?: AbortSignal
): Promise<{ blob: Blob; ext: "mp4" | "webm"; noPerson: boolean }> {
  const type = recordingType();
  if (!type) throw new Error("no_recorder");
  // Its own element, never the one on screen: once Web Audio takes an
  // element's sound it no longer reaches the speakers, and the preview
  // must keep its sound. This one is heard by the recorder only.
  const video = document.createElement("video");
  video.src = src;
  video.playsInline = true;
  video.preload = "auto";
  await new Promise<void>((resolve, reject) => {
    video.addEventListener("loadedmetadata", () => resolve(), { once: true });
    video.addEventListener("error", () => reject(new Error("unreadable")), { once: true });
  });
  const crop = cropFor(video.videoWidth, video.videoHeight, opts.vertical, opts.upscale);
  // A replaced background loads the segmenter first (lib/editing/background.ts); a frame with no one in it is drawn as it is.
  const replacing = opts.background && opts.background.kind !== "none" ? opts.background : null;
  const segmenter = replacing ? await loadSegmenter() : null;
  const scratch = { mask: document.createElement("canvas"), person: document.createElement("canvas") };
  let last: { alpha: Uint8ClampedArray | null; ms: number } = { alpha: null, ms: -1 };
  let framesWithPerson = 0, framesSeen = 0;
  const canvas = document.createElement("canvas");
  canvas.width = crop.outW;
  canvas.height = crop.outH;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const stream = canvas.captureStream(30);

  const actx = new AudioContext();
  await actx.resume();
  const node = actx.createMediaElementSource(video);
  const dest = actx.createMediaStreamDestination();
  node.connect(dest);
  dest.stream.getAudioTracks().forEach((track) => stream.addTrack(track));

  const recorder = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));

  video.currentTime = clip.start;
  await new Promise<void>((resolve) => video.addEventListener("seeked", () => resolve(), { once: true }));
  const draw = () => {
    if (replacing && segmenter) {
      const out = composeFrame(ctx, video, crop, replacing, segmenter, FILTER_CSS[opts.filter], last, scratch);
      last = { alpha: out.alpha, ms: out.ms };
      framesSeen++;
      if (out.share >= 0.02) framesWithPerson++;
    } else {
      ctx.filter = FILTER_CSS[opts.filter];
      ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.outW, crop.outH);
      ctx.filter = "none";
    }
    if (opts.caption) drawCaption(ctx, opts.caption, crop.outW, crop.outH, opts.vertical);
  };
  draw();
  recorder.start(500);
  await video.play();
  await new Promise<void>((resolve) => {
    const tick = () => {
      if (signal?.aborted || video.ended || video.currentTime >= clip.end) return resolve();
      draw();
      onProgress((video.currentTime - clip.start) / (clip.end - clip.start));
      requestAnimationFrame(tick);
    };
    tick();
  });
  video.pause();
  recorder.stop();
  await stopped;
  stream.getTracks().forEach((track) => track.stop());
  await actx.close();
  segmenter?.close();
  video.removeAttribute("src");
  video.load();
  if (signal?.aborted) throw new Error("stopped");
  // Under a fifth of the frames showed a person: the clip is made, and the page says the background stayed mostly whole.
  const noPerson = replacing !== null && framesSeen > 0 && framesWithPerson / framesSeen < 0.2;
  return { blob: new Blob(chunks, { type: type.mime.split(";")[0] }), ext: type.ext, noPerson };
}
