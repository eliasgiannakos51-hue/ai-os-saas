/**
 * AN ANSWER, MADE FIT TO BE HEARD (2026-12-31). Chat writes for the eye:
 * stars, headings, tables, links. Read aloud as they are, a voice says
 * «αστεράκι αστεράκι», or a whole web address. speakable() keeps the words.
 *
 * It is said a sentence at a time, for three reasons: the first sentence is
 * heard while the rest is still being written; Chrome cuts a single utterance
 * at about fifteen seconds; and the caption under the core shows the sentence
 * being said. SentenceFeed takes the stream and gives whole sentences back.
 *
 * Pure: scripts/tests/assistant-speakable.test.mjs runs it.
 */

export function speakable(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*\|?\s*$/gm, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/gm, "$1. ")
    .replace(/^\s*(?:[-*+•]|\d+[.)])\s+(.+?)\s*$/gm, (_, item: string) => (/[.!?;:…]$/.test(item) ? `${item} ` : `${item}. `))
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*\|(.+)\|\s*$/gm, (_, row: string) => `${row.split("|").map((c) => c.trim()).filter(Boolean).join(", ")}. `)
    .replace(/\|/g, ", ")
    .replace(/[*_`~#]+/g, "")
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/(?:,\s*){2,}/g, ", ")
    .replace(/\.(?:\s*\.)+/g, ".")
    .trim();
}

/** The longest piece handed to a voice at once; a longer sentence breaks at a comma or a space. */
export const MAX_PIECE = 220;

/** Where a sentence ends: its mark, then a space (so 3.5 and ionexa.ai are not ends). «;» is Greek's question mark. */
const END = /[.!?;…。！？]+["»”')\]]*(?=\s|$)/g;

function breakLong(sentence: string): string[] {
  const out: string[] = [];
  let rest = sentence.trim();
  while (rest.length > MAX_PIECE) {
    const head = rest.slice(0, MAX_PIECE);
    const cut = Math.max(head.lastIndexOf(", "), head.lastIndexOf("· "), head.lastIndexOf(": "));
    const at = cut > 60 ? cut + 1 : head.lastIndexOf(" ") > 60 ? head.lastIndexOf(" ") : MAX_PIECE;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export function sentences(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of text.matchAll(END)) {
    const to = (m.index ?? 0) + m[0].length;
    const s = text.slice(from, to).trim();
    if (s) out.push(...breakLong(s));
    from = to;
  }
  const tail = text.slice(from).trim();
  if (tail) out.push(...breakLong(tail));
  return out;
}

/**
 * A stream of text in, whole sentences out, each ready to be said. What is
 * still being written waits: a sentence is given only once the text after it
 * has started, and nothing is given from inside an open code block.
 */
export class SentenceFeed {
  private raw = "";
  private given = 0;

  push(delta: string): string[] {
    this.raw += delta;
    const fences = (this.raw.match(/```/g) ?? []).length;
    if (fences % 2 === 1) return [];
    // Only up to the last line break or sentence end is settled markdown.
    const settled = Math.max(this.raw.lastIndexOf("\n"), this.lastEnd());
    if (settled <= 0) return [];
    return this.take(sentences(speakable(this.raw.slice(0, settled))));
  }

  finish(): string[] {
    return this.take(sentences(speakable(this.raw)));
  }

  private lastEnd(): number {
    let at = -1;
    for (const m of this.raw.matchAll(/[.!?;…。！？]+["»”')\]]*(?=\s)/g)) at = (m.index ?? 0) + m[0].length;
    return at;
  }

  private take(all: string[]): string[] {
    const fresh = all.slice(this.given);
    this.given = Math.max(this.given, all.length);
    return fresh;
  }
}
