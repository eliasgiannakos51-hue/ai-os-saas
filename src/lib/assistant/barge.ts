/**
 * HEARD WHILE IT WAS TALKING (the owner, 2026-12-31: «να τον διακόπτεις με τη
 * φωνή όσο μιλά»). The browser's recogniser hears the room, and the room has
 * the Assistant's own voice in it, so most of what arrives here is itself.
 * What counts as the person:
 *
 *   - its name, when the sentence it is saying does not have that name in it;
 *   - a word that means stop, when it is not saying that word;
 *   - a yes or a no, when it has just asked for one;
 *   - a whole sentence, most of whose words are not in what it is saying.
 *
 * Anything else is its own echo and is dropped. The first two are acted on
 * while they are still being heard; the others wait for the end.
 *
 * Pure: scripts/tests/assistant-barge.test.mjs runs it.
 */
import { latin, plain } from "./decide";

export type HeardOver =
  /** Silence, please. `rest` is what was said after the word. */
  | { kind: "stop"; rest: string }
  /** Its name and nothing yet after it. */
  | { kind: "call" }
  | { kind: "say"; text: string };

/** «Stop», in the languages it listens in. One word each, as plain() leaves them. */
const STOP_WORDS = new Set([
  "σταματα", "σταματησε", "στοπ", "σωπα", "σκασε", "ησυχια", "φτανει", "αρκετα", "περιμενε",
  "stop", "wait", "enough", "quiet", "stopp", "warte", "genug", "arrete", "attends", "assez", "espera", "basta", "fermati", "aspetta", "chega", "dur", "yeter", "wacht", "genoeg",
  "توقف", "قف", "انتظر", "止めて", "ストップ", "待って", "停", "停止", "等等",
].map(plain));
/** A sentence over its own voice needs this many words that are not its own, and this share of them. */
const OWN_WORDS_MIN = 3;
const OWN_SHARE = 0.6;
/** Words this long are compared by their first four letters: a recogniser hears «καιρός» as «καιρό». */
const STEM = 4;

/** Is this word one of those it is saying? */
function echoOf(saying: string): (word: string) => boolean {
  const words = plain(saying).split(" ").filter(Boolean);
  const whole = new Set(words), stems = new Set(words.filter((w) => w.length >= STEM).map((w) => w.slice(0, STEM)));
  return (w) => whole.has(w) || (w.length >= STEM && stems.has(w.slice(0, STEM)));
}

/** Where its name ends among the words, counted from the last time it was said; -1 when it was not. */
function afterName(words: readonly string[], name: string): number {
  const want = latin(name).split(" ").filter(Boolean);
  if (want.length === 0) return -1;
  const seen = words.map(latin);
  for (let i = seen.length - want.length; i >= 0; i--) if (want.every((w, k) => seen[i + k] === w)) return i + want.length;
  return -1;
}

/** The sentence from its `from`-th word on, accents and capitals as they were heard. */
function heardFrom(text: string, from: number): string {
  let seen = 0;
  const raw = text.split(/\s+/).filter(Boolean);
  for (let i = 0; i < raw.length; i++) {
    if (seen >= from) return raw.slice(i).join(" ").replace(/^[\s,.;:–-]+/, "");
    seen += plain(raw[i]).split(" ").filter(Boolean).length;
  }
  return "";
}

/**
 * What the person said over it, or null for its own echo.
 * `final`: the recogniser has finished the sentence. `asked`: it is waiting
 * for a yes or a no, so one word is an answer.
 */
export function heardOver(text: string, final: boolean, name: string, saying: string, asked = false): HeardOver | null {
  const words = plain(text).split(" ").filter(Boolean);
  if (words.length === 0) return null;
  const echo = echoOf(saying);
  const named = afterName(plain(saying).split(" "), name) >= 0 ? -1 : afterName(words, name);
  if (named >= 0) {
    const rest = heardFrom(text, named);
    if (!rest) return { kind: "call" };
    if (STOP_WORDS.has(words[named])) return { kind: "stop", rest: final ? heardFrom(text, named + 1) : "" };
    return final ? { kind: "say", text: rest } : { kind: "call" };
  }
  const own = words.filter((w) => !echo(w));
  // Its own words may come first and the person's after them.
  const lead = words.findIndex((w) => !echo(w));
  // A stop word is short speech, or its beginning: inside a long sentence it is part of it.
  const stop = words.findIndex((w, i) => STOP_WORDS.has(w) && !echo(w) && (own.length <= 4 || i === lead));
  if (stop >= 0) return { kind: "stop", rest: final ? heardFrom(text, stop + 1) : "" };
  if (!final) return null;
  if (asked && words.length <= 3 && own.length === words.length) return { kind: "say", text: text.trim() };
  if (own.length < OWN_WORDS_MIN || own.length / (words.length - lead) < OWN_SHARE) return null;
  return { kind: "say", text: lead >= 3 ? heardFrom(text, lead) : text.trim() };
}

/** The end of a sentence whose beginning has already cut it off: what is left to do, or "" for nothing. */
export function restOfInterruption(text: string, name: string): string {
  const words = plain(text).split(" ").filter(Boolean);
  let from = afterName(words, name);
  if (from < 0) from = 0;
  if (STOP_WORDS.has(words[from] ?? "")) from += 1;
  else if (from === 0) { const stop = words.findIndex((w) => STOP_WORDS.has(w)); if (stop >= 0) from = stop + 1; }
  const rest = heardFrom(text, from);
  return plain(rest) ? rest : "";
}

/**
 * What the person said right AFTER its voice ended, when the recogniser may
 * still be finishing a sentence it heard from the voice itself: their part of
 * it, or "" for a pure echo. `asked`: it had just asked something, and an
 * answer often repeats the question's words («ναι, άνοιξέ το»).
 */
export function ownPart(text: string, name: string, saying: string, asked = false): string {
  const words = plain(text).split(" ").filter(Boolean);
  if (words.length === 0) return "";
  if (afterName(plain(saying).split(" "), name) < 0) {
    const named = afterName(words, name);
    if (named >= 0) return heardFrom(text, named - latin(name).split(" ").filter(Boolean).length);
  }
  const echo = echoOf(saying);
  const lead = words.findIndex((w) => !echo(w));
  if (lead < 0) return "";
  const own = words.filter((w) => !echo(w)).length;
  if (!asked && own / (words.length - lead) < 0.5) return "";
  return lead >= 3 ? heardFrom(text, lead) : text.trim();
}
