import type { PDFDocument as PdfLibDocument, PDFFont, PDFPage } from "pdf-lib";
import { byMarks, escapeMarks, needsWords, plainOf, type OfficePiece } from "@/lib/translate/office";

/**
 * A PDF WITH ITS WORDS IN ANOTHER LANGUAGE, ON THE SAME PAGES (the owner's
 * «14. TRANSLATE»: «ίδια διάταξη»; docs/design/approved/06-Translate.png).
 *
 * A PDF has no paragraphs: it is letters at places. Three steps, all in the
 * browser:
 *
 *   1. readPdf finds the lines, the columns and the paragraphs from where the
 *      letters stand (pdf.js), with their size, weight and colour.
 *   2. The letters are taken OUT of the page's own drawing instructions
 *      (`withoutText`), not covered with a white box: what was behind them (a
 *      photo, a coloured band, the lines of a table) is as it was.
 *   3. The new words are written at the same places, wrapped in the same width and
 *      made a little smaller only where the other language is longer.
 *
 * A PAGE THAT IS A PHOTOGRAPH OF WORDS HAS NO LETTERS to find: it is said so
 * (`scanned`) and nothing is pretended.
 *
 * scripts/tests/translate-pdf.test.mjs runs it in Node on real files.
 */
type Look = { bold: boolean; italic: boolean; color: string };
type Run = { text: string; x: number; x1: number; y: number; size: number; look: Look };
type Line = { runs: Run[]; x: number; x1: number; y: number; size: number };
export type PdfBlock = {
  page: number;
  /** From the page's own bottom left, in points. */
  x: number; y: number; w: number; h: number;
  size: number; leading: number; lines: number;
  align: "left" | "right" | "center";
  /** Where its words end on a page that reads right to left. */
  edge: number;
  /** How far it may grow: to the sides before the next words, down before the next block, and inside a cell up to its top line. */
  room: { left: number; right: number; below: number; above: number };
  looks: Look[];
  piece: number | null;
  text: string;
};
export type PdfPageSize = { width: number; height: number; turned: boolean };
/** Words written at an angle (a watermark, the name of a chart's axis): put back as they were. */
type Sideways = { page: number; text: string; x: number; y: number; size: number; angle: number; look: Look };
export type PdfPlan = { bytes: Uint8Array; pages: PdfPageSize[]; blocks: PdfBlock[]; pieces: OfficePiece[]; sideways: Sideways[]; scanned: number[] };

type Item = { str: string; transform: number[]; width: number; fontName: string };
type PdfJs = {
  getDocument: (o: Record<string, unknown>) => { promise: Promise<PdfJsDocument>; destroy: () => Promise<void> };
  OPS: Record<string, number>;
};
export type PdfJsDocument = { numPages: number; getPage: (n: number) => Promise<PdfJsPage> };
export type PdfJsPage = {
  view: number[]; rotate: number;
  getViewport: (o: { scale: number }) => { width: number; height: number };
  getTextContent: () => Promise<{ items: unknown[] }>;
  getOperatorList: () => Promise<{ fnArray: number[]; argsArray: unknown[] }>;
  commonObjs: { has: (n: string) => boolean; get: (n: string) => { name?: string; bold?: boolean; italic?: boolean; black?: boolean } };
  render: (o: Record<string, unknown>) => { promise: Promise<void>; cancel: () => void };
};

type Rect = { x: number; x1: number; bottom: number; top: number };
const times = (a: number[], b: number[]) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

