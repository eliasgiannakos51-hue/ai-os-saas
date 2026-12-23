/**
 * AVATARS WITHOUT AN AVATAR PROVIDER (2026-12-23, the owner's «δρόμος χωρίς
 * κλειδί όπου γίνεται»). A presenter drawn on a canvas, original to this
 * product, whose mouth follows the loudness of a real sound: the person's
 * own recording, an audio file, or the read-aloud voice of
 * src/app/api/voice/speak/route.ts when its key is set. The video is the
 * canvas and that sound, recorded together on the device
 * (components/avatars/avatars-shell.tsx).
 *
 * What it is not, said on the screen too: a photographic face, or a person
 * made to look real. A provider such as HeyGen would be needed for that,
 * and the tile's earlier «Coming Soon» line named one.
 *
 * Pure and client-safe; scripts/tests/avatars.test.mjs runs it.
 */

export const ASPECTS = {
  wide: { w: 1280, h: 720 },
  tall: { w: 720, h: 1280 },
  square: { w: 1080, h: 1080 },
} as const;
export type Aspect = keyof typeof ASPECTS;
export const ASPECT_KEYS = Object.keys(ASPECTS) as Aspect[];

export const FPS = 30;
/** The longest video made on the device: a browser holds the whole file in memory. */
export const MAX_SECONDS = 180;

export type HairStyle = "short" | "long" | "bun" | "curly";
export type Look = {
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  shirt: string;
  collar: string;
  glasses: boolean;
};

/** Four presenters, drawn here and nowhere else; none is a known character. */
export const LOOKS: readonly Look[] = [
  { skin: "#e8b99a", hair: "#3b2a20", hairStyle: "short", shirt: "#2f4a6d", collar: "#f2f2f2", glasses: false },
  { skin: "#c68863", hair: "#1c1410", hairStyle: "long", shirt: "#7a3b4d", collar: "#f5e9dc", glasses: false },
  { skin: "#8d5a3b", hair: "#0f0c0a", hairStyle: "curly", shirt: "#2e5e4e", collar: "#e9efe9", glasses: true },
  { skin: "#f1cdb3", hair: "#a8743f", hairStyle: "bun", shirt: "#4b4a6b", collar: "#ffffff", glasses: true },
];

/** Plain backgrounds behind the presenter; a picture of the person's own may replace them. */
export const BACKDROPS: readonly [string, string][] = [
  ["#dfe7ef", "#b8c7d8"],
  ["#f3e7d8", "#dcc3a4"],
  ["#20252e", "#11151b"],
  ["#e3eee6", "#b9d3c1"],
];

/**
 * The mouth, one value per video frame, from the sound itself: the loudness
 * of each frame's slice, quiet noise gated out, scaled to the 95th
 * percentile so a soft speaker and a loud one both open fully, then opened
 * fast and closed a little slower, as a mouth does.
 */
export function levelsFromSamples(samples: Float32Array, sampleRate: number, fps = FPS): number[] {
  const per = Math.max(1, Math.round(sampleRate / fps));
  const frames = Math.ceil(samples.length / per);
  const rms: number[] = new Array(frames).fill(0);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const start = f * per, end = Math.min(samples.length, start + per);
    for (let i = start; i < end; i++) sum += samples[i] * samples[i];
    rms[f] = end > start ? Math.sqrt(sum / (end - start)) : 0;
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0;
  if (p95 < 1e-4) return rms.map(() => 0);
  const gate = p95 * 0.12;
  const out: number[] = [];
  let prev = 0;
  for (const v of rms) {
    const target = v <= gate ? 0 : Math.min(1, (v - gate) / (p95 - gate));
    prev = target > prev ? prev + (target - prev) * 0.7 : prev + (target - prev) * 0.35;
    out.push(prev < 0.02 ? 0 : prev);
  }
  return out;
}

/** The sound's samples as one channel: the average of all of them. */
export function mono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const n = Math.min(...channels.map((c) => c.length));
  const out = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < n; i++) out[i] += c[i] / channels.length;
  return out;
}

/** How shut the eyes are at a moment (0 open, 1 shut): a short blink every three to five seconds, the same every time. */
export function blinkAt(seconds: number): number {
  const period = 3.9;
  const k = Math.floor(seconds / period);
  const jitter = (Math.sin(k * 12.9898) * 43758.5453) % 1;
  const at = k * period + Math.abs(jitter) * 1.2;
  const d = seconds - at;
  // Shut for a moment between closing and opening: at 30 frames a second a
  // blink with no hold could fall between frames and never show shut.
  if (d < 0 || d > 0.2) return 0;
  if (d < 0.07) return d / 0.07;
  if (d < 0.13) return 1;
  return 1 - (d - 0.13) / 0.07;
}

