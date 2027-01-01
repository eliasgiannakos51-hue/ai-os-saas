/**
 * WHERE EVERYTHING ON A SLIDE STANDS, ONCE (the owner's «4. SLIDES: ΝΕΑ
 * ΟΘΟΝΗ»: the download is what the screen shows, and no word runs off a
 * slide). The page (components/presentations/slide-canvas.tsx), the
 * PowerPoint file (lib/presentations/pptx.ts) and the PDF
 * (lib/pdf/deck.tsx) all draw these boxes, so they cannot differ.
 *
 * INCHES on a 10 x 5.625 canvas, and points for the type: PowerPoint's own
 * units. The page turns them into shares of its width.
 *
 * THE TYPE IS SIZED TO THE WORDS. fitType lays the words out line by line
 * with widths a little wider than the faces in use, and steps the size down
 * until they fit their box. PowerPoint's «shrink» does this only after
 * somebody edits the box, so a long slide used to open running off its edge.
 */
import type { Deck, Slide } from "./deck";
import { truncate } from "@/lib/text/truncate";

export const CANVAS_W = 10;
export const CANVAS_H = 5.625;
const EDGE = 0.55;
const LINE = 1.24;

export type LayoutTone = "ink" | "body" | "muted" | "photo" | "photoMuted";
export type TextBox = {
  kind: "text";
  id: "kicker" | "title" | "bullets" | "sub" | "chartTitle" | "source";
  /** What a person types over it changes. */
  field: "title" | "bullets" | null;
  x: number; y: number; w: number; h: number;
  size: number;
  bold?: boolean;
  italic?: boolean;
  tone: LayoutTone;
  valign: "top" | "middle" | "bottom";
  bulleted?: boolean;
  lines: string[];
};
type Plain<K> = { kind: K; x: number; y: number; w: number; h: number };
export type LayoutBox = TextBox | Plain<"image"> | Plain<"band"> | Plain<"bar"> | Plain<"chart">;