/** Where each piece of text begins on the page, and in what colour; and whether the page is one picture with letters hidden under it. */
function inks(ops: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>, page: PdfPageSize): { inks: { x: number; y: number; color: string }[]; pictures: Rect[]; drawn: Rect[]; hidden: boolean } {
  let ctm = [1, 0, 0, 1, 0, 0];
  let color = "#000000";
  let text = [1, 0, 0, 1, 0, 0];
  let line = text;
  let leading = 0;
  let mode = 0;
  let shown = 0;
  let unseen = 0;
  let picture = false;
  const pictures: Rect[] = [];
  const drawn: Rect[] = [];
  const PAINTS = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const stack: { ctm: number[]; color: string; mode: number }[] = [];
  const out: { x: number; y: number; color: string }[] = [];
  const move = (x: number, y: number) => { line = times(line, [1, 0, 0, 1, x, y]); text = line; };
  ops.fnArray.forEach((fn, i) => {
    const args = (ops.argsArray[i] ?? []) as never[] & { [n: number]: unknown };
    const num = (n: number) => Number(args[n]);
    if (fn === OPS.save || fn === OPS.paintFormXObjectBegin) {
      stack.push({ ctm, color, mode });
      const m = fn === OPS.save ? null : (args[0] as unknown as number[] | null);
      if (m) ctm = times(ctm, Array.from(m));
    } else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) {
      const was = stack.pop();
      if (was) ({ ctm, color, mode } = was);
    } else if (fn === OPS.transform) ctm = times(ctm, [0, 1, 2, 3, 4, 5].map(num));
    else if (fn === OPS.beginText) { text = [1, 0, 0, 1, 0, 0]; line = text; }
    else if (fn === OPS.setTextMatrix) {
      const m = (args.length === 1 ? Array.from(args[0] as unknown as number[]) : [0, 1, 2, 3, 4, 5].map(num));
      text = m; line = m;
    } else if (fn === OPS.moveText) move(num(0), num(1));
    else if (fn === OPS.setLeadingMoveText) { leading = -num(1); move(num(0), num(1)); }
    else if (fn === OPS.setLeading) leading = num(0);
    else if (fn === OPS.nextLine) move(0, -leading);
    else if (fn === OPS.setTextRenderingMode) mode = num(0);
    else if (fn === OPS.setFillRGBColor) color = typeof args[0] === "string" ? (args[0] as unknown as string) : `#${[0, 1, 2].map((n) => Math.round(num(n)).toString(16).padStart(2, "0")).join("")}`;
    else if (fn === OPS.showText) {
      const at = times(ctm, text);
      shown++;
      if (mode === 3) unseen++;
      out.push({ x: at[4], y: at[5], color });
    } else if (fn === OPS.constructPath && PAINTS.has(num(0)) && args[2]) {
      // The lines of a table and the boxes words are written in: [which way it is painted, the path, its outer box].
      const [ax, ay, bx, by] = Array.from(args[2] as unknown as ArrayLike<number>);
      const corners = [[ax, ay], [bx, ay], [ax, by], [bx, by]].map(([x, y]) => times(ctm, [1, 0, 0, 1, x, y]));
      const xs = corners.map((m) => m[4]);
      const ys = corners.map((m) => m[5]);
      const shape = { x: Math.min(...xs), x1: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
      if (Object.values(shape).every(Number.isFinite)) drawn.push(shape);
    } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
      if (Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]) > page.width * page.height * 0.7) picture = true;
      const xs = [ctm[4], ctm[4] + ctm[0], ctm[4] + ctm[2], ctm[4] + ctm[0] + ctm[2]];
      const ys = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
      pictures.push({ x: Math.min(...xs), x1: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) });
    }
  });
  return { inks: out, pictures, drawn, hidden: picture && shown > 0 && unseen >= shown * 0.9 };
}

const oneLook = (a: Look, b: Look) => a.bold === b.bold && a.italic === b.italic && a.color === b.color;
const near = (a: number, b: number, most: number) => Math.abs(a - b) <= most;

/** The letters of one page as lines, cut where a column ends. */
function linesOf(items: readonly Run[]): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Run[][] = [];
  for (const r of sorted) {
    const row = rows.find((w) => near(w[0].y, r.y, Math.max(w[0].size, r.size) * 0.3));
    if (row) row.push(r);
    else rows.push([r]);
  }
  const lines: Line[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    // A line stretched to both edges has wide gaps, all alike, between single words: they are its spaces and not columns.
    const high = Math.max(...row.map((r) => r.size));
    const gaps = row.slice(1).map((r, i) => r.x - row[i].x1).filter((g) => g > high * 0.4).sort((a, b) => a - b);
    const usual = gaps.length >= 3 ? gaps[Math.floor(gaps.length / 2)] : 0;
    const stretched = usual > 0 && usual < high * 2.2 && row.filter((r) => !/\s/.test(r.text.trim())).length > row.length * 0.6;
    const column = Math.max(high * 1.1, stretched ? usual * 1.7 : 0);
    let now: Run[] = [];
    const end = () => {
      if (now.length > 0 && now.some((r) => r.text.trim())) {
        const size = Math.max(...now.map((r) => r.size));
        lines.push({ runs: now, x: now[0].x, x1: now[now.length - 1].x1, y: now[0].y, size });
      }
      now = [];
    };
    for (const r of row) {
      const last = now[now.length - 1];
      if (!last) { if (r.text.trim()) now.push({ ...r }); continue; }
      const gap = r.x - last.x1;
      if (gap > column) { end(); if (r.text.trim()) now.push({ ...r }); continue; }
      const space = gap > last.size * 0.14 && !/\s$/.test(last.text) && !/^\s/.test(r.text) ? " " : "";
      if (oneLook(last.look, r.look) || !r.text.trim()) { last.text += space + r.text; last.x1 = Math.max(last.x1, r.x1); last.size = Math.max(last.size, r.size); }
      else { last.text += space; now.push({ ...r }); }
    }
    end();
  }
  return lines;
}