/**
 * The words on screen at a moment: the text in pieces of up to `words`
 * words, each shown for its share of the time by its length in letters,
 * so a long piece stays up longer than a short one.
 */
export function captionAt(text: string, seconds: number, duration: number, words = 7): string {
  const all = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!all.length || duration <= 0) return "";
  const pieces: string[] = [];
  for (let i = 0; i < all.length; i += words) pieces.push(all.slice(i, i + words).join(" "));
  const total = pieces.reduce((a, p) => a + p.length, 0);
  let t = 0;
  for (const p of pieces) {
    t += (p.length / total) * duration;
    if (seconds < t) return p;
  }
  return seconds <= duration ? pieces[pieces.length - 1] : "";
}

export type Frame = { mouth: number; blink: number; seconds: number; caption: string };

/** Draws one frame. `background` is a picture of the person's own, or null for a plain backdrop. */
export function drawPresenter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  look: Look,
  backdrop: readonly [string, string],
  frame: Frame,
  background: CanvasImageSource | null = null,
  backgroundSize: { w: number; h: number } | null = null,
): void {
  // Backdrop: the person's picture, covering, or a soft gradient.
  if (background && backgroundSize) {
    const s = Math.max(w / backgroundSize.w, h / backgroundSize.h);
    const bw = backgroundSize.w * s, bh = backgroundSize.h * s;
    ctx.drawImage(background, (w - bw) / 2, (h - bh) / 2, bw, bh);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, backdrop[0]);
    g.addColorStop(1, backdrop[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // Scale: the head is a fixed share of the shorter side; the figure stands at the bottom centre.
  // Sized by the height, and by the width where that is the tighter fit (9:16 would leave the top half empty otherwise).
  const u = Math.min(w / 7, h / 8.5);
  const sway = Math.sin(frame.seconds * 0.9) * u * 0.06 + frame.mouth * u * 0.04;
  const cx = w / 2 + sway;
  const headY = h - u * 5.4 - frame.mouth * u * 0.05;

  // Hair that falls behind the head, drawn first so the neck and shirt cover
  // it: drawn after them, long hair read as a beard (browser walk, 2026-12-23).
  ctx.fillStyle = look.hair;
  if (look.hairStyle === "long") {
    ctx.beginPath();
    ctx.roundRect(cx - u * 1.7, headY - u * 1.2, u * 3.4, u * 3.5, u * 1.2);
    ctx.fill();
  } else if (look.hairStyle === "curly") {
    for (let i = 0; i < 11; i++) {
      const a = Math.PI + (i / 10) * Math.PI;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * u * 1.45, headY - u * 0.1 + Math.sin(a) * u * 1.6, u * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Shoulders and shirt.
  ctx.fillStyle = look.shirt;
  ctx.beginPath();
  ctx.moveTo(cx - u * 3.4, h);
  ctx.bezierCurveTo(cx - u * 3.3, h - u * 2.6, cx - u * 1.9, h - u * 3.1, cx - u * 0.9, h - u * 3.2);
  ctx.lineTo(cx + u * 0.9, h - u * 3.2);
  ctx.bezierCurveTo(cx + u * 1.9, h - u * 3.1, cx + u * 3.3, h - u * 2.6, cx + u * 3.4, h);
  ctx.closePath();
  ctx.fill();

  // Neck.
  ctx.fillStyle = look.skin;
  ctx.fillRect(cx - u * 0.55, headY + u * 1.2, u * 1.1, u * 1.5);
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  ctx.fillRect(cx - u * 0.55, headY + u * 1.2, u * 1.1, u * 0.35);

  // Collar.
  ctx.fillStyle = look.collar;
  ctx.beginPath();
  ctx.moveTo(cx - u * 0.9, h - u * 3.2);
  ctx.lineTo(cx, h - u * 2.3);
  ctx.lineTo(cx + u * 0.9, h - u * 3.2);
  ctx.lineTo(cx + u * 0.55, h - u * 3.35);
  ctx.lineTo(cx, h - u * 2.75);
  ctx.lineTo(cx - u * 0.55, h - u * 3.35);
  ctx.closePath();
  ctx.fill();

  // Ears and head.
  ctx.fillStyle = look.skin;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + side * u * 1.38, headY + u * 0.15, u * 0.28, u * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(cx, headY, u * 1.4, u * 1.75, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair on top.
  ctx.fillStyle = look.hair;
  ctx.beginPath();
  if (look.hairStyle === "short" || look.hairStyle === "long") {
    ctx.ellipse(cx, headY - u * 0.95, u * 1.48, u * 0.95, 0, Math.PI, Math.PI * 2);
    ctx.quadraticCurveTo(cx + u * 0.6, headY - u * 1.05, cx - u * 1.1, headY - u * 0.6);
    ctx.closePath();
  } else if (look.hairStyle === "bun") {
    ctx.ellipse(cx, headY - u * 0.95, u * 1.45, u * 0.9, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, headY - u * 2.0, u * 0.6, 0, Math.PI * 2);
  } else {
    ctx.ellipse(cx, headY - u * 1.05, u * 1.45, u * 0.8, 0, Math.PI, Math.PI * 2);
  }
  ctx.fill();

  // Eyes, with the blink.
  const eyeY = headY + u * 0.05;
  const open = 1 - frame.blink;
  for (const side of [-1, 1]) {
    const ex = cx + side * u * 0.55;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, u * 0.26, Math.max(0.01, u * 0.17 * open), 0, 0, Math.PI * 2);
    ctx.fill();
    if (open > 0.25) {
      ctx.fillStyle = "#2b211c";
      ctx.beginPath();
      ctx.arc(ex, eyeY, u * 0.11 * Math.min(1, open * 1.3), 0, Math.PI * 2);
      ctx.fill();
    }
    // Brow.
    ctx.strokeStyle = look.hair;
    ctx.lineWidth = u * 0.09;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(ex - u * 0.28, eyeY - u * 0.36 - frame.mouth * u * 0.04);
    ctx.quadraticCurveTo(ex, eyeY - u * 0.46 - frame.mouth * u * 0.06, ex + u * 0.28, eyeY - u * 0.38 - frame.mouth * u * 0.04);
    ctx.stroke();
  }

  if (look.glasses) {
    ctx.strokeStyle = "rgba(30,30,30,0.85)";
    ctx.lineWidth = u * 0.06;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + side * u * 0.55, eyeY, u * 0.4, u * 0.3, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - u * 0.15, eyeY);
    ctx.lineTo(cx + u * 0.15, eyeY);
    ctx.stroke();
  }

  // Nose.
  ctx.strokeStyle = "rgba(0,0,0,0.18)";
  ctx.lineWidth = u * 0.06;
  ctx.beginPath();
  ctx.moveTo(cx, eyeY + u * 0.25);
  ctx.quadraticCurveTo(cx + u * 0.14, eyeY + u * 0.58, cx - u * 0.06, eyeY + u * 0.66);
  ctx.stroke();

  // Mouth: a smile when shut, an opening as wide as the sound is loud.
  const my = headY + u * 1.0;
  const m = Math.max(0, Math.min(1, frame.mouth));
  if (m < 0.05) {
    ctx.strokeStyle = "#7b3a33";
    ctx.lineWidth = u * 0.08;
    ctx.beginPath();
    ctx.moveTo(cx - u * 0.38, my);
    ctx.quadraticCurveTo(cx, my + u * 0.16, cx + u * 0.38, my);
    ctx.stroke();
  } else {
    ctx.fillStyle = "#5a2420";
    ctx.beginPath();
    ctx.ellipse(cx, my + u * 0.05, u * (0.3 + m * 0.1), u * (0.06 + m * 0.38), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f4f1ee";
    ctx.fillRect(cx - u * 0.22, my + u * 0.05 - u * (0.06 + m * 0.38) + u * 0.02, u * 0.44, u * 0.08 * Math.min(1, m * 2));
  }

  // Caption, the lower third.
  if (frame.caption) {
    const size = Math.round(u * 0.42);
    ctx.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = Math.min(w - u, ctx.measureText(frame.caption).width + u * 0.8);
    const by = h - u * 0.9;
    ctx.fillStyle = "rgba(0,0,0,0.62)";
    ctx.beginPath();
    ctx.roundRect(w / 2 - tw / 2, by - size * 0.85, tw, size * 1.7, size * 0.4);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(frame.caption, w / 2, by, w - u * 1.4);
  }
}

/** The video type this browser can record: MP4 where it can, WebM otherwise. */
export function recordingType(isSupported: (type: string) => boolean): { mime: string; ext: "mp4" | "webm" } | null {
  for (const [mime, ext] of [
    ["video/mp4;codecs=avc1,mp4a.40.2", "mp4"],
    ["video/mp4", "mp4"],
    ["video/webm;codecs=vp9,opus", "webm"],
    ["video/webm;codecs=vp8,opus", "webm"],
    ["video/webm", "webm"],
  ] as const) {
    if (isSupported(mime)) return { mime, ext };
  }
  return null;
}
