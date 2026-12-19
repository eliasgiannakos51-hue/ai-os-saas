import { resolveLanguage } from "@/lib/text/resolve-language";
import type { Piece } from "@/lib/translate/segments";

/**
 * PASTED TEXT, AS PARAGRAPHS (the standalone Translate tool, package 1-2,
 * 2026-10-24) — the plain-text counterpart to lib/translate/sources.ts's
 * `planSite`/`planDocument`. There is no HTML here, so there is nothing
 * for lib/translate/segments.ts's mark machinery to protect: a paragraph
 * is split on a blank line and sent as one `Piece`, and comes back as one
 * string. A paragraph a translation leaves empty keeps its original text
 * and is counted (`kept`), the same accounting rebuildHtml uses for a
 * piece whose marks did not round-trip.
 *
 * A ceiling well under MAX_TRANSLATE_CHARS (60,000, lib/translate/
 * translate-prompt.ts): pasted text is typed or pasted by hand, not a
 * whole site, so 20,000 characters (roughly 3,500 words) is already a
 * long document and keeps one estimate/one reservation covering every
 * target language at once from growing past what one page shows well.
 */
export const MAX_TRANSLATE_TEXT_CHARS = 20_000;

/** Up to five at once (the owner's own ceiling, "ΚΟΜΜΑΤΙ 1") — more than
 *  that is a batch job, not a paste-and-read screen. */
export const MAX_TRANSLATE_TARGETS = 5;

export type TextPlan = { paragraphs: string[]; pieces: Piece[]; from: string; subtitles: Subtitles | null };

/**
 * SUBTITLES (2026-12-19, the owner's list of 510: «Μετάφραση υποτίτλων»,
 * 133 and 354). A pasted or opened .srt or .vtt is read as cues: each cue's
 * number and timing are kept EXACTLY, and only its words are translated —
 * so the file that comes back plays in sync with the same video. One
 * paragraph per cue (its lines kept), in order.
 */
export type Subtitles = { format: "srt" | "vtt"; header: string; cues: { head: string[]; lines: string[] }[] };

const TIMING = /^\s*(\d{1,2}:)?\d{2}:\d{2}[,.]\d{3}\s*-->\s*(\d{1,2}:)?\d{2}:\d{2}[,.]\d{3}.*$/;

export function parseSubtitles(text: string): Subtitles | null {
  const normalised = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = normalised.split(/\n\s*\n/).map((b) => b.split("\n")).filter((b) => b.some((l) => l.trim()));
  const vtt = /^WEBVTT/.test(normalised.trimStart());
  const cues: Subtitles["cues"] = [];
  let header = "";
  for (const [i, block] of blocks.entries()) {
    const t = block.findIndex((l) => TIMING.test(l));
    if (t < 0) {
      // The WEBVTT line and its notes, before the first cue, stay as they are.
      if (vtt && cues.length === 0 && i === 0) header = block.join("\n");
      else if (cues.length > 0) cues[cues.length - 1].lines.push("", ...block);
      continue;
    }
    cues.push({ head: block.slice(0, t + 1), lines: block.slice(t + 1) });
  }
  return cues.length >= 2 ? { format: vtt ? "vtt" : "srt", header, cues } : null;
}

/** The file again, each cue's words replaced by its translation (a missing one keeps the original). */
export function assembleSubtitles(subs: Subtitles, texts: readonly (string | null | undefined)[]): string {
  const cues = subs.cues.map((c, i) => {
    const t = texts[i];
    const lines = typeof t === "string" && t.trim() ? t.trim().split(/\n+/) : c.lines;
    return [...c.head, ...lines].join("\n");
  });
  return [...(subs.header ? [subs.header] : []), ...cues].join("\n\n") + "\n";
}

export function splitParagraphs(text: string): string[] {
  const subs = parseSubtitles(text);
  if (subs) return subs.cues.map((c) => c.lines.join("\n").trim());
  return text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export function planText(text: string): TextPlan {
  const subtitles = parseSubtitles(text);
  const paragraphs = splitParagraphs(text);
  const pieces: Piece[] = paragraphs.map((p) => ({ text: p, kind: "plain" }));
  const from = resolveLanguage(paragraphs.join(" ").slice(0, 6000), "en");
  return { paragraphs, pieces, from, subtitles };
}

/**
 * A crude, pre-submit proxy for the price hint — chars typed times
 * languages chosen, the same kind of formula lib/documents/writer.ts's
 * `docEstimateInputChars` uses. Real pricing (POST api/translate/text,
 * mode "price") uses the exact paragraphs, the exact language and the
 * exact register; this only has the length, because ChatComposer gives
 * the parent a length while typing and the text itself only on send
 * (components/chat/chat-composer.tsx) — keystrokes stay fast because the
 * parent never re-renders on one.
 */
export const TRANSLATE_SYSTEM_OVERHEAD_CHARS = 420;
export function translateTextLiveEstimateChars(textChars: number, targetCount: number): number {
  return Math.max(0, targetCount) * (Math.max(0, textChars) + TRANSLATE_SYSTEM_OVERHEAD_CHARS);
}

/** Glossary terms (package 4), as sent in a request body — bounded the
 *  same way api/translate/glossary/route.ts bounds what it stores, so a
 *  translate call can never send more than what could ever be saved. */
export const MAX_GLOSSARY_TERMS = 50;
export const MAX_GLOSSARY_TERM_CHARS = 80;

export function cleanGlossaryTerms(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_GLOSSARY_TERMS) return null;
  const terms: string[] = [];
  for (const v of value) {
    if (typeof v !== "string") return null;
    const t = v.trim();
    if (!t || t.length > MAX_GLOSSARY_TERM_CHARS) return null;
    if (!terms.includes(t)) terms.push(t);
  }
  return terms;
}

export type RebuiltText = { paragraphs: string[]; kept: number };

/** A translation that is missing or blank leaves that paragraph exactly as it was, counted in `kept`. */
export function rebuildText(paragraphs: readonly string[], translations: readonly (string | null | undefined)[]): RebuiltText {
  let kept = 0;
  const out = paragraphs.map((original, i) => {
    const v = translations[i];
    if (typeof v !== "string" || !v.trim()) {
      kept++;
      return original;
    }
    return v.trim();
  });
  return { paragraphs: out, kept };
}