const words = (l: Line) => l.runs.map((r) => r.text).join("");
const BULLET = /^\s*(?:[•▪‣◦●○■□–—-]|\d{1,3}[.)]|[a-zα-ω][.)])\s/iu;

/** Lines that are one paragraph, together. */
function blocksOf(lines: readonly Line[], pictures: readonly Rect[], drawn: readonly Rect[], page: PdfPageSize, n: number): Omit<PdfBlock, "piece" | "text">[] & { parts?: never } {
  const left = new Set(lines);
  const groups: Line[][] = [];
  const byPlace = [...lines].sort((a, b) => b.y - a.y || a.x - b.x);
  for (const first of byPlace) {
    if (!left.has(first)) continue;
    // First every line that stands under the one before it as the lines of a paragraph do.
    const chain = [first];
    for (;;) {
      const last = chain[chain.length - 1];
      const next = byPlace.find((l) => left.has(l) && !chain.includes(l) && l.y < last.y && last.y - l.y <= last.size * 1.75 && near(l.size, last.size, last.size * 0.08) && (near(l.x, first.x, last.size * 0.5) || near(l.x, last.x, last.size * 0.5) || near((l.x + l.x1) / 2, (last.x + last.x1) / 2, last.size * 0.35)) && l.x < last.x1 && l.x1 > last.x);
      if (!next) break;
      if (chain.length > 1 && !near(last.y - next.y, chain[chain.length - 2].y - last.y, last.size * 0.25)) break;
      chain.push(next);
    }
    // Then where one of them ends. A list whose signs are drawn and not written: each line begins anew, and none asks for more.
    const list = chain.length >= 3 && chain.slice(1).every((l) => /^\s*[\p{Lu}\p{N}]/u.test(words(l))) && chain.slice(0, -1).every((l) => !/[,;:·–-]\s*$/.test(words(l)));
    if (list) {
      for (const l of chain) { left.delete(l); groups.push([l]); }
      continue;
    }
    const group = [first];
    for (const next of chain.slice(1)) {
      const last = group[group.length - 1];
      if (BULLET.test(words(next))) break;
      // The line before had room for the next one's first word: whoever wrote it ended the paragraph there.
      const centred = !near(next.x, last.x, last.size * 0.5);
      const right = Math.max(...chain.map((l) => l.x1));
      const text = words(next).trim();
      const firstWord = text.split(/\s/)[0];
      const width = ((next.x1 - next.x) * (firstWord.length + 1)) / Math.max(1, text.length);
      if (!centred && last.x1 + width < right - last.size * 0.5) break;
      if (!oneLook(next.runs[0].look, last.runs[last.runs.length - 1].look) && next.runs.length === 1 && last.runs.length === 1) break;
      group.push(next);
    }
    for (const l of group) left.delete(l);
    groups.push(group);
  }
  const box = (g: Line[]) => ({ x: Math.min(...g.map((l) => l.x)), x1: Math.max(...g.map((l) => l.x1)), top: g[0].y + g[0].size * 0.8, bottom: g[g.length - 1].y - g[g.length - 1].size * 0.25 });
  const boxes = groups.map(box);
  const margin = Math.max(18, Math.min(...boxes.map((b) => b.x)));
  // Upright lines, level lines, and boxes that hold words but are not the page itself.
  const upright = drawn.filter((d) => d.x1 - d.x <= 3 && d.top - d.bottom >= 6);
  const level = drawn.filter((d) => d.top - d.bottom <= 3 && d.x1 - d.x >= 12);
  const held = drawn.filter((d) => d.x1 - d.x > 12 && d.top - d.bottom > 6 && (d.x1 - d.x < page.width * 0.95 || d.top - d.bottom < page.height * 0.5));
  return groups.map((g, i) => {
    const b = boxes[i];
    const size = g[0].size;
    // A picture stands in the way like words do, unless the words are written on it.
    const beside = [...boxes.filter((_, j) => j !== i), ...pictures.filter((o) => o.x >= b.x1 - 1 || o.x1 <= b.x + 1)].filter((o) => o.top > b.bottom + 1 && o.bottom < b.top - 1);
    const around = held.filter((d) => d.x <= b.x + 1 && d.x1 >= b.x1 - 1 && d.top >= b.top - size * 0.3 && d.bottom <= b.bottom + size * 0.3);
    const walls = upright.filter((d) => d.top > b.bottom + 1 && d.bottom < b.top - 1);
    const wallRight = Math.min(...around.map((d) => d.x1), ...walls.filter((d) => d.x >= b.x1 - 1).map((d) => d.x));
    const wallLeft = Math.max(...around.map((d) => d.x), ...walls.filter((d) => d.x1 <= b.x + 1).map((d) => d.x1));
    const floor = Math.max(...around.map((d) => d.bottom), ...level.filter((d) => d.top <= b.bottom + 1 && d.x < b.x1 && d.x1 > b.x).map((d) => d.top));
    const over = boxes.filter((o, j) => j !== i && o.bottom > b.top - 1 && o.x < b.x1 && o.x1 > b.x).map((o) => o.bottom);
    const ceiling = Math.min(...over, ...around.map((d) => d.top), ...level.filter((d) => d.bottom >= b.top - size * 0.2 && d.x < b.x1 && d.x1 > b.x).map((d) => d.bottom));
    const closed = Number.isFinite(wallLeft) && Number.isFinite(wallRight) && Number.isFinite(ceiling) && Number.isFinite(floor);
    const right = Math.max(b.x1, Math.min(page.width - margin, wallRight - size * 0.35, ...beside.filter((o) => o.x >= b.x1 - 1).map((o) => o.x - size * 0.6)));
    const leftEdge = Math.max(margin, wallLeft + size * 0.35, ...beside.filter((o) => o.x1 <= b.x + 1).map((o) => o.x1 + size * 0.6));
    const under = [...boxes.filter((_, j) => j !== i), ...pictures].filter((o) => o.top < b.bottom + 1 && o.x < b.x1 && o.x1 > b.x);
    const below = Math.min(under.length > 0 ? b.bottom - Math.max(...under.map((o) => o.top)) : b.bottom - 24, b.bottom - floor);
    // Where the words end when the page reads right to left: as far from the right line of the cell as they are from the left one, or where their column ends.
    const cell = Number.isFinite(wallRight) && Number.isFinite(wallLeft) ? wallRight - (b.x - wallLeft) : null;
    const edge = cell !== null && cell >= b.x1 ? Math.min(right, cell) : Math.max(b.x1, ...boxes.filter((o) => near(o.x, b.x, 1.5) && o.x1 <= right + 1).map((o) => o.x1));
    // Another block that starts where this one starts, or ends where it ends, says which side it is held by.
    const starts = boxes.filter((o, j) => j !== i && near(o.x, b.x, 1.5)).length;
    const ends = boxes.filter((o, j) => j !== i && near(o.x1, b.x1, 1.5)).length;
    const middle = near((b.x + b.x1) / 2, page.width / 2, 3) && b.x > margin + size;
    const inner = g.length > 1 && !g.every((l) => near(l.x, g[0].x, size * 0.5)) && g.every((l) => near((l.x + l.x1) / 2, (b.x + b.x1) / 2, size * 0.5));
    const inCell = closed && near(b.x - wallLeft, wallRight - b.x1, 1.5) && b.x - wallLeft > size;
    const align = inner || inCell || (middle && starts === 0) ? ("center" as const) : ends > starts && b.x > margin + size * 2 ? ("right" as const) : ("left" as const);
    return {
      page: n, x: b.x, y: b.bottom, w: b.x1 - b.x, h: b.top - b.bottom, size,
      leading: g.length > 1 ? (g[0].y - g[g.length - 1].y) / (g.length - 1) : size * 1.25,
      lines: g.length, align, edge,
      room: { left: Math.max(0, b.x - leftEdge), right: Math.max(0, right - b.x1), below: Math.max(0, below), above: closed ? Math.max(0, ceiling - b.top - size * 0.1) : 0 },
      looks: [],
      group: g,
    } as unknown as Omit<PdfBlock, "piece" | "text">;
  });
}


