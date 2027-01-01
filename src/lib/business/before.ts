import { spansText, type Profile, type Span } from "@/lib/business/profile";

/**
 * BEFORE IT GOES OUT, BESIDES THE PRICES (docs/MASTER.md, Part 18 §5.8: «ωράρια που άλλαξαν, σύνδεσμοι που
 * δεν ανοίγουν»): what a site or a post says about when the shop is open and how to reach it, held
 * beside «Η επιχείρησή μου». By rules and by no model, and only what is sure: an hour counts when the
 * name of its day stands right before it, and a phone only when the work has none that is the shop's.
 *
 * It says; it never stops anybody and changes nothing. Pure: scripts/tests/business-before.test.mjs.
 */
export type Apart = { what: "hours"; day: number; said: string; real: Span[] } | { what: "phone" | "email"; said: string; real: string } | { what: "link"; said: string };

/** Monday to Sunday as people write them, without accents. The whole words first. */
const DAYS: readonly (readonly string[])[] = [
  ["δευτερα", "δευ", "monday", "mon", "montag", "lundi", "lunes", "lunedi", "segunda"], ["τριτη", "τρι", "tuesday", "tue", "dienstag", "mardi", "martes", "martedi", "terca"],
  ["τεταρτη", "τετ", "wednesday", "wed", "mittwoch", "mercredi", "miercoles", "mercoledi", "quarta"], ["πεμπτη", "πεμ", "thursday", "thu", "donnerstag", "jeudi", "jueves", "giovedi", "quinta"],
  ["παρασκευη", "παρ", "friday", "fri", "freitag", "vendredi", "viernes", "venerdi", "sexta"], ["σαββατο", "σαβ", "saturday", "sat", "samstag", "samedi", "sabado", "sabato"],
  ["κυριακη", "κυρ", "sunday", "sun", "sonntag", "dimanche", "domingo", "domenica"],
];
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, "σ");
const DAY_AT = new RegExp(`(?<![\\p{L}\\p{N}])(?:${DAYS.flat().sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}\\p{N}])`, "gu");
const dayOf = (word: string): number => DAYS.findIndex((names) => names.includes(word));
/** «9:00 – 17.00», «9:00 έως 17:00», "9:00 to 17:00". */
const SPAN = /(?<![\d:.])([01]?\d|2[0-3])[:.]([0-5]\d)\s*(?:-|–|—|εωσ|μεχρι|ως|to|bis|a|à)\s*([01]?\d|2[0-4])[:.]([0-5]\d)(?![\d:.])/gu;
/** As far before an hour as the name of its day is looked for, past the other hours of the same day. */
const NEAR = 24;

/** What somebody reads of a page: no tags, scripts or styles, one line for each of its rows. */
export const wordsOfPage = (html: string): string => (/<[a-z!/]/i.test(html) ? html.replace(/<(script|style)(?=[\s>])[^>]*>[\s\S]*?<\/\1\s*>/gi, " ").replace(/<\/(?:p|li|tr|div|h[1-6]|section|dl|ul|ol)\s*>|<br\s*\/?>/gi, "\n").replace(/<[^<>]{0,2000}>/g, " ") : html).replace(/&nbsp;|&#160;/g, " ").replace(/&ndash;|&#8211;/g, "–").replace(/&amp;/g, "&");

const two = (s: string) => s.padStart(2, "0");
/** The hours that stand after the name of a day, each with its day. */
export function hoursIn(text: string): { day: number; span: Span; said: string }[] {
  return plain(text).split("\n").flatMap((line) => {
    const days = [...line.matchAll(DAY_AT)].map((m) => ({ day: dayOf(m[0]), end: m.index + m[0].length }));
    let last = -1;
    return [...line.matchAll(SPAN)].flatMap((m) => {
      const before = days.filter((d) => d.end <= m.index).at(-1), from = before && (last > before.end ? last : before.end);
      if (!before || m.index - from! > NEAR) return [];
      last = m.index + m[0].length;
      const to = `${two(m[3])}:${m[4]}`;
      return [{ day: before.day, span: { from: `${two(m[1])}:${m[2]}`, to: to === "24:00" ? "00:00" : to }, said: spansText([{ from: `${two(m[1])}:${m[2]}`, to }]) }];
    });
  });
}

const PHONE = /(?<![\d\p{L}/.:-])\+?\d[\d\s().-]{8,18}\d(?![\d\p{L}/-])/gu, MAIL = /[^\s<>"'()@:;,]+@[^\s<>"'()@:;,]+\.[a-z]{2,}/gi;
/** The last ten digits: with or without the code of the country it is the same phone. */
const digits = (s: string) => s.replace(/\D/g, "").slice(-10);
/** Ten digits, or up to thirteen with the code of a country. */
const isPhone = (s: string) => { const n = s.replace(/\D/g, "").length; return n >= 10 && n <= 13 && !isDate(s); };
const isDate = (s: string) => /^\s*\d{1,4}[-./ ]\d{1,2}[-./ ]\d{1,4}\s*$/.test(s);

/** Where a piece of work and the profile are apart. What the profile does not say is not asked about. */
export function apart(text: string, p: Pick<Profile, "hours" | "phone" | "email">): Apart[] {
  const words = wordsOfPage(text), out: Apart[] = [];
  if (p.hours) for (const h of hoursIn(words)) {
    const real = p.hours[h.day] ?? [];
    if (!real.some((s) => s.from === h.span.from && s.to === h.span.to) && !out.some((o) => o.what === "hours" && o.day === h.day && o.said === h.said)) out.push({ what: "hours", day: h.day, said: h.said, real });
  }
  const phones = [...words.matchAll(PHONE)].map((m) => m[0].trim()).filter(isPhone), mails = [...words.matchAll(MAIL)].map((m) => m[0].replace(/\.$/, ""));
  if (p.phone && phones.length && !phones.some((s) => digits(s) === digits(p.phone))) out.push({ what: "phone", said: phones[0], real: p.phone });
  if (p.email && mails.length && !mails.some((s) => s.toLowerCase() === p.email.toLowerCase())) out.push({ what: "email", said: mails[0], real: p.email });
  return out.slice(0, 12);
}

/** The pages of others that a site sends its visitors to, each once. */
export function linksOut(html: string, most = 12): string[] {
  const all = [...html.matchAll(/<a(?=\s)[^>]*?\shref\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)].map((m) => (m[1] ?? m[2]).replace(/&amp;/g, "&").trim()).filter((u) => /^https:\/\//i.test(u));
  return [...new Set(all.map((u) => u.replace(/#.*$/, "")))].slice(0, most);
}
