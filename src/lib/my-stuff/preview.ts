import { htmlToBlocks, type PdfRun } from "@/lib/pdf/blocks";
import { deckPlainText, parseStoredDeck, type Deck } from "@/lib/presentations/deck";
import { truncate } from "@/lib/text/truncate";
import { textOfFile } from "@/lib/library/sources";
import type { MyStuffKind } from "@/lib/my-stuff/sources";

/**
 * WHAT A THING LOOKS LIKE, BESIDE THE LIST (docs/design/approved/01-MyStuff.png),
 * behind the switch "stuff-stage": the first page of a document, the picture itself, the
 * film with its button, the first slide, the top of a table. A little of it and no more:
 * the whole is one press away, on "Open".
 *
 * Pure: a row in, what to draw out. Addresses are signed by src/lib/my-stuff/preview-load.ts.
 */
export type PaperLine = { kind: "title" | "heading" | "text" | "item"; text: string };
export type Preview =
  | { as: "paper"; lines: PaperLine[] }
  | { as: "table"; head: string[]; rows: string[][] }
  | { as: "page"; html: string }
  | { as: "slide"; deck: Deck }
  | { as: "picture"; url: string }
  | { as: "clip"; url: string }
  | { as: "sound"; url: string; lines: PaperLine[] }
  | { as: "code"; text: string }
  | { as: "talk"; turns: { mine: boolean; text: string }[] };
export const FACTS = ["pages", "version", "slides", "posts", "scenes", "rows", "seconds", "bytes"] as const;
export type Fact = { what: (typeof FACTS)[number]; n: number };
export type Shown = { preview: Preview | null; facts: Fact[] };