export async function readPdf(pdfjs: PdfJs, bytes: Uint8Array): Promise<PdfPlan> {
  // pdf.js takes the bytes it is given for itself: it gets a copy.
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: false, verbosity: 0, fontExtraProperties: true });
  const doc = await task.promise;
  const plan: PdfPlan = { bytes, pages: [], blocks: [], pieces: [], sideways: [], scanned: [] };
  const known = new Map<string, number>();
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const [x0, y0, x1, y1] = page.view;
      const onPage = (o: Rect): Rect => ({ x: o.x - x0, x1: o.x1 - x0, bottom: o.bottom - y0, top: o.top - y0 });
      const size: PdfPageSize = { width: x1 - x0, height: y1 - y0, turned: page.rotate % 360 !== 0 };
      plan.pages.push(size);
      const ops = await page.getOperatorList();
      const { inks: ink, pictures, drawn, hidden } = inks(ops, pdfjs.OPS, size);
      const content = await page.getTextContent();
      const runs: Run[] = [];
      const sideways: Sideways[] = [];
      for (const raw of content.items) {
        const it = raw as Item;
        if (typeof it?.str !== "string" || !it.transform) continue;
        const [a, b, c, d, e, f] = it.transform;
        const high = Math.hypot(c, d);
        // A space of its own is only the gap between two words, or two columns: the places say which.
        if (!it.str.trim() || high < 1) continue;
        const font = page.commonObjs.has(it.fontName) ? page.commonObjs.get(it.fontName) : null;
        const name = font?.name ?? "";
        const close = ink.filter((o) => near(o.y, f, high * 0.3) && o.x <= e + 1).sort((p, q) => q.x - p.x)[0];
        const look: Look = { bold: Boolean(font?.bold || font?.black) || /bold|black|heavy|semibold|demi/i.test(name), italic: Boolean(font?.italic) || /italic|oblique/i.test(name), color: close?.color ?? "#000000" };
        // Words at an angle keep their place and their language: nothing here could wrap them.
        if (Math.abs(b) > 0.01 * Math.abs(a || 1) || a < 0) {
          if (it.str.trim()) sideways.push({ page: n, text: it.str, x: e - x0, y: f - y0, size: high, angle: (Math.atan2(b, a) * 180) / Math.PI, look });
          continue;
        }
        runs.push({ text: it.str, x: e - x0, x1: e - x0 + it.width, y: f - y0, size: high, look });
      }
      // Letters whose meaning the file does not say come out as signs nobody can read: such a page is read by eye only.
      const letters = runs.map((r) => r.text).join("");
      const unknown = (letters.match(/[\ufffd\ue000-\uf8ff\u0001-\u0008]/g) ?? []).length > letters.length * 0.2;
      if (hidden || unknown || (runs.every((r) => !r.text.trim()) && ops.fnArray.some((fn) => fn === pdfjs.OPS.paintImageXObject))) {
        plan.scanned.push(n);
        continue;
      }
      plan.sideways.push(...sideways);
      for (const made of blocksOf(linesOf(runs), pictures.map(onPage), drawn.map(onPage), size, n)) {
        const { group, ...block } = made as unknown as PdfBlock & { group: Line[] };
        const parts: { text: string; look: Look }[] = [];
        group.forEach((l, i) => {
          for (const r of l.runs) {
            const last = parts[parts.length - 1];
            if (last && oneLook(last.look, r.look)) last.text += r.text;
            else parts.push({ text: r.text, look: r.look });
          }
          if (i === group.length - 1) return;
          const last = parts[parts.length - 1];
          // A word cut at the end of a line is put together again.
          if (/\p{L}-$/u.test(last.text) && /^\s*\p{Ll}/u.test(words(group[i + 1]))) last.text = last.text.slice(0, -1);
          else if (!/\s$/.test(last.text)) last.text += " ";
        });
        const all = parts.map((p) => p.text).join("").trim();
        if (!all) continue;
        let piece: number | null = null;
        if (needsWords(all)) {
          const marked = parts.length > 1;
          const text = marked ? parts.map((p, i) => `<${i + 1}>${escapeMarks(p.text)}</${i + 1}>`).join("") : all;
          const id = `${marked ? "m" : "p"}${text}`;
          piece = known.get(id) ?? plan.pieces.push({ text, marked }) - 1;
          known.set(id, piece);
        }
        plan.blocks.push({ ...block, looks: parts.map((p) => p.look), piece, text: parts.length > 1 ? parts.map((p, i) => `<${i + 1}>${escapeMarks(p.text)}</${i + 1}>`).join("") : all });
      }
    }
  } finally {
    await task.destroy();
  }
  return plan;
}

