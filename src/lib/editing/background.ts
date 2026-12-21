/**
 * A VIDEO'S BACKGROUND, REPLACED ON THE DEVICE (2026-12-21, the owner's
 * list of 510: 135 «αντικατάσταση φόντου βίντεο», which waited for ffmpeg
 * on a server and a video provider).
 *
 * Each frame, MediaPipe's ImageSegmenter (Apache 2.0, npm
 * @mediapipe/tasks-vision) finds the PERSON in it with the selfie model
 * (public/models/selfie-segmenter.tflite, its NOTICE beside it), and the
 * clip recorder (lib/editing/record.ts) draws them over a blur of the
 * frame, a colour or the person's own picture. The runtime and the model
 * are served from our own domain (scripts/copy-vision-wasm.mjs); nothing
 * is uploaded and nothing is charged.
 *
 * What that honestly is: a person in front of a camera — a talk, a vlog,
 * a call — cut out cleanly. It is made for people; a car, a pet or a
 * product is not found, and the screen says so.
 *
 * Pure above the line (scripts/tests/video-background.test.mjs runs it);
 * the browser half below it.
 */

export type Background =
  | { kind: "none" }
  | { kind: "blur" }
  | { kind: "colour"; colour: string }
  | { kind: "image"; image: CanvasImageSource & { width: number; height: number } };

export const SEGMENTER_RUNTIME = "/vendor/mediapipe";
export const SEGMENTER_MODEL = "/models/selfie-segmenter.tflite";

/** The colours offered as buttons; any other comes from the colour field. */
export const BACKGROUND_COLOURS = ["#ffffff", "#111111", "#00b140", "#1e3a8a"] as const;

const COLOUR_WORDS: [RegExp, string][] = [
  [/λευκ|άσπρ|white/, "#ffffff"],
  [/μαύρ|black/, "#111111"],
  [/πράσιν|green/, "#00b140"],
  [/μπλε|blue/, "#1e3a8a"],
  [/γκρι|grey|gray/, "#808080"],
];

/** Words in the field about the background: «θόλωσε το φόντο», «φόντο λευκό», «χωρίς αλλαγή φόντου». */
export function backgroundFromWords(raw: string): Background | null {
  const t = raw.toLowerCase();
  if (!/φόντο|background|backdrop/.test(t)) return null;
  if (/κανονικ|αρχικ|όπως ήταν|χωρίς αλλαγή|original|keep|none|remove the change/.test(t)) return { kind: "none" };
  if (/θόλω|θολ|blur/.test(t)) return { kind: "blur" };
  for (const [re, colour] of COLOUR_WORDS) if (re.test(t)) return { kind: "colour", colour };
  return null;
}

/**
 * The model's confidence (0..1 per pixel) as an alpha (0..255), with a
 * soft step between `lo` and `hi`: below `lo` is background, above `hi`
 * is the person, and the edge between is graded so hair does not look cut
 * with scissors.
 */
export function maskAlpha(confidence: Float32Array, lo = 0.3, hi = 0.7, out = new Uint8ClampedArray(confidence.length)): Uint8ClampedArray {
  const span = hi - lo;
  for (let i = 0; i < confidence.length; i++) {
    const x = Math.min(1, Math.max(0, (confidence[i] - lo) / span));
    out[i] = Math.round(x * x * (3 - 2 * x) * 255);
  }
  return out;
}

/**
 * This frame's alpha, eased toward the last one (`keep` of the last), so
 * the edge does not flicker from frame to frame. The first frame has no
 * last and is taken as it is.
 */
export function steadyAlpha(previous: Uint8ClampedArray | null, next: Uint8ClampedArray, keep = 0.35): Uint8ClampedArray {
  if (!previous || previous.length !== next.length) return next;
  const out = new Uint8ClampedArray(next.length);
  for (let i = 0; i < next.length; i++) out[i] = Math.round(previous[i] * keep + next[i] * (1 - keep));
  return out;
}

/** How much of the frame the person fills (0..1): below 2% the frame shows no one, and the page says so. */
export function personShare(alpha: Uint8ClampedArray): number {
  let n = 0;
  for (const a of alpha) if (a >= 128) n++;
  return alpha.length ? n / alpha.length : 0;
}