/** What each kind is read with. `id` and the time are the list's already. */
export const PREVIEW_COLUMNS: Record<MyStuffKind, string> = {
  site: "html_content", slides: "slides", posts: "posts", document: "title, content", research: "topic, sections", analysis: "headers, rows, row_count",
  file: "filename, file_type, size_bytes, page_count, storage_path, extracted_text", chat: "id", coding: "output", finance: "description, type, amount", sales: "lead_name, score, next_steps",
  trading: "symbol, direction, result, pnl, notes", images: "variants", meetings: "title, summary, transcript, duration_seconds", apps: "title, definition",
  video: "title, plan", films: "title, plan", avatars: "title, plan", audio: "title, plan", translation: "title, results", games: "title, description", sheets: "books", whiteboard: "title, content", dashboards: "title",
};
const PAPER_LINES = 16, PAPER_CHARS = 220, TOP_ROWS = 8, TOP_COLUMNS = 4;
const asText = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
/** A document's page, without what is not its words. */
const pageOf = (row: Record<string, unknown>) => asText(asRecord(row.content).html).replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "");
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const inShort = (v: unknown, most = PAPER_CHARS) => truncate(asText(v).replace(/\s+/g, " ").trim(), most);
const runWords = (runs: readonly PdfRun[]) => inShort(runs.map((r) => r.text).join(""));
/** Empty lines are no lines, and what stands first twice stands once. */
function paperOf(lines: PaperLine[]): Preview | null {
  const kept = lines.filter((l, i) => l.text && !(i === 1 && l.text === lines[0].text)).slice(0, PAPER_LINES);
  return kept.length ? { as: "paper", lines: kept } : null;
}
const titleLine = (v: unknown): PaperLine => ({ kind: "title", text: inShort(v, 120) });
const plainLine = (v: unknown): PaperLine => ({ kind: "text", text: inShort(v) });
const paragraphs = (v: unknown) => asText(v).split(/\n+/).slice(0, PAPER_LINES * 2).map((p) => (/^#{1,6}\s/.test(p) ? { kind: "heading" as const, text: inShort(p.replace(/^#+\s*/, "")) } : /^\s*[-*•]\s/.test(p) ? { kind: "item" as const, text: inShort(p.replace(/^\s*[-*•]\s*/, "")) } : plainLine(p.replace(/\*\*/g, ""))));
const factOf = (what: Fact["what"], n: unknown): Fact[] => (typeof n === "number" && Number.isFinite(n) && n > 0 ? [{ what, n: Math.round(n) }] : []);

export const PICTURE_FILE = /\.(png|jpe?g|webp|gif|avif)$/i;
export const CLIP_FILE = /\.(mp4|webm|mov|m4v)$/i;
export const SOUND_FILE = /\.(mp3|wav|m4a|ogg|aac|flac)$/i;

/** The cells of the first sheet, as the corner of it that is filled in. */
function sheetCorner(books: unknown): Preview | null {
  const first = asRecord(Object.entries(asRecord(books)).sort(([a], [b]) => Number(a) - Number(b))[0]?.[1]);
  const grid: string[][] = Array.from({ length: TOP_ROWS + 1 }, () => Array.from({ length: TOP_COLUMNS }, () => ""));
  let any = false;
  for (const [ref, value] of Object.entries(first)) {
    const at = /^([A-Z])(\d{1,2})$/.exec(ref);
    if (!at) continue;
    const column = at[1].charCodeAt(0) - 65, row = Number(at[2]) - 1;
    if (column >= TOP_COLUMNS || row > TOP_ROWS) continue;
    grid[row][column] = inShort(value, 40);
    any = true;
  }
  return any ? { as: "table", head: grid[0], rows: grid.slice(1).filter((r) => r.some(Boolean)) } : null;
}

/** Everything that needs no address of its own; a picture, a film and a sound get theirs in preview-load.ts. */
export function previewOf(kind: MyStuffKind, row: Record<string, unknown>): Shown {
  switch (kind) {
    case "site": return { preview: asText(row.html_content) ? { as: "page", html: asText(row.html_content) } : null, facts: [] };
    case "slides": {
      const deck = parseStoredDeck(row.slides);
      return { preview: deck ? { as: "slide", deck: { ...deck, slides: deck.slides.slice(0, 1) } } : null, facts: factOf("slides", deck?.slides.length) };
    }
    case "posts": {
      const posts = asList(asRecord(row.posts).posts).map(asRecord);
      return { preview: paperOf(posts.slice(0, 1).flatMap((p) => [titleLine(p.platform), ...paragraphs(p.text), plainLine(asList(p.hashtags).map(asText).join(" "))])), facts: factOf("posts", posts.length) };
    }
    case "document": {
      const blocks = htmlToBlocks(pageOf(row).slice(0, 40_000));
      const lines = blocks.flatMap((b): PaperLine[] => (b.kind === "heading" ? [{ kind: "heading", text: runWords(b.runs) }] : b.kind === "paragraph" ? [{ kind: "text", text: runWords(b.runs) }] : b.kind === "listItem" ? [{ kind: "item", text: runWords(b.runs) }] : b.kind === "table" ? b.rows.slice(0, 3).map((r) => ({ kind: "text", text: inShort(r.map(runWords).join("  ·  ")) })) : []));
      return { preview: paperOf([titleLine(row.title), ...lines]), facts: [] };
    }
    case "research": return { preview: paperOf([titleLine(row.topic), ...asList(row.sections).slice(0, 4).map(asRecord).flatMap((s): PaperLine[] => [{ kind: "heading", text: inShort(s.heading) }, plainLine(asText(s.body).replace(/[#*]+/g, ""))])]), facts: [] };
    case "analysis": {
      const head = asList(row.headers).slice(0, TOP_COLUMNS).map((h) => inShort(h, 40));
      const rows = asList(row.rows).slice(0, TOP_ROWS).map((r) => (Array.isArray(r) ? r.slice(0, TOP_COLUMNS) : head.map((_, i) => asRecord(r)[asText(asList(row.headers)[i])])).map((c) => inShort(c, 40)));
      return { preview: head.length ? { as: "table", head, rows } : null, facts: factOf("rows", row.row_count) };
    }
    case "file": return { preview: paperOf(paragraphs(textOfFile(asText(row.extracted_text).slice(0, 12_000)))), facts: [...factOf("pages", row.page_count), ...factOf("bytes", row.size_bytes)] };
    case "coding": return { preview: asText(row.output) ? { as: "code", text: asText(row.output).split("\n").slice(0, 26).join("\n").slice(0, 1600) } : null, facts: [] };
    case "finance": return { preview: paperOf([titleLine(row.description), plainLine(row.amount)]), facts: [] };
    case "sales": return { preview: paperOf([titleLine(row.lead_name), plainLine(row.score), ...paragraphs(row.next_steps)]), facts: [] };
    case "trading": return { preview: paperOf([titleLine(row.symbol), plainLine([row.direction, row.result, row.pnl].map(asText).filter(Boolean).join("  ·  ")), ...paragraphs(row.notes)]), facts: [] };
    case "meetings": return { preview: paperOf([titleLine(row.title), ...paragraphs(asText(row.summary) || asText(row.transcript).slice(0, 2000))]), facts: factOf("seconds", row.duration_seconds) };
    case "apps": return { preview: paperOf([titleLine(row.title), ...asList(asRecord(row.definition).screens).map((s): PaperLine => ({ kind: "item", text: inShort(asRecord(s).label) }))]), facts: [] };
    case "translation": return { preview: paperOf([titleLine(row.title), ...asList(Object.values(asRecord(row.results))[0]).slice(0, PAPER_LINES).map(plainLine)]), facts: [] };
    case "games": return { preview: paperOf([titleLine(row.title), ...paragraphs(row.description)]), facts: [] };
    case "sheets": return { preview: sheetCorner(row.books), facts: [] };
    case "whiteboard": return { preview: paperOf([titleLine(row.title), ...asList(asRecord(row.content).items).map((i): PaperLine => ({ kind: "item", text: inShort(asRecord(i).text) })).filter((l) => l.text)]), facts: [] };
    case "dashboards": return { preview: paperOf([titleLine(row.title)]), facts: [] };
    case "video": case "films": case "avatars": case "audio": {
      const plan = asRecord(row.plan), scenes = asList(plan.scenes).map(asRecord), lines = asList(plan.lines).map(asRecord);
      return { preview: paperOf([titleLine(row.title), ...scenes.map((s) => plainLine(asText(s.says) || asText(s.title))), ...lines.map((l) => plainLine(l.text))]), facts: factOf("scenes", scenes.length) };
    }
    case "images": case "chat": return { preview: null, facts: [] };
  }
}

/** All the words of a thing, for «Send to…» (src/lib/my-stuff/send.ts), which cuts them to the field they go to. */
export const MOST_WORDS = 20_000;
export function wordsOf(kind: MyStuffKind, row: Record<string, unknown>): string {
  const join = (parts: unknown[]) => parts.map(asText).map((s) => s.trim()).filter(Boolean).join("\n\n").slice(0, MOST_WORDS);
  switch (kind) {
    case "document": return join([row.title, ...htmlToBlocks(pageOf(row)).map((b) => (b.kind === "table" ? b.rows.map((r) => r.map((c) => c.map((x) => x.text).join("")).join(" · ")).join("\n") : "runs" in b ? b.runs.map((r) => r.text).join("") : ""))]);
    case "research": return join([row.topic, ...asList(row.sections).map(asRecord).flatMap((s) => [s.heading, asText(s.body).replace(/[#*]+/g, "")])]);
    case "posts": return join(asList(asRecord(row.posts).posts).map(asRecord).map((p) => p.text));
    case "slides": { const deck = parseStoredDeck(row.slides); return deck ? join([deckPlainText(deck)]) : ""; }
    case "file": return join([textOfFile(asText(row.extracted_text))]);
    case "meetings": return join([row.title, row.summary, row.transcript]);
    case "translation": return join(asList(Object.values(asRecord(row.results))[0]));
    default: return "";
  }
}
