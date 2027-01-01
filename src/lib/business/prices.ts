import { readPrice, type Product } from "@/lib/business/profile";

/**
 * A PRICE, WHEREVER IT IS WRITTEN (docs/MASTER.md, Part 18: §5.1 «όταν αλλάξει μια τιμή, δείχνει πού
 * αλλού εμφανίζεται», and §5.8, «τιμές που δεν συμφωνούν με το προφίλ»). Found by rules and by no
 * model: a product's name, and the first price after it, before another product's name and within
 * the reach of one line of a price list.
 *
 * Only the digits are ever changed, so the page keeps its own way of writing them. Pure:
 * scripts/tests/business-profile.test.mjs runs it.
 */
export type Written = { name: string; at: number; said: string; price: number };

/** The same length as the text, letter for letter, so that a place in one is the same place in the other. */
const flat = (s: string) => Array.from({ length: s.length }, (_, i) => s[i].normalize("NFD").charAt(0).toLowerCase().replace("ς", "σ")).join("");
/** What a browser shows and nothing else: a tag, a script or a style is not a place a price is read from. */
const shown = (s: string) => s.replace(/<(script|style)(?=[\s>])[^>]*>[\s\S]*?<\/\1\s*>/gi, (m) => "\u0001".repeat(m.length)).replace(/<[^<>]{0,2000}>/g, (m) => "\u0001".repeat(m.length)).replace(/&nbsp;|&#160;/g, (m) => " ".padEnd(m.length, "\u0001")).replace(/&euro;|&#8364;/g, (m) => "€".padEnd(m.length, "\u0001"));
const GAP = "[\\s\\u0001]*", AMOUNT = "\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?", SIGN = "€|ευρω|eur(?:o|os)?(?![a-z])|\\$|£|usd|gbp|chf";
/** With the sign of a currency beside it, or with its two cents. */
const PRICE = new RegExp(`(?<![\\d.,])(?:(?:€|\\$|£)${GAP}(${AMOUNT})|(${AMOUNT})${GAP}(?:${SIGN})|(\\d+[.,]\\d{2})(?![\\d%]|[.,]\\d|${GAP}%))`, "g");
/** One line of a price list, counted in what is read. */
const REACH = 160;
/** «Καφές και κουλούρι 3 €» is a thing of its own with a price of its own, and so is «Καφές με γάλα». */
const WITH = /^[\s\u0001]*(?:\+|&|(?:και|κι|με|συν|and|with|und|mit|et|avec|y|con|e|com)(?![\p{L}\p{N}]))/u;
/** Where the line of a name ends: its row, its item, its card, the next heading; its paragraph when it is in one. In words without tags, the line. */
function lineEnd(text: string, from: number): number {
  const rest = text.slice(from), cut = (re: RegExp) => { const i = rest.search(re); return i < 0 ? rest.length : i; };
  if (!/<[a-z!/]/i.test(text)) return from + cut(/\n/);
  const paragraph = cut(/<\/p\b/i);
  return from + Math.min(cut(/<\/(?:li|tr|article|section|ul|ol|table|dl)\b|<h[1-6]\b/i), paragraph < cut(/<\/h[1-6]\b/i) ? paragraph : rest.length);
}

const named = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${flat(name).split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\u0001]+")}(?![\\p{L}\\p{N}])`, "gu");

/** Every price written beside one of these products. */
export function pricesIn(text: string, products: readonly Pick<Product, "name">[]): Written[] {
  const seen = shown(text), low = flat(seen);
  const places = products.flatMap((p) => (p.name.trim().length < 2 ? [] : [...low.matchAll(named(p.name))].map((m) => ({ name: p.name, from: m.index, to: m.index + m[0].length }))));
  // «Καφές φίλτρου» is not «Καφές»: where two names begin together or one is inside the other, the longer one is meant.
  const real = places.filter((a) => !places.some((b) => b !== a && b.from <= a.from && b.to >= a.to && b.to - b.from > a.to - a.from)).sort((a, b) => a.from - b.from);
  const out: Written[] = [];
  real.forEach((p, i) => {
    let end = p.to, read = 0;
    if (WITH.test(low.slice(p.to, p.to + 400))) return;
    const stop = Math.min(lineEnd(text, p.to), real[i + 1]?.from ?? low.length);
    while (end < stop && read < REACH) if (low[end++] !== "\u0001") read++;
    const m = [...low.slice(p.to, end).matchAll(PRICE)][0];
    if (!m) return;
    const said = (m[1] ?? m[2] ?? m[3])!, price = readPrice(said), at = p.to + m.index + m[0].indexOf(said);
    if (price !== null && !out.some((w) => w.at === at)) out.push({ name: p.name, at, said, price });
  });
  return out;
}

/** The new price, written the way the old one was: its mark, and its cents if it had any or needs them. */
export function inTheWay(said: string, price: number): string {
  const m = /([.,])(\d{1,2})$/.exec(said), mark = m?.[1] ?? (/\d\.\d{3}/.test(said) ? "," : said.includes(",") ? "." : ","), groups = /(\d)([.,])\d{3}(?!\d)/.exec(said)?.[2] ?? "";
  const [whole, cents] = price.toFixed(2).split(".");
  const big = groups ? whole.replace(/\B(?=(\d{3})+$)/g, groups) : whole;
  return m || cents !== "00" ? `${big}${mark}${cents}` : big;
}

export type Change = { name: string; was: number; now: number };
/** The text with the changed prices in it, and how many. A price that is neither the old one nor the new one is somebody's own and stays. */
export function withPrices(text: string, products: readonly Pick<Product, "name">[], changes: readonly Change[]): { text: string; count: number } {
  let out = text, count = 0;
  for (const w of pricesIn(text, products).sort((a, b) => b.at - a.at)) {
    const c = changes.find((x) => x.name === w.name);
    if (!c || w.price !== c.was || c.now === c.was) continue;
    out = out.slice(0, w.at) + inTheWay(w.said, c.now) + out.slice(w.at + w.said.length);
    count++;
  }
  return { text: out, count };
}

export type Disagreement = { name: string; said: string; price: number; real: number };
/** Where the text says one price and the profile another. */
export function disagreements(text: string, products: readonly Pick<Product, "name" | "price">[]): Disagreement[] {
  const real = new Map(products.map((p) => [p.name, p.price]));
  return pricesIn(text, products).flatMap((w) => { const r = real.get(w.name); return r == null || r === w.price ? [] : [{ name: w.name, said: w.said, price: w.price, real: r }]; });
}

/** Every string inside a stored piece of work (a deck, a set of posts), each through `f`. */
export function eachString<T>(value: T, f: (s: string) => string): T {
  if (typeof value === "string") return f(value) as T;
  if (Array.isArray(value)) return value.map((v) => eachString(v, f)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, eachString(v, f)])) as T;
  return value;
}
/** The words of a stored piece of work, one under the other, for looking only. */
export function wordsOf(value: unknown): string {
  const all: string[] = [];
  eachString(value, (s) => { all.push(s); return s; });
  return all.join("\n\n");
}
