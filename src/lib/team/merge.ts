import { htmlToBlocks } from "@/lib/pdf/blocks";
import { blocksToHtml } from "@/lib/documents/writer";

/**
 * TWO PEOPLE'S CHANGES TO THE SAME WORDS, MADE ONE (docs/QUEUE.md CO51.1; the switch "team-space").
 *
 * `base` is what both had, `mine` what one of them has made of it and `theirs` what the other has. Everything that only
 * one of them touched is taken as it is; where both touched the same words, BOTH ARE KEPT, side by side, because a word too
 * many is taken out in a second and a word that is lost is not found. Somebody who takes a sentence out while another
 * is changing it has not seen the change, so the changed one stays.
 *
 * The account holds one document with a number (lib/team/together-store.ts), and it is written only over the number it was made
 * from. So this runs in ONE place at a time, the page of whoever came second, and all of them end with the same.
 *
 * Pure: scripts/tests/team-together.test.mjs runs it, with thousands of pairs of changes made by chance.
 */

/** The document as it is stored: its blocks, written out again, so that no browser's own markup is compared. */
export const asStored = (html: string): string => blocksToHtml(htmlToBlocks(html));
/** What stands at the top of a stored document, one by one. */
export const partsOf = (html: string): string[] => htmlToBlocks(html).map((b) => blocksToHtml([b]));

/** A table of more than this is not worth the wait: what is in both only once is found first, and then what stands between. */
const MOST_CELLS = 4_000_000;
/** For each of `a`, where it stands in `b` in the longest run that both have, or -1. */
export function standing(a: readonly string[], b: readonly string[]): Int32Array {
  const out = new Int32Array(a.length).fill(-1);
  let from = 0, endA = a.length, endB = b.length;
  while (from < endA && from < endB && a[from] === b[from]) { out[from] = from; from++; }
  while (endA > from && endB > from && a[endA - 1] === b[endB - 1]) { endA--; endB--; out[endA] = endB; }
  const n = endA - from, m = endB - from, w = m + 1;
  if (n === 0 || m === 0) return out;
  if ((n + 1) * w > MOST_CELLS) {
    const stops = [...onlyOnce(a.slice(from, endA), b.slice(from, endB)), [n, m] as const];
    for (let k = 0, i = 0, j = 0; k < stops.length; k++) {
      const [x, y] = stops[k];
      // With nothing to tell them apart by, what is there is held to be all changed.
      if (stops.length > 1 && x > i && y > j) standing(a.slice(from + i, from + x), b.slice(from + j, from + y)).forEach((at, q) => { if (at >= 0) out[from + i + q] = from + j + at; });
      if (k < stops.length - 1) out[from + x] = from + y;
      i = x + 1; j = y + 1;
    }
    return out;
  }
  const run = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) run[i * w + j] = a[from + i] === b[from + j] ? run[(i + 1) * w + j + 1] + 1 : Math.max(run[(i + 1) * w + j], run[i * w + j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[from + i] === b[from + j]) { out[from + i] = from + j; i++; j++; } else if (run[(i + 1) * w + j] >= run[i * w + j + 1]) i++; else j++;
  }
  return out;
}

/** What is in each of the two exactly once, in the longest order that both have it in. */
function onlyOnce(a: readonly string[], b: readonly string[]): (readonly [number, number])[] {
  const once = (x: readonly string[]) => { const at = new Map<string, number>(); x.forEach((v, i) => at.set(v, at.has(v) ? -1 : i)); return at; }, inA = once(a), inB = once(b), pairs: (readonly [number, number])[] = [];
  a.forEach((v, i) => { const j = inB.get(v) ?? -1; if (v !== "" && inA.get(v) === i && j >= 0) pairs.push([i, j]); });
  // The longest run of places that only goes forward.
  const ends: number[] = [], back = new Array<number>(pairs.length).fill(-1);
  pairs.forEach(([, j], k) => {
    let lo = 0, hi = ends.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[ends[mid]][1] < j) lo = mid + 1; else hi = mid; }
    if (lo > 0) back[k] = ends[lo - 1];
    ends[lo] = k;
  });
  const out: (readonly [number, number])[] = [];
  for (let k = ends.at(-1) ?? -1; k >= 0; k = back[k]) out.push(pairs[k]);
  return out.reverse();
}