/** Where a background picture sits so it covers the frame without stretching (like CSS object-fit: cover). */
export function coverRect(imgW: number, imgH: number, outW: number, outH: number): { sx: number; sy: number; sw: number; sh: number } {
  const scale = Math.max(outW / imgW, outH / imgH);
  const sw = outW / scale, sh = outH / scale;
  return { sx: (imgW - sw) / 2, sy: (imgH - sh) / 2, sw, sh };
}

// ---------------------------------------------------------------- the browser

type Segmenter = {
  segmentForVideo: (frame: TexImageSource, ms: number) => { confidenceMasks?: { width: number; height: number; getAsFloat32Array: () => Float32Array }[]; close: () => void };
  close: () => void;
};

/** The segmenter, loaded once a page asks for it: the GPU where the browser offers it, the CPU otherwise. */
export async function loadSegmenter(): Promise<Segmenter> {
  const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks(SEGMENTER_RUNTIME);
  const make = (delegate: "GPU" | "CPU") =>
    ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: SEGMENTER_MODEL, delegate },
      runningMode: "VIDEO",
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    });
  try {
    return (await make("GPU")) as unknown as Segmenter;
  } catch {
    return (await make("CPU")) as unknown as Segmenter;
  }
}

/**
 * Draws one frame with its background replaced: the background first,
 * then the person cut out by this frame's mask. `crop` is the part of the
 * video the clip shows (lib/editing/clips.ts cropFor). Returns the alpha it
 * used, for the next frame to steady itself against, and how much of the
 * frame was a person.
 */
export function composeFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  crop: { sx: number; sy: number; sw: number; sh: number; outW: number; outH: number },
  background: Background,
  segmenter: Segmenter,
  filter: string,
  last: { alpha: Uint8ClampedArray | null; ms: number },
  scratch: { mask: HTMLCanvasElement; person: HTMLCanvasElement }
): { alpha: Uint8ClampedArray; share: number; ms: number } {
  const { outW, outH } = crop;
  // VIDEO mode needs a timestamp that only goes up.
  const ms = Math.max(last.ms + 1, Math.round(video.currentTime * 1000));
  const result = segmenter.segmentForVideo(video, ms);
  const mask = result.confidenceMasks?.[0];
  const alpha = steadyAlpha(last.alpha, maskAlpha(mask ? mask.getAsFloat32Array() : new Float32Array(1)));
  const mw = mask?.width ?? 1, mh = mask?.height ?? 1;
  result.close();

  const m = scratch.mask;
  if (m.width !== mw || m.height !== mh) {
    m.width = mw;
    m.height = mh;
  }
  const mctx = m.getContext("2d")!;
  const img = mctx.createImageData(mw, mh);
  for (let i = 0; i < alpha.length; i++) {
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = alpha[i];
  }
  mctx.putImageData(img, 0, 0);

  // The person: the frame, kept only where the mask is (scaled up smoothly, so the edge is soft).
  const p = scratch.person;
  if (p.width !== outW || p.height !== outH) {
    p.width = outW;
    p.height = outH;
  }
  const pctx = p.getContext("2d")!;
  pctx.globalCompositeOperation = "source-over";
  pctx.filter = filter;
  pctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);
  pctx.filter = "none";
  pctx.globalCompositeOperation = "destination-in";
  pctx.imageSmoothingEnabled = true;
  pctx.imageSmoothingQuality = "high";
  const vw = video.videoWidth || 1, vh = video.videoHeight || 1;
  pctx.drawImage(m, (crop.sx * mw) / vw, (crop.sy * mh) / vh, (crop.sw * mw) / vw, (crop.sh * mh) / vh, 0, 0, outW, outH);
  pctx.globalCompositeOperation = "source-over";

  // The background, then the person over it.
  if (background.kind === "blur") {
    ctx.filter = `${filter === "none" ? "" : filter + " "}blur(${Math.max(8, Math.round(outW / 80))}px)`;
    ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);
    ctx.filter = "none";
  } else if (background.kind === "colour") {
    ctx.fillStyle = background.colour;
    ctx.fillRect(0, 0, outW, outH);
  } else if (background.kind === "image") {
    const r = coverRect(background.image.width, background.image.height, outW, outH);
    ctx.drawImage(background.image, r.sx, r.sy, r.sw, r.sh, 0, 0, outW, outH);
  }
  ctx.drawImage(p, 0, 0);
  return { alpha, share: personShare(alpha), ms };
}
