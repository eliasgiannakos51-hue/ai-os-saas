/**
 * WORDS AND A LOGO ON TOP OF A PICTURE, for the Image tool on the approved screen: the
 * model never draws letters (lib/images/picture-words.ts), so a title in Greek is right
 * and can be changed at any time. Kept beside the picture (generated_images.variants),
 * drawn by the browser on the screen and, at the picture's own size, in the download.
 *
 * Everything is in shares of the picture, so the same layer stands in the same place on
 * a phone and at 4K.
 *
 * Pure but for the canvas it is given: scripts/tests/image-stage.test.mjs runs it.
 */
export type TextLayer = { id: string; kind: "text"; text: string; /** The middle of it. */ x: number; y: number; /** How tall a line is. */ size: number; color: string; bold: boolean; plate: boolean };
export type LogoLayer = { id: string; kind: "logo"; x: number; y: number; /** How wide it is. */ size: number };
export type Layer = TextLayer | LogoLayer;

export const MAX_LAYERS = 12;
export const MAX_LAYER_TEXT = 200;
/** What words on a picture can be drawn in; the first is what they start as. They belong to the picture's file, not to the screen's palette. */
export const LAYER_COLOURS = ["#ffffff", "#111111", "#f2c230", "#c62828", "#1d4ed8", "#2e7d32"] as const;
const COLOR = /^#[0-9a-f]{6}$/i;
const within = (v: unknown, low: number, high: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= low && v <= high;

export function readLayers(raw: unknown): Layer[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_LAYERS) return null;
  const out: Layer[] = [];
  for (const l of raw as Record<string, unknown>[]) {
    if (!l || typeof l !== "object" || typeof l.id !== "string" || !/^[\w-]{1,40}$/.test(l.id) || out.some((o) => o.id === l.id) || !within(l.x, 0, 1) || !within(l.y, 0, 1)) return null;
    if (l.kind === "logo" && within(l.size, 0.03, 1)) out.push({ id: l.id, kind: "logo", x: l.x, y: l.y, size: l.size });
    else if (l.kind === "text" && typeof l.text === "string" && l.text.trim() && l.text.length <= MAX_LAYER_TEXT && within(l.size, 0.015, 0.4) && typeof l.color === "string" && COLOR.test(l.color))
      out.push({ id: l.id, kind: "text", text: l.text, x: l.x, y: l.y, size: l.size, color: l.color.toLowerCase(), bold: l.bold !== false, plate: l.plate === true });
    else return null;
  }
  return out;
}

/** Dark letters' plate is light and light letters' plate is dark: they read on any picture. */
export function plateFor(color: string): "dark" | "light" {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? "dark" : "light";
}

type Ctx = Pick<CanvasRenderingContext2D, "fillText" | "measureText" | "drawImage" | "fillRect" | "save" | "restore"> & { font: string; fillStyle: unknown; textAlign: string; textBaseline: string; shadowColor: string; shadowBlur: number; direction?: string };
type Drawable = { width: number; height: number };

/** Lines that fit nine tenths of the picture; a word is never cut. */
export function linesOf(text: string, most: number, wide: (s: string) => number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && wide(next) > most) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}

export function drawLayers(ctx: Ctx, layers: readonly Layer[], size: { width: number; height: number }, logo: (Drawable & CanvasImageSource) | null, font: string): void {
  for (const l of layers) {
    if (l.kind === "logo") {
      if (!logo || !logo.width) continue;
      const w = l.size * size.width;
      const h = (w * logo.height) / logo.width;
      ctx.drawImage(logo, l.x * size.width - w / 2, l.y * size.height - h / 2, w, h);
      continue;
    }
    ctx.save();
    const high = l.size * size.height;
    ctx.font = `${l.bold ? 700 : 500} ${high}px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = linesOf(l.text, size.width * 0.9, (s) => ctx.measureText(s).width);
    const step = high * 1.18;
    const top = l.y * size.height - ((lines.length - 1) * step) / 2;
    const dark = plateFor(l.color) === "dark";
    if (l.plate) {
      const wide = Math.max(...lines.map((s) => ctx.measureText(s).width)) + high * 0.9;
      ctx.fillStyle = dark ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.72)";
      ctx.fillRect(l.x * size.width - wide / 2, top - step * 0.72, wide, step * (lines.length - 1) + step * 1.44);
    } else {
      ctx.shadowColor = dark ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.5)";
      ctx.shadowBlur = high * 0.18;
    }
    ctx.fillStyle = l.color;
    lines.forEach((s, i) => ctx.fillText(s, l.x * size.width, top + i * step));
    ctx.restore();
  }
}