const SHOW = new Set(["Tj", "TJ", "'", '"']);
/**
 * A page's drawing instructions without the ones that show letters. Everything
 * else is copied as it stands, a picture written inside them too.
 */
export function withoutText(source: string): string {
  let out = "";
  let keep = 0;
  let from = 0;
  let i = 0;
  const n = source.length;
  const white = (c: string) => c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\f" || c === "\0";
  const delim = "()<>[]{}/%";
  while (i < n) {
    const c = source[i];
    if (white(c)) { i++; continue; }
    if (c === "%") { while (i < n && source[i] !== "\n" && source[i] !== "\r") i++; continue; }
    if (c === "(") {
      let depth = 0;
      for (; i < n; i++) {
        if (source[i] === "\\") i++;
        else if (source[i] === "(") depth++;
        else if (source[i] === ")" && --depth === 0) { i++; break; }
      }
      continue;
    }
    if (c === "<" && source[i + 1] !== "<") { const end = source.indexOf(">", i); i = end < 0 ? n : end + 1; continue; }
    if (c === "<" || (c === ">" && source[i + 1] === ">")) { i += 2; continue; }
    if (c === "/") { i++; while (i < n && !white(source[i]) && !delim.includes(source[i])) i++; continue; }
    if (delim.includes(c)) { i++; continue; }
    const start = i;
    while (i < n && !white(source[i]) && !delim.includes(source[i])) i++;
    const word = source.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$|^(?:true|false|null)$/.test(word)) continue;
    if (word === "ID") {
      // A picture's own bytes: they end at EI with white round it.
      const end = /[\s\0]EI(?=[\s\0]|$)/g;
      end.lastIndex = i + 1;
      const m = end.exec(source);
      i = m ? m.index + m[0].length : n;
      from = i;
      continue;
    }
    if (SHOW.has(word)) {
      out += source.slice(keep, from);
      keep = i;
    }
    from = i;
  }
  return out + source.slice(keep);
}

