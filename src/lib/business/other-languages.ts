import type { Profile } from "@/lib/business/profile";
import { resolveLanguage } from "@/lib/text/resolve-language";

/**
 * THE SAME BUSINESS IN OTHER LANGUAGES (docs/MASTER.md, Part 18 §5.7 «Για τους τουρίστες: μενού, site
 * και πινακίδες, με ίδιο γλωσσάρι παντού· όταν αλλάξει το ελληνικό, ενημερώνονται όλα»).
 *
 * IT IS A GLOSSARY: for each language, every phrase of the profile beside what it is there. A price is
 * in none of them, so a price that changes is right in every language at once. A phrase that changes
 * is a new phrase, with nothing beside it: that is how the page knows what is left to translate, and
 * why it never shows a translation of words that are no longer there.
 *
 * Pure: the page, the card, the sign and scripts/tests/business-languages.test.mjs all run it.
 */
export type Glossary = Record<string, string>;
export type Others = Record<string, Glossary>;
/** The languages of the product, and so of whoever opens the card: each is a whole page of Ionexa's own words too. */
export const CARD_LANGUAGES = ["en", "de", "fr", "it", "es", "pt", "el", "ar", "ja", "zh"] as const;
export const MOST_LANGUAGES = 6;
/** All of them together: the row in the database has an end (business_profiles_size_check). */
export const MOST_OTHER_CHARS = 120_000;
const MOST_PHRASE = 900;

type Said = Pick<Profile, "kind" | "about" | "products" | "faq" | "links">;
/** Every phrase there is to translate, once each, in the order it is read. Names, addresses and prices are not among them. */
export function phrasesOf(p: Said): string[] {
  const all = [p.kind, p.about, ...p.products.flatMap((x) => [x.name, x.note]), ...p.faq.flatMap((f) => [f.q, f.a]), ...p.links.map((l) => l.label)];
  return [...new Set(all.filter((s) => /\p{L}/u.test(s)))];
}
export const spoken = (p: Said, page: string): string => resolveLanguage(phrasesOf(p).join("\n").slice(0, 2_000), page);

/** What is still without a translation there. */
export const missingIn = (p: Said & { other: Others }, language: string): string[] => phrasesOf(p).filter((s) => !p.other[language]?.[s]);

/** What is stored, made safe: known languages, phrases that are still in the profile, and an end. */
export function cleanOthers(raw: unknown, p: Said): Others {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const phrases = new Set(phrasesOf(p)), out: Others = {};
  let left = MOST_OTHER_CHARS;
  for (const language of CARD_LANGUAGES) {
    const given = (raw as Record<string, unknown>)[language];
    if (!given || typeof given !== "object" || Array.isArray(given) || Object.keys(out).length >= MOST_LANGUAGES) continue;
    const mine: Glossary = {};
    for (const s of phrases) {
      const v = (given as Record<string, unknown>)[s];
      if (typeof v !== "string") continue;
      const said = v.replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim().slice(0, MOST_PHRASE);
      left -= s.length + said.length + 8;
      if (said && left > 0) mine[s] = said;
    }
    // A language that was chosen and has nothing yet stays chosen.
    out[language] = mine;
  }
  return out;
}

/** The profile as it is read there. What has no translation stays as it was written: a dish in Greek is better than a dish that is not on the menu. */
export function inLanguage<T extends Said & { other: Others }>(p: T, language: string): T {
  const g = p.other[language];
  if (!g) return p;
  const to = (s: string) => g[s] ?? s;
  return { ...p, kind: to(p.kind), about: to(p.about), products: p.products.map((x) => ({ ...x, name: to(x.name), note: to(x.note) })), faq: p.faq.map((f) => ({ q: to(f.q), a: to(f.a) })), links: p.links.map((l) => ({ ...l, label: to(l.label) })) };
}

/** Which of its languages somebody who reads `page` sees: their own, else English, else the one it was written in (null). Only one that has something in it. */
export function languageFor(p: Said & { other: Others }, page: string): string | null {
  const has = (l: string) => Object.keys(p.other[l] ?? {}).length > 0;
  if (spoken(p, page) === page) return null;
  return has(page) ? page : has("en") ? "en" : null;
}

/** The phrases of the business that are in these words, each with what it is there: what every other translation of the account is told to use. */
export function knownIn(p: { other: Others }, language: string, words: string, most = 80): [string, string][] {
  const g = p.other[language] ?? {}, low = words.toLocaleLowerCase();
  return Object.entries(g).filter(([s, v]) => s.length >= 3 && s.length <= 80 && s !== v && low.includes(s.toLocaleLowerCase())).sort((a, b) => b[0].length - a[0].length).slice(0, most);
}
export const knownLine = (pairs: readonly (readonly [string, string])[]): string =>
  pairs.length === 0 ? "" : ` These words of the person's own business already have a translation that their customers see elsewhere. Use exactly these, in the form the sentence needs: ${pairs.map(([s, v]) => `«${s}» is «${v}»`).join("; ")}.`;
