/**
 * WHAT A MEETING DECIDED AND WHAT IT LEFT OPEN (docs/BUILD-SPECS.md 3Γ Συναντήσεις, scenario 3), behind the switch
 * "meeting-outcome": two short lists beside the summary. A word inside every meeting is lib/meetings/inside.ts.
 *
 * Pure: scripts/tests/meeting-outcome.test.mjs runs it, and the screen and the server both do.
 */
import { normalizeForSearch } from "@/lib/text/search-match";

export type Outcome = { decisions: string[]; open: string[] };
export const MOST = 12, LONGEST = 300;

/** Said after the rules of the summary (lib/meetings/meeting-analysis.ts): the same one answer carries the two lists too. */
export const OUTCOME_RULES = `
THE JSON HAS TWO MORE KEYS: "decisions": ["..."], "open": ["..."]
- \`decisions\` is what the meeting SETTLED: one short sentence each, as it was settled. Something proposed, or that one person wants, is not settled. If nothing was, [].
- \`open\` is what was raised and left without an answer: a question, a disagreement, something put off. One short sentence each. If nothing was, [].
- Never the same thing in both, and never an action in either: who does what belongs to \`actions\`.
- At most ${MOST} in each.`;

const line = (v: unknown): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, LONGEST) : "");
/** The two lists out of an answer or out of the account; null when neither is there. What is in both is kept as settled. */
export function readOutcome(raw: unknown): Outcome | null {
  const o = raw as { decisions?: unknown; open?: unknown } | null;
  if (!o || typeof o !== "object" || (!Array.isArray(o.decisions) && !Array.isArray(o.open))) return null;
  const seen = new Set<string>(), list = (v: unknown) => (Array.isArray(v) ? v : []).flatMap((x) => { const s = line(x), key = normalizeForSearch(s); if (!s || seen.has(key)) return []; seen.add(key); return [s]; }).slice(0, MOST);
  return { decisions: list(o.decisions), open: list(o.open) };
}