const latin = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const bytesOf = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };

type PdfLib = typeof import("pdf-lib");

/** The letters out of every page and of whatever its pages draw from elsewhere (a letterhead, a repeated band). */
function takeText(lib: PdfLib, doc: PdfLibDocument, pages: ReadonlySet<number>): void {
  const { PDFName, PDFDict, PDFArray, PDFRawStream, PDFStream, decodePDFRawStream } = lib;
  const done = new Set<unknown>();
  const open = (s: unknown): string | null => {
    if (s instanceof PDFRawStream) { try { return latin(decodePDFRawStream(s).decode()); } catch { return null; } }
    return null;
  };
  const inside = (resources: unknown) => {
    if (!(resources instanceof PDFDict)) return;
    const objects = resources.lookup(PDFName.of("XObject"));
    if (!(objects instanceof PDFDict)) return;
    for (const [, ref] of objects.entries()) {
      if (done.has(ref)) continue;
      done.add(ref);
      const form = doc.context.lookup(ref);
      if (!(form instanceof PDFStream) || form.dict.lookup(PDFName.of("Subtype")) !== PDFName.of("Form")) continue;
      inside(form.dict.lookup(PDFName.of("Resources")));
      const text = open(form);
      if (text === null) continue;
      const dict = Object.fromEntries(form.dict.entries().filter(([k]) => !["/Filter", "/DecodeParms", "/Length"].includes(k.toString())).map(([k, v]) => [k.toString().slice(1), v]));
      const next = doc.context.flateStream(bytesOf(withoutText(text)), dict as never);
      if (ref instanceof lib.PDFRef) doc.context.assign(ref, next);
    }
  };
  doc.getPages().forEach((page, i) => {
    if (pages.has(i + 1)) return;
    inside(page.node.Resources());
    const contents = page.node.Contents();
    const parts = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : contents ? [contents] : [];
    const text = parts.map(open);
    if (text.some((t) => t === null)) throw new Error("unreadable_page");
    // One drawing in several files is one drawing: an instruction may begin in one and end in the next.
    const whole = withoutText(text.join("\n"));
    page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(bytesOf(`q\n${whole}\nQ\n`))));
  });
}

/** `more`: the letters the first four do not have (Chinese and Japanese, or Arabic). */
export type PdfFonts = { regular: Uint8Array; bold: Uint8Array; italic: Uint8Array; boldItalic: Uint8Array; more: Uint8Array | null; rtl: boolean };
type Word = { text: string; look: number; space: boolean };
type Face = { font: PDFFont; has: Set<number> };

