/**
 * A BOARD GOES OUT (docs/QUEUE.md WB50.4; the switch "board-out"): as a page to print, and as slides.
 *
 * THE SLIDES ARE MADE BY RULE, from what is joined to what, and say only what is written on the board: boxes
 * in a row are numbered steps, a box with boxes under it is a slide with them as its lines, what is joined
 * to nothing is a list. No model, no charge.
 *
 * Pure: scripts/tests/board-out.test.mjs runs it.
 */
import { MAX_BULLETS, MAX_BULLET_CHARS, MAX_SLIDES, MAX_TITLE_CHARS, type Deck, type Slide } from "@/lib/presentations/deck";
import type { Board, Item } from "@/lib/whiteboard/board";
import { truncate } from "@/lib/text/truncate";

const cut = (s: string, n: number) => truncate(s.replace(/\s+/g, " ").trim(), n);
const slide = (title: string, bullets: string[], layout: Slide["layout"] = "bullets"): Slide => ({ layout, title: cut(title, MAX_TITLE_CHARS), bullets: bullets.map((b) => cut(b, MAX_BULLET_CHARS)), notes: "", imageQuery: null, image: null });
/** So many lines to a slide; where there are more, the title says which one it is. */
function spread(title: string, lines: string[]): Slide[] {
  const pages = Math.ceil(lines.length / MAX_BULLETS);
  return Array.from({ length: pages }, (_, i) => slide(pages > 1 ? `${cut(title, MAX_TITLE_CHARS - 8)} (${i + 1}/${pages})` : title, lines.slice(i * MAX_BULLETS, (i + 1) * MAX_BULLETS)));
}
/** As a page is read: by rows, and each from its start. Boxes whose tops are near are one row. */
const asRead = (a: Item, b: Item) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x);

export function boardToDeck(board: Board, untitled: string, locale: string): { deck: Deck; /** Slides that did not fit. */ left: number } | null {
  const boxes = board.items.filter((i) => i.kind !== "arrow" && i.text.trim() !== "").sort(asRead), by = new Map(boxes.map((b) => [b.id, b]));
  if (boxes.length === 0) return null;
  const next = new Map<string, { to: Item; said: string }[]>(), into = new Map<string, number>();
  for (const a of board.items) {
    const from = by.get(a.from ?? ""), to = by.get(a.to ?? "");
    if (a.kind !== "arrow" || !from || !to || from === to || next.get(from.id)?.some((n) => n.to === to)) continue;
    next.set(from.id, [...(next.get(from.id) ?? []), { to, said: a.text.trim() }]);
    into.set(to.id, (into.get(to.id) ?? 0) + 1);
  }
  const title = board.title.trim() || untitled, out = (b: Item) => next.get(b.id) ?? [], seen = new Set<string>(), slides: Slide[] = [];
  /** Everything that is reached from one box, in the order it is reached. */
  const reach = (root: Item): Item[] => { const all: Item[] = [], wait = [root]; while (wait.length) { const b = wait.shift()!; if (seen.has(b.id)) continue; seen.add(b.id); all.push(b); wait.push(...out(b).map((n) => n.to)); } return all; };
  const joined = boxes.filter((b) => out(b).length > 0 || into.has(b.id));
  // From where nothing comes before; and where everything goes round, from the first on the page.
  for (const root of [...joined.filter((b) => !into.has(b.id)), ...joined]) {
    if (seen.has(root.id)) continue;
    const all = reach(root), name = joined.every((b) => seen.has(b.id)) && slides.length === 0 ? title : root.text;
    const inRow = all.every((b) => out(b).length <= 1), asks = all.some((b) => b.kind === "diamond");
    if (inRow || asks) slides.push(...spread(name, all.map((b, i) => `${i + 1}. ${b.text}${out(b).length > 1 ? ` ${out(b).map((n) => `${n.said ? `${n.said}: ` : ""}${n.to.text}`).join(" · ")}` : ""}`)));
    else for (const b of all) if (out(b).length > 0) slides.push(...spread(b.text, out(b).map((n) => (n.said ? `${n.said}: ${n.to.text}` : n.to.text))));
  }
  const loose = boxes.filter((b) => !seen.has(b.id));
  slides.push(...spread(title, loose.map((b) => b.text)));
  const whole = [slide(title, [], "title"), ...slides];
  return { deck: { version: 1, title: cut(title, MAX_TITLE_CHARS), locale, imageSource: "none", slides: whole.slice(0, MAX_SLIDES) }, left: Math.max(0, whole.length - MAX_SLIDES) };
}

/** An A4 page, lying or standing as the picture does, with the picture as large as it goes inside a margin. */
export function pdfOfPicture(jpeg: Uint8Array, width: number, height: number, title: string): Uint8Array {
  const [pw, ph] = width >= height ? [841.89, 595.28] : [595.28, 841.89], margin = 28, scale = Math.min((pw - margin * 2) / width, (ph - margin * 2) / height);
  const w = width * scale, h = height * scale, n = (v: number) => v.toFixed(2), enc = new TextEncoder();
  const named = `FEFF${Array.from(title, (c) => Array.from({ length: c.length }, (_, i) => c.charCodeAt(i).toString(16).padStart(4, "0")).join("")).join("")}`.toUpperCase();
  const draw = `q ${n(w)} 0 0 ${n(h)} ${n((pw - w) / 2)} ${n((ph - h) / 2)} cm /I Do Q`;
  const parts: Uint8Array[] = [], at: number[] = [];
  let size = 0;
  const put = (b: Uint8Array | string) => { const bytes = typeof b === "string" ? enc.encode(b) : b; parts.push(bytes); size += bytes.length; };
  const obj = (no: number, head: string, stream?: Uint8Array) => { at[no] = size; put(`${no} 0 obj\n${head}\n`); if (stream) { put("stream\n"); put(stream); put("\nendstream\n"); } put("endobj\n"); };
  put("%PDF-1.4\n"); put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${Math.round(width)} /Height ${Math.round(height)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  obj(5, `<< /Length ${draw.length} >>`, enc.encode(draw));
  obj(6, `<< /Title <${named}> /Producer (IONEXA) >>`);
  const xref = size;
  put(`xref\n0 7\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const all = new Uint8Array(size);
  let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return all;
}
