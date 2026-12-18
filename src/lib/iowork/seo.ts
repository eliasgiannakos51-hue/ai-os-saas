// BOUNDARY-FORMAT: html
//
// The patterns below match HTML tag and attribute names (<title>, <meta
// name="description">, <h1>, alt=, rel="canonical"), which are ASCII by the
// HTML specification. The page's own words inside them are never matched
// with a boundary — they are only counted and quoted.
//
// Declared for scripts/tests/untrusted-boundaries.test.mjs.

/**
 * AN SEO CHECK OF A REAL PAGE, MEASURED, NOT GUESSED (2026-12-18, the
 * owner's list «SEO ιστοσελίδας / Έρευνα λέξεων-κλειδιών»). IOWork's
 * research step (api/iowork/device/research) reads the page the person
 * named through the Rebuild tool's guarded fetch (lib/rebuild/reference.ts
 * readPublicHtml — public https pages only), and THIS file measures what
 * an SEO check looks at. The measurements go to the model as facts it may
 * not change; it then searches the web for the keywords and the
 * competitors and writes the report.
 *
 * Pure: scripts/tests/iowork-commands.test.mjs runs it.
 */

export type SeoFacts = {
  url: string;
  title: string;
  titleLength: number;
  description: string;
  descriptionLength: number;
  lang: string;
  canonical: string;
  robots: string;
  viewport: boolean;
  h1: string[];
  h2: string[];
  images: number;
  imagesWithoutAlt: number;
  links: { internal: number; external: number };
  words: number;
  openGraph: boolean;
  structuredData: boolean;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s.replace(/&#(\d{1,6});/g, (_m, n: string) => (Number(n) > 0 && Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : " ")).replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
const text = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const attr = (tag: string, name: string) => decode(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(2).find((v) => v !== undefined) ?? "").trim();
const metaTags = (html: string) => html.match(/<meta\b[^>]*>/gi) ?? [];

/** File endings that look like a top-level domain («report.md») and never are one here. */
const FILE_ENDINGS = /\.(md|txt|pdf|docx?|xlsx?|csv|pptx?|png|jpe?g|svg|zip|json)$/i;

/** The page address the person named in their words («https://…» or «mysite.gr/page»), if any. */
export function pageInTask(task: string): string | null {
  const full = /https:\/\/[^\s"'<>«»]+/i.exec(task)?.[0];
  if (full) return full.replace(/[.,;:!?)]+$/, "");
  for (const m of task.matchAll(/(?:^|[\s«(])((?:[a-z0-9-]+\.)+[a-z]{2,12}(?:\/[^\s"'<>«»]*)?)/gi)) {
    const bare = m[1].replace(/[.,;:!?)]+$/, "");
    const hostPart = bare.split("/")[0];
    if (!FILE_ENDINGS.test(hostPart) && !/\//.test(m[0].trim().charAt(0))) return `https://${bare}`;
  }
  return null;
}

/** True when the task asks for an SEO check or keywords for a page. */
export function asksForSeo(task: string): boolean {
  return /seo|λέξεις[- ]κλειδιά|λέξεων[- ]κλειδιών|keywords?|google ranking|κατάταξη στο google|meta description/i.test(task);
}

export function seoFacts(url: string, html: string): SeoFacts {
  const head = /<head\b[\s\S]*?<\/head>/i.exec(html)?.[0] ?? html;
  const metas = metaTags(head);
  const meta = (key: string, value: string) => metas.find((m) => attr(m, key).toLowerCase() === value);
  const title = text(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? "");
  const description = attr(meta("name", "description") ?? "", "content");
  const body = (/<body\b[\s\S]*<\/body>/i.exec(html)?.[0] ?? html).replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " ");
  const headings = (level: number) => [...body.matchAll(new RegExp(`<h${level}\\b[^>]*>([\\s\\S]*?)<\\/h${level}>`, "gi"))].map((m) => text(m[1])).filter(Boolean);
  const images = body.match(/<img\b[^>]*>/gi) ?? [];
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    /* an address that does not parse counts every link as its own */
  }
  let internal = 0;
  let external = 0;
  for (const a of body.match(/<a\b[^>]*>/gi) ?? []) {
    const href = attr(a, "href");
    if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) continue;
    try {
      const to = new URL(href, url).hostname.replace(/^www\./, "");
      if (to === host) internal++;
      else external++;
    } catch {
      /* a link that does not parse is no link */
    }
  }
  const words = text(body).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return {
    url,
    title,
    titleLength: [...title].length,
    description,
    descriptionLength: [...description].length,
    lang: attr(/<html\b[^>]*>/i.exec(html)?.[0] ?? "", "lang"),
    canonical: attr((head.match(/<link\b[^>]*>/gi) ?? []).find((l) => attr(l, "rel").toLowerCase() === "canonical") ?? "", "href"),
    robots: attr(meta("name", "robots") ?? "", "content"),
    viewport: !!meta("name", "viewport"),
    h1: headings(1).slice(0, 10),
    h2: headings(2).slice(0, 30),
    images: images.length,
    imagesWithoutAlt: images.filter((i) => !/\salt\s*=\s*("[^"]+"|'[^']+')/i.test(i)).length,
    links: { internal, external },
    words,
    openGraph: metas.some((m) => /^og:/i.test(attr(m, "property"))),
    structuredData: /<script\b[^>]*application\/ld\+json/i.test(html),
  };
}

/** The words of a page as a reader sees them (no scripts, styles or menus' markup), at most `max` characters. */
export function pageText(html: string, max = 60_000): string {
  const body = (/<body\b[\s\S]*<\/body>/i.exec(html)?.[0] ?? html).replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ");
  const withBreaks = body.replace(/<\/(p|div|li|h[1-6]|tr|section|article|br)\s*>|<br\s*\/?>/gi, "\n").replace(/<(td|th)\b[^>]*>/gi, " | ");
  return decode(withBreaks.replace(/<[^>]*>/g, " ")).replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim().slice(0, max);
}

/** The facts as the model reads them, with what a good page has beside each. */
export function seoBrief(f: SeoFacts): string {
  const yes = (b: boolean) => (b ? "yes" : "NO");
  return [
    `MEASURED ON ${f.url} (facts read from the page's HTML by IONEXA — report them exactly, do not re-guess them):`,
    `- <title>: «${f.title}» — ${f.titleLength} characters (good: 30–60)`,
    `- meta description: ${f.description ? `«${f.description}» — ${f.descriptionLength} characters (good: 70–160)` : "MISSING"}`,
    `- <html lang>: ${f.lang || "MISSING"}; canonical: ${f.canonical || "none"}; robots: ${f.robots || "not set (indexable)"}; mobile viewport: ${yes(f.viewport)}`,
    `- H1: ${f.h1.length} (good: exactly 1)${f.h1.length ? ` — ${f.h1.map((h) => `«${h.slice(0, 120)}»`).join(", ")}` : ""}`,
    `- H2: ${f.h2.length}${f.h2.length ? ` — ${f.h2.slice(0, 12).map((h) => `«${h.slice(0, 80)}»`).join(", ")}` : ""}`,
    `- images: ${f.images}, of which WITHOUT alt text: ${f.imagesWithoutAlt}`,
    `- links: ${f.links.internal} internal, ${f.links.external} external; words of text: ${f.words}`,
    `- Open Graph tags (sharing): ${yes(f.openGraph)}; structured data (JSON-LD): ${yes(f.structuredData)}`,
  ].join("\n");
}