const CJK = /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/;
/** Words with the look each has; in Chinese and Japanese a line may break after any sign. */
function wordsOf(texts: readonly string[]): Word[] {
  const out: Word[] = [];
  let space = false;
  texts.forEach((text, look) => {
    for (const bit of text.split(/(\s+)/)) {
      if (!bit) continue;
      if (/^\s+$/.test(bit)) { space = true; continue; }
      for (const w of CJK.test(bit) ? bit.match(/[\u2e80-\u9fff\uff00-\uffef][、。，．！？）」』】]*|[^\u2e80-\u9fff\uff00-\uffef]+/g) ?? [bit] : [bit]) {
        out.push({ text: w, look, space });
        space = false;
      }
    }
  });
  return out;
}

const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
/** The words of a right-to-left line in the order the eye meets them from the left: numbers and Latin names keep theirs. */
export function visual<T extends { text: string }>(line: readonly T[]): T[] {
  // A price alone has nothing to turn.
  if (!line.some((w) => RTL_LETTER.test(w.text))) return [...line];
  const out: T[] = [];
  let run: T[] = [];
  for (const w of line) {
    // A sign goes with the number before it («2,40 €»), and otherwise with the sentence.
    if (RTL_LETTER.test(w.text) || (run.length === 0 && !/[\p{L}\p{N}]/u.test(w.text))) { out.unshift(...run); run = []; out.unshift(w); }
    else run.push(w);
  }
  out.unshift(...run);
  return out;
}

/**
 * THE WRITER'S CUT-DOWN FONT LOSES LETTERS: it keeps each letter's drawing at an
 * address that has to be even, and writes drawings of odd length one after the
 * other, so every letter after such a one is looked for a byte too early and is
 * not drawn (@pdf-lib/fontkit 1.1.1, seen 2027-01-02: «Price list» came out as
 * «r ce l s»). Each drawing is rounded up here. scripts/tests/translate-pdf.test.mjs
 * fails without it.
 */
function evenOut(font: PDFFont): PDFFont {
  const subset = (font as unknown as { embedder?: { subset?: { glyf?: Uint8Array[]; offset: number; _addGlyph?: (id: number) => number } } }).embedder?.subset;
  const add = subset?._addGlyph;
  if (!subset || !add) return font;
  subset._addGlyph = function (id: number) {
    const at = add.call(subset, id);
    const drawing = subset.glyf![at];
    const short = (4 - (drawing.length % 4)) % 4;
    if (short > 0) {
      const whole = new Uint8Array(drawing.length + short);
      whole.set(drawing);
      // The library writes it with a method its own kind of bytes has.
      Object.setPrototypeOf(whole, Object.getPrototypeOf(drawing));
      subset.glyf![at] = whole;
      subset.offset += short;
    }
    return at;
  };
  return font;
}

