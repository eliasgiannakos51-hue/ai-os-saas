/**
 * A FIGURE WITH NO SOURCE IS SAID TO HAVE NONE (docs/MASTER.md, Part 18 §4.12: «Έρευνα με πηγή σε κάθε πρόταση, και
 * ελληνικές δημόσιες πηγές»; the switch "research-sources"). The writer is told to cite every claim, and
 * mostly does. What it left bare was indistinguishable from what it had cited: here each sentence that
 * states a figure and carries no number of a source is found by code, and marked where it stands.
 *
 * ONLY FIGURES. Whether a sentence without one is a claim or a link between two is a judgement, and a mark on
 * every other sentence is a mark nobody reads.
 *
 * Pure: scripts/tests/research-sources.test.mjs runs it.
 */
const CITED = /\[E?\d{1,3}\]/;
const LEADING = /^(?:\s*\[E?\d{1,3}\](?:\([^)]*\))?)+/;
/** A stop with something after it that can begin a sentence… */
const STOP = /[.!?;](?=\s*$|\s+[\p{Lu}\p{Lt}\p{Lo}\p{N}«"“(\[*])|[。！？]/gu;
/** …and not the stop of «δισ.», «κ. Νίκος» or of a list's own number. Asked of what stands before it: an older Safari has no way to look behind inside one pattern. */
const NO_END = /(?:^|[\s(.«"])(?:\p{L}{1,2}|δισ|εκατ|χιλ|αρ|σελ|Mio|Mrd|Nr|No|approx|ca)$|^\s*\d{1,2}$/u;
/** Money, a share, a year, or a count of two digits and more. «3 λόγοι» is a way to speak. */
const FIGURE = /\d[\d.,]*\s?(?:%|٪|€|\$|£|¥|元|円|ευρώ|euro|dollar|εκατ|δισ|χιλι|million|billion|Mio|Mrd)|[€$£¥]\s?\d|\d[\d.,]*\d/iu;

/** A line's sentences, each with the sources that follow it: «… 12%. [3]» is cited as «… 12% [3].» is. */
export function sentencesOf(line: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of line.matchAll(STOP)) {
    if (NO_END.test(line.slice(0, m.index))) continue;
    let to = m.index + m[0].length;
    const after = LEADING.exec(line.slice(to));
    if (after) to += after[0].length;
    if (to > from) out.push(line.slice(from, to));
    from = Math.max(from, to);
  }
  if (line.slice(from).trim()) out.push(line.slice(from));
  return out;
}

const bare = (sentence: string): boolean => !CITED.test(sentence) && FIGURE.test(sentence.replace(/^\s*(?:[-*+]|\d{1,2}[.)])\s+/, "").replace(/\]\([^)]*\)/g, "]"));
/** A heading, a table and a line of code are not sentences. */
const prose = (line: string): boolean => Boolean(line.trim()) && !/^\s*(?:#|\||```|>?\s*---)/.test(line);

/** The sentences that state a figure and name no source. */
export const unsourced = (body: string): string[] => body.split("\n").filter(prose).flatMap((l) => sentencesOf(l).filter(bare).map((s) => s.trim()));

/** The same text with each of them marked, in the reader's own words. */
export function markUnsourced(body: string, mark: string): string {
  return body.split("\n").map((l) => (prose(l) ? sentencesOf(l).map((s) => (bare(s) ? `${s.trimEnd()} *(${mark})*${/\s$/.test(s) ? " " : ""}` : s)).join("") : l)).join("\n");
}

const GREECE = /ελλ[αά]δ|ελλην|greece|greek|griechen|gr[eè]ce|grecia|gr[eé]cia|اليونان|ギリシャ|希腊/iu;
/** A question in Greek, or about Greece. */
export const aboutGreece = (topic: string, language: string): boolean => /^(?:el\b|greek)/i.test(language) || GREECE.test(topic);
/** Where the state itself publishes, before whoever repeats it. */
export const GREEK_PUBLIC_SOURCES = ["gov.gr", "aade.gr (taxes, myDATA)", "efka.gov.gr (social security)", "statistics.gr (ELSTAT)", "et.gr (the Government Gazette)", "diavgeia.gov.gr", "espa.gr and ependyseis.gr (grants)", "bankofgreece.gr", "insete.gr (tourism)"];
export const greekSourcesRule = (): string => `- For Greek law, taxes, social security, statistics, prices or grants, look first at where the state publishes: ${GREEK_PUBLIC_SOURCES.join(", ")}. Say what date a rule or a figure is from. A news page that repeats one of them is second best, and is named as such.`;
