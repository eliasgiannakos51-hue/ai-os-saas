/**
 * A WORD INSIDE EVERY MEETING THERE IS (docs/BUILD-SPECS.md 3Γ Συναντήσεις, scenario 5), behind the switch "meeting-outcome":
 * the line it was said in, and its second.
 *
 * Pure: scripts/tests/meeting-outcome.test.mjs runs it.
 */
import { foldForMatch } from "@/lib/text/unicode-patterns";
import { matchesSearch, normalizeForSearch } from "@/lib/text/search-match";
import { readLines, type Line } from "./stage";

export const LEAST_LETTERS = 3, MOST_HITS = 20, MOST_IN_ONE = 3;
/**
 * The words as the database can look for them. Its own match minds accents and ours does not, so every letter that may carry
 * one stands for any letter here, and what comes back is looked at again with the matcher every other search uses.
 */
export const loosePattern = (q: string): string => `%${foldForMatch(q.trim()).replace(/[\\%_]/g, " ").replace(/[aeiouyncαεηιουωσς]/g, "_").replace(/\s+/g, "%")}%`;

export type Hit = { id: string; title: string; /** The line, and the second it is at; none where it is the title or a text with no seconds. */ text: string; at: number | null };
/** Around the word, whole words at both ends. */
function around(text: string, q: string): string {
  const at = Math.max(0, normalizeForSearch(text).indexOf(normalizeForSearch(q).trim())), from = at > 50 ? text.lastIndexOf(" ", at - 40) + 1 : 0, cut = text.slice(from, from + 140), to = from + 140 < text.length ? cut.lastIndexOf(" ") : cut.length;
  return `${from > 0 ? "…" : ""}${cut.slice(0, to > 0 ? to : cut.length)}${from + 140 < text.length ? "…" : ""}`;
}
export function hitsIn(rows: readonly { id: string; title: string; lines: unknown; transcript: string; summary: string | null }[], q: string): Hit[] {
  const out: Hit[] = [];
  for (const m of rows) {
    const lines: Line[] = readLines(m.lines), said: { text: string; at: number | null }[] = lines.length > 0 ? lines.map((l) => ({ text: l.text, at: l.start })) : m.transcript.split(/(?<=[.!?;;…])\s+|\n+/).map((text) => ({ text, at: null }));
    const found = [...said, ...(m.summary ? [{ text: m.summary, at: null }] : [])].filter((s) => s.text && matchesSearch(s.text, q)).slice(0, MOST_IN_ONE);
    for (const f of found) out.push({ id: m.id, title: m.title, text: around(f.text, q), at: f.at });
    if (out.length >= MOST_HITS) break;
  }
  return out.slice(0, MOST_HITS);
}
