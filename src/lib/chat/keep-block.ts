import { blockAsText, type AnswerBlock, type TreeNode } from "@/lib/chat/answer-blocks";
import type { PdfBlock } from "@/lib/pdf/blocks";
import { textRuns } from "@/lib/documents/writer";
import { MAX_BULLETS, MAX_BULLET_CHARS, MAX_SLIDES, MAX_TITLE_CHARS, type Deck, type Slide, type SlideChart } from "@/lib/presentations/deck";
import { truncate } from "@/lib/text/truncate";
import { refOf } from "@/lib/sheets/refs";
import type { SheetData } from "@/lib/sheets/engine";

/**
 * «ΚΡΑΤΑ ΤΟ» (the owner's «30. CHAT…», part 4): what was drawn in an answer, as a document, a
 * presentation or a sheet of its own. Made by code out of what is on the screen: no model is
 * asked, nothing is charged and no word is changed. Held by scripts/tests/chat-stage.test.mjs.
 */
export const KEEP_AS = ["document", "slides", "sheet"] as const;
export type KeepAs = (typeof KEEP_AS)[number];
export type Kept = { block: AnswerBlock } | { chart: SlideChart };
/** The few words that are not in the drawing, in the person's language. */
export type KeepWords = { servings: string; minutes: string; amount: string; unit: string; ingredient: string; step: string; when: string; what: string; note: string; question: string; answer: string; from: string; to: string; label: string; value: string; source: string };

export const keptTitle = (k: Kept) => ("block" in k ? k.block.title : k.chart.title);
const cut = (s: string, max: number) => truncate(s, max);

/** Everything it says, as rows: the sheet is these, the document's table too. */
export function rowsToKeep(k: Kept, w: KeepWords): string[][] {
  if ("chart" in k) return [[w.label, w.value], ...k.chart.points.map((p) => [p.label, String(p.value)])];
  const b = k.block;
  switch (b.kind) {
    case "flow": { const name = new Map(b.nodes.map((n) => [n.id, n.text])); return [[w.from, "", w.to], ...b.edges.map((e) => [name.get(e.from)!, e.label, name.get(e.to)!])]; }
    case "timeline": return [[w.when, w.what, w.note], ...b.events.map((e) => [e.when, e.what, e.note])];
    case "tree": { const rows: string[][] = []; const walk = (n: TreeNode, d: number) => { rows.push([...Array<string>(d).fill(""), n.note ? `${n.text} (${n.note})` : n.text]); n.children.forEach((c) => walk(c, d + 1)); }; walk(b.root, 0); return rows; }
    case "compare": return [["", ...b.columns], ...b.rows.map((r) => [r.label, ...r.values])];
    case "steps": return [["", w.step, w.note], ...b.steps.map((s, i) => [String(i + 1), s.title, s.text])];
    case "recipe": return [[w.ingredient, w.amount, w.unit], ...b.ingredients.map((i) => [i.name, i.amount === null ? "" : String(i.amount), i.unit])];
    case "quiz": return [[w.question, w.answer, w.note], ...b.questions.map((q) => [q.q, q.options[q.answer], q.why])];
  }
}

export function keepAsDocument(k: Kept, w: KeepWords): PdfBlock[] {
  const head: PdfBlock = { kind: "heading", level: 1, runs: textRuns(keptTitle(k)) };
  const items = (lines: string[], numbered: boolean): PdfBlock[] => lines.map((l, i) => ({ kind: "listItem", marker: numbered ? `${i + 1}.` : "•", runs: textRuns(l) }));
  const table = (): PdfBlock => ({ kind: "table", header: true, rows: rowsToKeep(k, w).map((r) => r.map((c) => textRuns(c || " "))) });
  if ("chart" in k) return [head, table(), { kind: "paragraph", runs: textRuns(`${w.source}: ${k.chart.source.file}`) }];
  const b = k.block;
  if (b.kind === "recipe") return [head, { kind: "paragraph", runs: textRuns([`${w.servings}: ${b.servings}`, b.minutes ? `${w.minutes}: ${b.minutes}` : ""].filter(Boolean).join(" · ")) }, table(), ...items(b.steps, true)];
  if (b.kind === "steps") return [head, ...items(b.steps.map((s) => (s.text ? `**${s.title}** ${s.text}` : s.title)), true)];
  if (b.kind === "compare" || b.kind === "timeline") return [head, table()];
  if (b.kind === "quiz") return [head, ...b.questions.flatMap((q, i): PdfBlock[] => [{ kind: "heading", level: 3, runs: textRuns(`${i + 1}. ${q.q}`) }, ...items(q.options, false)]), { kind: "heading", level: 2, runs: textRuns(w.answer) }, ...items(b.questions.map((q) => `${q.options[q.answer]}${q.why ? `. ${q.why}` : ""}`), true)];
  if (b.kind === "tree") return [head, ...items(rowsToKeep(k, w).map((r) => `${"– ".repeat(r.length - 1)}${r[r.length - 1]}`), false)];
  return [head, ...items(blockAsText(b).split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2)), false)];
}