const same = (x: readonly string[], y: readonly string[]): boolean => x.length === y.length && x.every((v, i) => v === y[i]);
type Clash = (base: string[], mine: string[], theirs: string[]) => string[];
function join(base: readonly string[], mine: readonly string[], theirs: readonly string[], clash: Clash): string[] {
  const toMine = standing(base, mine), toTheirs = standing(base, theirs), out: string[] = [];
  let i = 0, j = 0, k = 0;
  while (i < base.length || j < mine.length || k < theirs.length) {
    if (i < base.length && toMine[i] === j && toTheirs[i] === k) { out.push(base[i]); i++; j++; k++; continue; }
    let o = i;
    while (o < base.length && !(toMine[o] >= j && toTheirs[o] >= k)) o++;
    const nextJ = o < base.length ? toMine[o] : mine.length, nextK = o < base.length ? toTheirs[o] : theirs.length;
    const was = base.slice(i, o), a = mine.slice(j, nextJ), b = theirs.slice(k, nextK);
    if (same(was, a) || same(a, b)) out.push(...b); else if (same(was, b)) out.push(...a); else out.push(...clash(was, a, b));
    i = o; j = nextJ; k = nextK;
  }
  return out;
}

const WORD = /<[^>]*>|&[#\p{L}\p{N}]{1,10};|[\p{L}\p{M}\p{N}]+|\s+|[\s\S]/gu;
const words = (s: string): string[] => s.match(WORD) ?? [];
const isTag = (t: string): boolean => t.length > 2 && t.startsWith("<") && t.endsWith(">");
const LETTER = /[\p{L}\p{M}\p{N}]/u;

const BLOCK = /^<\/?(?:p|h[1-6]|ul|ol|li|table|tbody|thead|tr|td|th|blockquote)\b/i;
/** Whether it can stand inside a paragraph as it is: what it opens it closes, and a paragraph that it ends it begins again. */
function whole(x: readonly string[]): boolean {
  let depth = 0;
  for (const t of x) {
    if (!isTag(t) || /^<(?:br|img|hr)\b/i.test(t)) continue;
    depth += t.startsWith("</") ? -1 : 1;
    if (depth < 0 && !BLOCK.test(t)) return false;
  }
  return depth === 0;
}
const wordsOf = (x: readonly string[]): string[] => x.filter((t) => !isTag(t));
/** Words alone, and a space where there was an end of something. */
const bare = (x: readonly string[]): string[] => x.map((t) => (isTag(t) ? " " : t));
/** Where `run` stands whole in `x`. */
const inside = (run: readonly string[], x: readonly string[]): number => { for (let i = 0; run.length > 0 && i + run.length <= x.length; i++) if (run.every((v, n) => v === x[i + n])) return i; return -1; };

/** Both touched the same words. */
function bothStay(was: string[], mine: string[], theirs: string[]): string[] {
  for (const [x, other] of [[mine, theirs], [theirs, mine]] as const) {
    // One of them only wrote before or after them, or made them bold: the other's words, in the same place.
    const at = inside(was, x);
    if (at >= 0) { const before = x.slice(0, at), after = x.slice(at + was.length); return whole([...before, ...after]) ? [...before, ...other, ...after] : [...bare(before), ...other, ...bare(after)]; }
    // ...or only dressed them differently.
    if (!was.some(isTag) && same(wordsOf(x), was)) return other;
  }
  // Taken out by one and changed by the other.
  if (mine.length === 0 || (!mine.some(isTag) && !mine.join("").trim())) return theirs;
  if (theirs.length === 0 || (!theirs.some(isTag) && !theirs.join("").trim())) return mine;
  const first = whole(mine) ? mine : bare(mine), then = whole(theirs) ? theirs : bare(theirs), end = first[first.length - 1] ?? "", start = then[0] ?? "";
  return [...first, ...(LETTER.test(end[end.length - 1] ?? "") && !isTag(end) && !isTag(start) && LETTER.test(start[0] ?? "") ? [" "] : []), ...then];
}
const inWords = (was: string, mine: string, theirs: string): string => (was === mine || mine === theirs ? theirs : was === theirs ? mine : join(words(was), words(mine), words(theirs), bothStay).join(""));

/** Words without markup that two people changed: a note of a board, a line of a slide (src/lib/team/tree.ts). */
export const inPlain = (was: string, mine: string, theirs: string): string => inWords(was, mine, theirs).replace(/\s+/g, " ").trim();

const LIKE = 0.4, FROM = 0.6, MOST_LIKENESSES = 40_000;
const letters = (html: string): string[] => words(html.replace(/<[^>]*>/g, " ")).filter((t) => LETTER.test(t[0] ?? ""));
/** How many of the words of `x` are among those of `y`. */
function shared(x: readonly string[], y: readonly string[]): number {
  const left = new Map<string, number>();
  for (const w of y) left.set(w, (left.get(w) ?? 0) + 1);
  return x.reduce((n, w) => { const k = left.get(w) ?? 0; if (k > 0) left.set(w, k - 1); return k > 0 ? n + 1 : n; }, 0);
}
/** For each paragraph of `was`, the one of `now` that it has become, or -1: the same order, and alike enough to be the same. */
export function become(was: readonly string[], now: readonly string[]): number[] {
  const n = was.length, m = now.length, out = new Array<number>(n).fill(-1);
  if (n === 0 || m === 0 || n * m > MOST_LIKENESSES) return out;
  const a = was.map(letters), b = now.map(letters), like = a.map((x, i) => b.map((y, j) => { const all = x.length + y.length, r = was[i] === now[j] ? 1 : all === 0 ? 0 : (2 * shared(x, y)) / all; return r >= LIKE ? r : 0; }));
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], like[i][j] > 0 ? like[i][j] + best[i + 1][j + 1] : 0);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (like[i][j] > 0 && best[i][j] === like[i][j] + best[i + 1][j + 1]) { out[i] = j; i++; j++; } else if (best[i][j] === best[i + 1][j]) i++; else j++;
  }
  return out;
}