/** How wide a character is, in ems: a little over what Inter, Noto and Calibri measure. */
function charWidth(ch: string, bold: boolean): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code >= 0x1100 && (code <= 0x11ff || (code >= 0x2e80 && code <= 0x9fff) || (code >= 0xac00 && code <= 0xd7af) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xff60))) return 1.02;
  if (ch === " ") return 0.29;
  if (/[iljtfrI.,:;'’!|·()ιϊίΐ]/.test(ch)) return bold ? 0.38 : 0.35;
  if (/[mwMWΩωφΦψΨ@%—]/.test(ch)) return bold ? 0.96 : 0.9;
  if (ch !== ch.toLowerCase()) return bold ? 0.76 : 0.72;
  return bold ? 0.63 : 0.59;
}

/** The lines `text` takes in `width` points at `size`, breaking between words, or inside one too long for a line. */
export function countLines(text: string, width: number, size: number, bold = false): number {
  const most = width / size;
  let lines = 1;
  let at = 0;
  // Chinese and Japanese break between any two characters.
  for (const word of text.split(/(?<=\s)|(?<=[⺀-鿿぀-ヿ＀-｠])/)) {
    const trimmed = word.trimEnd();
    const w = [...trimmed].reduce((n, c) => n + charWidth(c, bold), 0);
    if (at > 0 && at + w > most) { lines++; at = 0; }
    if (w > most) { const more = Math.ceil(w / most) - 1; lines += more; at = w - more * most; }
    else at += w;
    at += (word.length - trimmed.length) * 0.29;
  }
  return lines;
}

/** The largest size, from `max` down to `min` points, at which every line fits a w x h inch box. */
export function fitType(lines: readonly string[], w: number, h: number, max: number, min: number, o: { bold?: boolean; bulleted?: boolean } = {}): number {
  for (let size = max; size > min; size -= 0.5) {
    const width = w * 72 - (o.bulleted ? size * 1.35 : 0);
    const gap = o.bulleted ? size * 0.42 * Math.max(0, lines.length - 1) : 0;
    const height = lines.reduce((n, l) => n + countLines(l, width, size, o.bold) * size * LINE, 0) + gap;
    if (height <= h * 72) return size;
  }
  return min;
}

/** «3 / 8 · WHY NOW»: which slide this is, and the last section it stands under. */
export function kickerOf(deck: Deck, index: number): string {
  const at = `${index + 1} / ${deck.slides.length}`;
  if (deck.slides[index]?.layout === "section") return at;
  for (let i = index - 1; i >= 0; i--) {
    const s = deck.slides[i];
    if (s.layout !== "section" || !s.title) continue;
    let name = truncate(s.title, 48);
    try { name = name.toLocaleUpperCase(deck.locale); } catch { name = name.toUpperCase(); }
    return `${at} · ${name}`;
  }
  return at;
}

/** Where a stock photograph's credit stands, on every slide that has one. */
export const CREDIT_BOX = { x: EDGE, y: 5.2, w: CANVAS_W - EDGE * 2, h: 0.24, size: 7.5 } as const;

export type LayoutOptions = { rtl: boolean; hasImage: boolean; source?: string };

/** The boxes of slide `index`, back to front. */
export function layoutSlide(deck: Deck, index: number, o: LayoutOptions): LayoutBox[] {
  const slide: Slide = deck.slides[index];
  const full = CANVAS_W - EDGE * 2;
  const out: LayoutBox[] = [];
  const text = (b: Omit<TextBox, "kind">) => { out.push({ kind: "text", ...b }); };
  const kicker = () => text({ id: "kicker", field: null, x: EDGE, y: 0.42, w: full, h: 0.3, size: 9.5, tone: "muted", valign: "middle", lines: [kickerOf(deck, index)] });

  if (slide.layout === "title") {
    if (o.hasImage) {
      out.push({ kind: "image", x: 0, y: 0, w: CANVAS_W, h: CANVAS_H });
      out.push({ kind: "band", x: 0, y: CANVAS_H * 0.5, w: CANVAS_W, h: CANVAS_H * 0.5 });
    }
    const top = o.hasImage ? 3.05 : 1.45;
    text({ id: "title", field: "title", x: EDGE, y: top, w: full, h: 1.35, size: fitType([slide.title], full, 1.35, 38, 18, { bold: true }), bold: true, tone: o.hasImage ? "photo" : "ink", valign: "bottom", lines: [slide.title] });
    if (slide.bullets.length > 0) text({ id: "sub", field: "bullets", x: EDGE, y: top + 1.5, w: full, h: 0.75, size: fitType([slide.bullets[0]], full, 0.75, 17, 10), tone: o.hasImage ? "photoMuted" : "muted", valign: "top", lines: [slide.bullets[0]] });
  } else if (slide.layout === "section") {
    kicker();
    out.push({ kind: "bar", x: EDGE, y: 1.95, w: 0.09, h: 1.45 });
    text({ id: "title", field: "title", x: EDGE + 0.35, y: 1.85, w: full - 0.35, h: 1.65, size: fitType([slide.title], full - 0.35, 1.65, 34, 18, { bold: true }), bold: true, tone: "ink", valign: "middle", lines: [slide.title] });
    if (slide.bullets.length > 0) {
      const line = slide.bullets.join("  ·  ");
      text({ id: "sub", field: "bullets", x: EDGE + 0.35, y: 3.65, w: full - 0.35, h: 1.3, size: fitType([line], full - 0.35, 1.3, 15, 9), tone: "muted", valign: "top", lines: [line] });
    }
  } else if (slide.layout === "quote") {
    kicker();
    const quote = slide.bullets[0] ?? slide.title;
    const words = `“${quote}”`;
    text({ id: slide.bullets[0] ? "sub" : "title", field: slide.bullets[0] ? "bullets" : "title", x: EDGE + 0.4, y: 1.15, w: full - 0.8, h: 2.5, size: fitType([words], full - 0.8, 2.5, 27, 14), italic: true, tone: "ink", valign: "middle", lines: [words] });
    if (slide.bullets[0]) text({ id: "title", field: "title", x: EDGE + 0.4, y: 3.85, w: full - 0.8, h: 0.7, size: fitType([slide.title], full - 0.8, 0.7, 15, 10), tone: "muted", valign: "top", lines: [slide.title] });
  } else if (slide.layout === "chart" && slide.chart) {
    kicker();
    const beside = slide.bullets.length > 0;
    const textW = beside ? 4.1 : full;
    const titleH = beside ? 1.35 : 0.8;
    text({ id: "title", field: "title", x: EDGE, y: 0.85, w: textW, h: titleH, size: fitType([slide.title], textW, titleH, 28, 14, { bold: true }), bold: true, tone: "ink", valign: "top", lines: [slide.title] });
    if (beside) text({ id: "bullets", field: "bullets", x: EDGE, y: 2.35, w: textW, h: 2.6, size: fitType(slide.bullets, textW, 2.6, 16, 9, { bulleted: true }), tone: "body", valign: "top", bulleted: true, lines: slide.bullets });
    const chartX = beside ? EDGE + textW + 0.35 : EDGE;
    const chartW = CANVAS_W - EDGE - chartX;
    const chartTop = beside ? 0.95 : 1.8;
    if (slide.chart.title) text({ id: "chartTitle", field: null, x: chartX, y: chartTop, w: chartW, h: 0.34, size: fitType([slide.chart.title], chartW, 0.34, 11, 7), tone: "muted", valign: "middle", lines: [slide.chart.title] });
    out.push({ kind: "chart", x: chartX, y: chartTop + 0.42, w: chartW, h: 4.85 - chartTop - 0.42 });
    if (o.source) text({ id: "source", field: null, x: EDGE, y: 5.05, w: full, h: 0.34, size: fitType([o.source], full, 0.34, 8, 5.5), tone: "muted", valign: "middle", lines: [o.source] });
  } else if (slide.layout === "image" && o.hasImage) {
    out.push({ kind: "image", x: EDGE, y: 0.5, w: full, h: 3.95 });
    text({ id: "title", field: "title", x: EDGE, y: 4.55, w: full, h: 0.65, size: fitType([slide.title], full, 0.65, 17, 9, { bold: true }), bold: true, tone: "ink", valign: "middle", lines: [slide.title] });
  } else {
    kicker();
    const textW = o.hasImage ? 5 : full;
    text({ id: "title", field: "title", x: EDGE, y: 0.85, w: textW, h: 1.2, size: fitType([slide.title], textW, 1.2, 30, 14, { bold: true }), bold: true, tone: "ink", valign: "top", lines: [slide.title] });
    if (slide.bullets.length > 0) text({ id: "bullets", field: "bullets", x: EDGE, y: 2.2, w: textW, h: 2.85, size: fitType(slide.bullets, textW, 2.85, 18, 8.5, { bulleted: true }), tone: "body", valign: "top", bulleted: true, lines: slide.bullets });
    if (o.hasImage) out.push({ kind: "image", x: EDGE + textW + 0.35, y: 0.85, w: CANVAS_W - EDGE * 2 - textW - 0.35, h: 4.2 });
  }
  // A right-to-left deck is the same slide seen in a mirror.
  return o.rtl ? out.map((b) => ({ ...b, x: CANVAS_W - b.x - b.w })) : out;
}

/** The tallest bar wears the accent: which one, or -1 for none. */
export function tallestPoint(points: readonly { value: number }[]): number {
  let at = -1;
  points.forEach((p, i) => { if (at < 0 || p.value > points[at].value) at = i; });
  return at;
}

/** «Rent of the new place [amount]»: a fact that is missing, written in square brackets by the model, said as its own piece. */
export function splitGaps(text: string): { text: string; gap: boolean }[] {
  return text
    .split(/(\[[^\][]{1,60}\])/)
    .filter(Boolean)
    .map((t) => (/^\[[^\][]{1,60}\]$/.test(t) ? { text: t.slice(1, -1), gap: true } : { text: t, gap: false }));
}