export function keepAsDeck(k: Kept, w: KeepWords, locale: string): Deck {
  const slide = (title: string, bullets: string[], more: Partial<Slide> = {}): Slide => ({ layout: "bullets", title: cut(title, MAX_TITLE_CHARS), bullets: bullets.map((b) => cut(b, MAX_BULLET_CHARS)), notes: "", imageQuery: null, image: null, ...more });
  const title = keptTitle(k), first = slide(title, [], { layout: "title" });
  /** So many to a slide, and the title says which one it is when there are more. */
  const spread = (name: string, lines: string[]) => { const pages = Math.ceil(lines.length / MAX_BULLETS); return Array.from({ length: pages }, (_, i) => slide(pages > 1 ? `${cut(name, MAX_TITLE_CHARS - 8)} (${i + 1}/${pages})` : name, lines.slice(i * MAX_BULLETS, (i + 1) * MAX_BULLETS))); };
  let slides: Slide[];
  if ("chart" in k) slides = [slide(title, [], { layout: "chart", chart: k.chart })];
  else {
    const b = k.block;
    if (b.kind === "compare") slides = b.columns.flatMap((c, i) => spread(c, b.rows.map((r) => `${r.label}: ${r.values[i]}`)));
    else if (b.kind === "steps") slides = spread(title, b.steps.map((s, i) => `${i + 1}. ${s.title}${s.text ? `: ${s.text}` : ""}`));
    else if (b.kind === "timeline") slides = spread(title, b.events.map((e) => `${e.when}: ${e.what}`));
    else if (b.kind === "recipe") slides = [...spread(`${w.ingredient} (${w.servings}: ${b.servings})`, b.ingredients.map((i) => [i.amount ?? "", i.unit, i.name].filter((x) => x !== "").join(" "))), ...spread(w.step, b.steps.map((s, i) => `${i + 1}. ${s}`))];
    else if (b.kind === "quiz") slides = b.questions.map((q) => slide(q.q, q.options, { notes: [q.options[q.answer], q.why].filter(Boolean).join(". ") }));
    else slides = spread(title, blockAsText(b).split("\n").filter((l) => /^\s*- /.test(l)).map((l) => l.replace(/^(\s*)- /, (_, s: string) => "– ".repeat(s.length / 2))));
  }
  return { version: 1, title: cut(title, MAX_TITLE_CHARS), locale, imageSource: "none", slides: [first, ...slides].slice(0, MAX_SLIDES) };
}

/** Words that begin like a sum are still words: only code writes a formula. */
const plain = (v: string) => (v.startsWith("=") ? `'${v}` : v);
export function keepAsSheet(k: Kept, w: KeepWords): SheetData {
  const data: SheetData = { A1: plain(keptTitle(k)) };
  const put = (row: number, cells: string[]) => cells.forEach((c, i) => { if (c !== "") data[refOf(row, i + 1)] = plain(c); });
  const rows = rowsToKeep(k, w);
  if ("block" in k && k.block.kind === "recipe") {
    // Another number of servings is one cell: the amounts follow it.
    const b = k.block;
    data.A2 = w.servings; data.B2 = String(b.servings);
    put(3, rows[0]);
    b.ingredients.forEach((i, n) => {
      put(4 + n, [i.name, "", i.unit]);
      if (i.amount !== null) data[refOf(4 + n, 2)] = `=ROUND(${i.amount}*$B$2/${b.servings},2)`;
    });
    b.steps.forEach((s, n) => put(5 + b.ingredients.length + n, [`${n + 1}. ${s}`]));
    return data;
  }
  rows.forEach((r, n) => put(2 + n, r));
  return data;
}