/** A stretch where both changed paragraphs: each is put beside what it was, and only the ones that both changed are read word by word. */
function paragraphs(was: string[], mine: string[], theirs: string[]): string[] {
  if (was.length === 1 && mine.length === 1 && theirs.length === 1) return [inWords(was[0], mine[0], theirs[0])];
  const inMine = become(was, mine), inTheirs = become(was, theirs), out: string[] = [];
  let i = 0, j = 0, k = 0;
  const between = (toI: number, toJ: number, toK: number) => {
    const fresh: string[][] = [[], []];
    for (const [side, from, to, list, at, other] of [[0, j, toJ, mine, inMine, inTheirs], [1, k, toK, theirs, inTheirs, inMine]] as const) {
      for (let n = from; n < to; n++) {
        // One that the other took out, and this one left as it was, is out.
        const of = at.indexOf(n);
        if (of >= i && of < toI && other[of] < 0 && was[of] === list[n]) continue;
        fresh[side].push(list[n]);
      }
    }
    out.push(...fresh[0], ...(same(fresh[0], fresh[1]) ? [] : fresh[1]));
  };
  for (let o = 0; o < was.length; o++) {
    if (inMine[o] < 0 || inTheirs[o] < 0) continue;
    between(o, inMine[o], inTheirs[o]);
    // A paragraph that one of them has split: its other half stands right under it, and is read with it.
    const half = (list: readonly string[], at: number, next: number): number => {
      const rest = letters(was[o]);
      let end = at + 1;
      while (end < next && letters(list[end]).length > 0 && shared(letters(list[end]), rest) / letters(list[end]).length >= FROM) end++;
      return end;
    };
    const nextIn = (at: readonly number[], length: number) => at.slice(o + 1).find((n) => n >= 0) ?? length;
    const endJ = half(mine, inMine[o], nextIn(inMine, mine.length)), endK = half(theirs, inTheirs[o], nextIn(inTheirs, theirs.length));
    out.push(inWords(was[o], mine.slice(inMine[o], endJ).join(""), theirs.slice(inTheirs[o], endK).join("")));
    i = o + 1; j = endJ; k = endK;
  }
  between(was.length, mine.length, theirs.length);
  return out;
}

