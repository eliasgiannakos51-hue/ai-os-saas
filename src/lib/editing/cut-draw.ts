import { FILTER_CSS } from "@/lib/editing/clips";
import { at, type Captions, type Cut, type CutRatio, type CutSize, type Laid, type LaidSub, type Place, type Title } from "@/lib/editing/cut-plan";

/**
 * ONE MOMENT OF A MONTAGE, DRAWN (lib/editing/cut-plan.ts). The fast preview on the screen
 * and the finished file call the same function, so what is seen is what comes out; only the
 * number of pixels is another.
 */
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Picture = { source: CanvasImageSource; width: number; height: number };

const LONG: Record<CutSize, number> = { "720p": 1280, "1080p": 1920, "4K": 3840 };
/** Even numbers, because the encoders want them. */
export function frameFor(ratio: CutRatio, size: CutSize): { width: number; height: number } {
  const [w, h] = ratio.split(":").map(Number);
  const short = (LONG[size] * 9) / 16, even = (n: number) => 2 * Math.round(n / 2);
  return w >= h ? { width: even((short * w) / h), height: even(short) } : { width: even(short), height: even((short * h) / w) };
}
/** What part of the picture is seen: all of the frame is filled, a wider one is cut where `focus` says, and a zoom comes nearer or goes back over the shot. */
export function windowOf(l: Laid, t: number, pw: number, ph: number, width: number, height: number): { sx: number; sy: number; sw: number; sh: number } {
  const share = Math.min(1, Math.max(0, (t - l.at) / l.seconds));
  const zoom = l.shot.zoom === "in" ? 1 + 0.12 * share : l.shot.zoom === "out" ? 1.12 - 0.12 * share : 1;
  const k = Math.max(width / pw, height / ph) * zoom;
  const sw = width / k, sh = height / k;
  return { sx: (pw - sw) * l.shot.focus, sy: (ph - sh) * (pw / ph > width / height ? 0.5 : 0.4), sw, sh };
}
const FADE = 0.4;

export function drawCut(ctx: Ctx, width: number, height: number, cut: Cut, l: Laid | null, t: number, picture: Picture | null, subs: readonly LaidSub[]): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, width, height);
  if (l && picture && picture.width > 0) {
    const w = windowOf(l, t, picture.width, picture.height, width, height);
    if (l.shot.fade) ctx.globalAlpha = Math.min(1, (t - l.at) / FADE);
    ctx.filter = FILTER_CSS[l.shot.look];
    ctx.drawImage(picture.source, w.sx, w.sy, w.sw, w.sh, 0, 0, width, height);
    ctx.filter = "none";
    ctx.globalAlpha = 1;
  }
  for (const title of cut.titles) if (t >= title.at && t < title.at + title.seconds) drawTitle(ctx, width, height, title, t);
  const sub = cut.captions === "off" ? null : at(subs, t);
  if (sub) drawCaption(ctx, width, height, sub.text, cut.captions);
}

const face = (size: number, weight: number) => `${weight} ${size}px Inter, "Helvetica Neue", Arial, "Noto Sans", "Noto Sans JP", "Noto Sans SC", "Noto Naskh Arabic", sans-serif`;
/** Broken into lines that fit: between words, or between letters in a language without spaces. */
export function linesFor(measure: (s: string) => number, words: string, most: number): string[] {
  const out: string[] = [];
  for (const part of words.split("\n")) {
    const pieces = /\s/.test(part.trim()) ? part.trim().split(/(\s+)/) : [...part.trim()];
    let line = "";
    for (const p of pieces) { if (line.trim() && measure(line + p) > most) { out.push(line.trim()); line = p.trimStart(); } else line += p; }
    if (line.trim()) out.push(line.trim());
  }
  return out;
}
function drawCaption(ctx: Ctx, width: number, height: number, words: string, how: Captions): void {
  const big = how === "big", size = Math.min(width, height) * (big ? 0.095 : 0.062);
  ctx.font = face(size, big ? 800 : 700);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = linesFor((s) => ctx.measureText(s).width, big ? words.toLocaleUpperCase(/[\u0370-\u03ff]/.test(words) ? "el" : undefined) : words, width * 0.84);
  const step = size * 1.35;
  let y = height * (height > width ? 0.78 : 0.86) - ((lines.length - 1) * step) / 2;
  for (const l of lines) {
    if (how === "box") {
      const w = ctx.measureText(l).width + size * 0.8, h = step;
      ctx.fillStyle = "rgb(18 24 30 / 0.82)";
      ctx.beginPath();
      ctx.roundRect((width - w) / 2, y - h / 2, w, h, size * 0.25);
      ctx.fill();
    } else {
      ctx.lineJoin = "round";
      ctx.lineWidth = size / (big ? 5 : 7);
      ctx.strokeStyle = "rgb(0 0 0 / 0.78)";
      ctx.strokeText(l, width / 2, y);
    }
    ctx.fillStyle = "white";
    ctx.fillText(l, width / 2, y);
    y += step;
  }
}
const MIDDLE: Record<Place, number> = { top: 0.16, middle: 0.48, bottom: 0.68 };
/** A title comes up softly and goes the same way. */
function drawTitle(ctx: Ctx, width: number, height: number, title: Title, t: number): void {
  const size = Math.min(width, height) * 0.1;
  ctx.font = face(size, 800);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = linesFor((s) => ctx.measureText(s).width, title.text, width * 0.86);
  const soft = Math.min(0.35, title.seconds / 3), near = Math.min(1, (t - title.at) / soft, (title.at + title.seconds - t) / soft);
  ctx.globalAlpha = Math.max(0, near);
  const step = size * 1.15;
  let y = height * MIDDLE[title.place] - ((lines.length - 1) * step) / 2 + (1 - near) * size * 0.3;
  ctx.lineJoin = "round";
  ctx.lineWidth = size / 8;
  ctx.strokeStyle = "rgb(0 0 0 / 0.55)";
  ctx.fillStyle = "white";
  for (const l of lines) { ctx.strokeText(l, width / 2, y); ctx.fillText(l, width / 2, y); y += step; }
  ctx.globalAlpha = 1;
}