/** The PDF in the other language. A block with no translation is written again in its own words. */
export async function writePdf(lib: PdfLib, fontkit: unknown, plan: PdfPlan, translations: readonly (string | null | undefined)[], fonts: PdfFonts): Promise<{ bytes: Uint8Array; kept: number; places: { piece: number; page: number; x: number; y: number; w: number; h: number }[] }> {
  const doc = await lib.PDFDocument.load(plan.bytes, { updateMetadata: false });
  doc.registerFontkit(fontkit as never);
  const scanned = new Set(plan.scanned);
  takeText(lib, doc, scanned);
  const made = new Map<string, Face>();
  const face = async (key: "regular" | "bold" | "italic" | "boldItalic" | "more", bytes: Uint8Array): Promise<Face> => {
    if (!made.has(key)) { const font = evenOut(await doc.embedFont(bytes, { subset: true })); made.set(key, { font, has: new Set(font.getCharacterSet()) }); }
    return made.get(key)!;
  };
  const fontFor = async (look: Look) => { const key = look.bold ? (look.italic ? "boldItalic" : "bold") : look.italic ? "italic" : "regular"; return face(key, fonts[key]); };
  const writes = (f: Face, text: string) => [...text].every((c) => f.has.has(c.codePointAt(0)!));
  /** The first face that has every letter of the word: a Greek name keeps its letters in a Chinese page. */
  const facesFor = async (looks: readonly Look[], texts: readonly string[]) => {
    const own = await Promise.all(looks.map(fontFor));
    const more = fonts.more && texts.some((t, i) => !writes(own[i] ?? own[0], t.replace(/\s/g, ""))) ? await face("more", fonts.more) : null;
    return (w: { text: string; look: number }) => (more && !writes(own[w.look], w.text) && (writes(more, w.text) || [...w.text].filter((c) => more.has.has(c.codePointAt(0)!)).length > w.text.length / 2) ? more.font : own[w.look].font);
  };
  const ink = (c: string) => lib.rgb(parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255);
  for (const s of plan.sideways) {
    const page = doc.getPage(s.page - 1);
    const origin = page.getCropBox();
    page.drawText(s.text, { x: origin.x + s.x, y: origin.y + s.y, size: s.size, rotate: lib.degrees(s.angle), font: (await facesFor([s.look], [s.text]))({ text: s.text, look: 0 }), color: ink(s.look.color) });
  }
  const places: { piece: number; page: number; x: number; y: number; w: number; h: number }[] = [];
  const kept = new Set<number>();
  for (const b of plan.blocks) {
    const page: PDFPage = doc.getPage(b.page - 1);
    const given = b.piece === null ? null : translations[b.piece];
    const ok = typeof given === "string" && given.trim() !== "";
    if (b.piece !== null && !ok) kept.add(b.piece);
    const source = ok ? given : b.text;
    const shares = b.looks.length > 1 ? byMarks(source, b.looks.length) : null;
    const texts = shares ?? [plainOf(source)];
    const faceOf = await facesFor(b.looks, texts);
    const list = wordsOf(texts).map((w) => ({ ...w, font: faceOf(w) }));
    type Placed = (typeof list)[number];
    const wide = (w: Placed, size: number) => w.font.widthOfTextAtSize(w.text, size);
    const blank = (w: Placed, size: number) => w.font.widthOfTextAtSize(" ", size);
    const width = b.align === "left" ? b.w + b.room.right : b.align === "right" ? b.w + b.room.left : b.w + 2 * Math.min(b.room.left, b.room.right);
    // One line may stretch to the next words; a paragraph keeps the width it had.
    const most = b.lines > 1 ? Math.max(b.w * 1.02, 1) : Math.max(width, b.w);
    const wrap = (size: number) => {
      const lines: Placed[][] = [];
      let now: Placed[] = [];
      let used = 0;
      for (const w of list) {
        const gap = now.length > 0 && w.space ? blank(w, size) : 0;
        const need = wide(w, size);
        if (now.length > 0 && used + gap + need > most) { lines.push(now); now = []; used = 0; }
        now.push(w);
        used += (now.length > 1 ? gap : 0) + need;
      }
      if (now.length > 0) lines.push(now);
      return lines;
    };
    let size = b.size;
    let lines = wrap(size);
    // In a cell the words grow both ways from their middle.
    const rise = (extra: number) => Math.min(b.room.above, Math.max(0, extra) / 2);
    const fits = (count: number, at: number) => {
      const extra = (count - b.lines) * b.leading * (at / b.size);
      return count <= b.lines || extra - rise(extra) <= Math.max(0, b.room.below - b.size * (b.room.above > 0 ? 0.05 : 0.3));
    };
    while (!(fits(lines.length, size) && lines.every((l) => l.length > 1 || wide(l[0], size) <= most)) && size > b.size * 0.6) {
      size = Math.max(b.size * 0.6, size - b.size * 0.04);
      lines = wrap(size);
    }
    const leading = b.leading * (size / b.size);
    const origin = page.getCropBox();
    const x = origin.x + b.x;
    let y = origin.y + b.y + b.h - b.size * 0.8 + rise((lines.length - b.lines) * leading);
    const top = y;
    let left = Infinity;
    let right = -Infinity;
    for (const l of lines) {
      const gapOf = (w: Placed, at: number) => (at > 0 && w.space ? blank(w, size) : 0);
      const total = l.reduce((s, w, i) => s + gapOf(w, i) + wide(w, size), 0);
      // Right to left, what was held by its left edge is held by the right edge of its column, and never starts before it did.
      let at = b.align === "right" ? x + b.w - total : b.align === "center" ? x + (b.w - total) / 2 : fonts.rtl ? Math.max(x, origin.x + b.edge - total) : x;
      left = Math.min(left, at);
      right = Math.max(right, at + total);
      const order = fonts.rtl ? visual(l) : l;
      order.forEach((w, i) => {
        // In a turned line the space belongs to the word before it in reading, which now stands after it.
        const gap = i === 0 ? 0 : fonts.rtl ? (order[i - 1].space || w.space ? blank(w, size) : 0) : gapOf(w, i);
        at += gap;
        page.drawText(w.text, { x: at, y, size, font: w.font, color: ink(b.looks[w.look].color) });
        at += wide(w, size);
      });
      y -= leading;
    }
    if (b.piece !== null) places.push({ piece: b.piece, page: b.page, x: left - origin.x, y: y + leading - size * 0.25 - origin.y, w: right - left, h: top - (y + leading) + size * 1.05 });
  }
  return { bytes: await doc.save(), kept: kept.size, places };
}