/** The two as one, as it is stored. */
export function together(base: string, mine: string, theirs: string): string {
  if (mine === theirs || theirs === base) return asStored(mine);
  if (mine === base) return asStored(theirs);
  return asStored(join(partsOf(base), partsOf(mine), partsOf(theirs), paragraphs).join(""));
}

/** Where the caret stands once the words around it have changed: with the letters it was beside. */
export function caretIn(before: string, after: string, at: number): number {
  const a = words(before), b = words(after), to = standing(a, b), starts: number[] = [];
  let sum = 0;
  for (const t of b) { starts.push(sum); sum += t.length; }
  let seen = 0, last = 0;
  for (let i = 0; i < a.length; i++) {
    if (at <= seen) break;
    const inside = Math.min(at - seen, a[i].length);
    if (to[i] >= 0) last = starts[to[i]] + inside;
    // A word that both are in the middle of: as far along it as it was.
    else if (at - seen <= a[i].length) { const next = (i > 0 ? to[i - 1] : -1) + 1; if (i === 0 || to[i - 1] >= 0) last = (starts[next] ?? sum) + Math.min(inside, b[next]?.length ?? 0); }
    seen += a[i].length;
  }
  return Math.min(last, after.length);
}

/** What changed between two forms of a document, paragraph by paragraph, as words without markup: what was there, and what is there now. */
export type Change = { was: string; now: string };
export const MOST_CHANGES = 60;
export const MOST_CHANGE_CHARS = 1_200;
export const plain = (html: string): string => htmlToBlocks(html).map((b) => ("runs" in b && Array.isArray(b.runs) ? b.runs.map((r) => r.text).join("") : blocksToHtml([b]).replace(/<\/(?:li|td|th|tr|p)>/g, " ").replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"))).join(" ").replace(/\s+/g, " ").trim();
export function changesBetween(before: string, after: string): Change[] {
  const a = partsOf(before), b = partsOf(after), to = standing(a, b), out: Change[] = [];
  let j = 0, gone: string[] = [];
  const close = (until: number) => {
    const come = b.slice(j, until), n = Math.max(gone.length, come.length);
    for (let i = 0; i < n; i++) {
      const was = plain(gone[i] ?? "").slice(0, MOST_CHANGE_CHARS), now = plain(come[i] ?? "").slice(0, MOST_CHANGE_CHARS);
      if (was !== now) out.push({ was, now });
    }
    gone = [];
  };
  for (let i = 0; i < a.length; i++) { if (to[i] < 0) { gone.push(a[i]); continue; } close(to[i]); j = to[i] + 1; }
  close(b.length);
  return out.slice(0, MOST_CHANGES);
}
/** One person's next changes, written onto what they had already changed in the same sitting: a paragraph that was typed letter by letter is one change, and one that was put back as it was is none. */
export function onto(changes: readonly Change[], next: readonly Change[]): Change[] {
  const out = changes.map((c) => ({ ...c }));
  for (const n of next) {
    const there = n.was ? out.find((c) => c.now === n.was) : undefined;
    if (there) there.now = n.now; else out.push({ ...n });
  }
  return out.filter((c) => c.was !== c.now).slice(-MOST_CHANGES);
}
/** The words of a change, each as it stayed, went or came. */
export type Piece = { text: string; is: "same" | "gone" | "new" };
export function pieces({ was, now }: Change): Piece[] {
  const a = words(was), b = words(now), to = standing(a, b), out: Piece[] = [];
  const put = (text: string, is: Piece["is"]) => { const last = out[out.length - 1]; if (!text) return; if (last?.is === is) last.text += text; else out.push({ text, is }); };
  let j = 0;
  for (let i = 0; i < a.length; i++) {
    if (to[i] < 0) { put(a[i], "gone"); continue; }
    put(b.slice(j, to[i]).join(""), "new");
    put(a[i], "same");
    j = to[i] + 1;
  }
  put(b.slice(j).join(""), "new");
  return out;
}
