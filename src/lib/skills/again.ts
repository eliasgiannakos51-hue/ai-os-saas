import { foldWord } from "@/lib/skills/use";

/**
 * THE SAME WORK, ASKED FOR THE THIRD TIME (the owner's «29. SKILLS», part 3: «πρόταση μετά από 3
 * ίδιες δουλειές»). Found by code from the person's own messages, each conversation counted once:
 * the same words, whoever it is for this time. A question and a «ναι» are not work. Pure.
 */
const SMALL = new Set("για και στο στη στην στον τον την του της των μου σου ένα μια μία ενα που πως ότι οτι από απο με σε το τα τους τις θα να the and for with from that this you your can could please".split(" ").map(foldWord));
const stem = (w: string) => (w.length > 6 ? w.slice(0, 6) : w);
export function workWords(message: string): Set<string> {
  return new Set(foldWord(message).split(/[^\p{L}]+/u).filter((w) => w.length > 2 && !SMALL.has(w)).map(stem));
}
export const SAME = 0.5;
export function alike(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both += 1;
  return both / Math.min(Math.max(a.size, b.size), 12);
}
export const isWork = (message: string): boolean => workWords(message).size >= 4 && !/^\s*\//.test(message);

/** True when two other conversations asked for it too. */
export function askedBefore(message: string, earlier: readonly { conversationId: string; text: string }[], now: string | null): boolean {
  if (!isWork(message)) return false;
  const mine = workWords(message), where = new Set<string>();
  for (const e of earlier) if (e.conversationId !== now && !where.has(e.conversationId) && alike(mine, workWords(e.text)) >= SAME) where.add(e.conversationId);
  return where.size >= 2;
}
