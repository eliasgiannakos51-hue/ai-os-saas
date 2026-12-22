/**
 * HEARING A TRANSLATION (2026-12-22): «Άκου» reads it in the target
 * language with the device's own voices (Web Speech API), «Αργά» at 60%
 * speed, and a short phrase splits into words to hear one at a time —
 * the pronunciation help the big assistants added this autumn, here free
 * and on the device. Drawn by components/translate/pronounce.tsx.
 *
 * What that honestly is: the device's voice. A phone or computer without
 * a voice for the language says nothing, and the page says so rather than
 * reading Greek with an English voice.
 */

export type VoiceLike = { lang: string; name: string; localService?: boolean; default?: boolean };

/** The best voice for a language: an exact match (el-GR for el-GR), then the language alone (el), on-device voices first. */
export function voiceFor<V extends VoiceLike>(voices: V[], lang: string): V | null {
  const want = lang.toLowerCase().replace("_", "-");
  const base = want.split("-")[0];
  const norm = (v: V) => v.lang.toLowerCase().replace("_", "-");
  const rank = (v: V) => (v.localService ? 0 : 1) + (v.default ? -0.5 : 0);
  const exact = voices.filter((v) => norm(v) === want).sort((a, b) => rank(a) - rank(b));
  if (exact.length) return exact[0];
  const same = voices.filter((v) => norm(v).split("-")[0] === base).sort((a, b) => rank(a) - rank(b));
  return same[0] ?? null;
}

/** At most this many words get their own button; a longer text is heard whole. */
export const MAX_WORD_BUTTONS = 14;

/** The words of a phrase, in the language's own way of splitting them (Japanese and Chinese have no spaces). */
export function speakableWords(text: string, lang: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: "word" }) => { segment: (t: string) => Iterable<{ segment: string; isWordLike?: boolean }> } }).Segmenter;
  if (Seg) {
    const out: string[] = [];
    for (const s of new Seg(lang, { granularity: "word" }).segment(text)) if (s.isWordLike) out.push(s.segment);
    return out;
  }
  return text.split(/[\s\p{P}]+/u).filter(Boolean);
}

/** The rate for «Αργά»: slow enough to follow each syllable, not so slow the voice breaks words apart. */
export const SLOW_RATE = 0.6;
