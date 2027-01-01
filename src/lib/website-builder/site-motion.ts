import { findPageBoxes } from "@/lib/website-boxes";

/**
 * HOW A SITE MOVES («Motion», docs/QUEUE.md ST1), behind the switch "site-stage": seven ways,
 * for the whole site or for one part of it, written into the page as CSS and nothing else, so
 * it goes wherever the page goes: the preview, the address, the download. Somebody whose
 * device asks for less movement sees none of it. Free: no model writes anything.
 *
 * A part carries `data-ionexa-motion`; one <style> holds the ways that are used. Where the
 * browser knows scroll timelines a part comes in as it is scrolled to; where it does not, it
 * comes in as the page opens. No part is ever left unseen: without animation it is as it was.
 */
export const SITE_MOTIONS = ["none", "softFade", "slideUp", "parallax", "glass", "holographic", "typewriter", "hoverLift"] as const;
export type SiteMotion = (typeof SITE_MOTIONS)[number];
export const isSiteMotion = (v: unknown): v is SiteMotion => typeof v === "string" && (SITE_MOTIONS as readonly string[]).includes(v);

const ATTR = "data-ionexa-motion", STYLE_ID = "ionexa-motion";
const at = (way: SiteMotion, what = "") => `[${ATTR}="${way}"]${what}`;
const CARDS = ':is(article,li,figure,[class*="card" i])';
/** Comes in as it is scrolled to, or once as the page opens. */
const comesIn = (selector: string, name: string, seconds: number, easing = "cubic-bezier(.2,.7,.2,1)") =>
  `${selector}{animation:${name} ${seconds}s ${easing} both}@supports (animation-timeline:view()){${selector}{animation:${name} linear both;animation-timeline:view();animation-range:entry 5% entry 75%}}`;

const CSS: Record<Exclude<SiteMotion, "none">, string> = {
  softFade: `@keyframes ionexa-fade{from{opacity:0}}${comesIn(at("softFade"), "ionexa-fade", 0.9)}`,
  slideUp: `@keyframes ionexa-up{from{opacity:0;translate:0 36px}}${comesIn(at("slideUp"), "ionexa-up", 0.8)}`,
  // The picture moves inside its own frame, so nothing around it does.
  parallax: `@keyframes ionexa-drift{from{object-position:50% 20%;background-position-y:20%}to{object-position:50% 80%;background-position-y:80%}}@supports (animation-timeline:view()){${at("parallax")},${at("parallax", ' :is(img,video,[style*="background" i])')}{animation:ionexa-drift linear both;animation-timeline:view()}}`,
  glass: `${at("glass", ` ${CARDS}`)}{background-color:color-mix(in srgb,currentColor 7%,transparent);-webkit-backdrop-filter:blur(14px) saturate(1.3);backdrop-filter:blur(14px) saturate(1.3);box-shadow:inset 0 0 0 1px color-mix(in srgb,currentColor 16%,transparent);transition:background-color .3s}${at("glass", ` ${CARDS}:hover`)}{background-color:color-mix(in srgb,currentColor 12%,transparent)}`,
  holographic: `:where(${at("holographic")}){position:relative}@keyframes ionexa-sheen{from{background-position:120% 0}to{background-position:-20% 0}}${at("holographic", "::after")}{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(115deg,transparent 35%,rgba(120,220,255,.16) 45%,rgba(200,140,255,.14) 52%,rgba(255,170,210,.12) 58%,transparent 68%) 0 0/250% 100% no-repeat;animation:ionexa-sheen 7s ease-in-out infinite alternate}`,
  typewriter: `@keyframes ionexa-type{from{clip-path:inset(-10% 100% -10% 0)}to{clip-path:inset(-10% 0 -10% 0)}}@keyframes ionexa-type-rtl{from{clip-path:inset(-10% 0 -10% 100%)}to{clip-path:inset(-10% 0 -10% 0)}}${at("typewriter", " :is(h1,h2)")}{animation:ionexa-type 1.4s steps(28,end) both}[dir="rtl"] ${at("typewriter", " :is(h1,h2)")}{animation-name:ionexa-type-rtl}`,
  hoverLift: `${at("hoverLift", ` :is(${CARDS.slice(4, -1)},button,a[class])`)}{transition:translate .25s ease}@media (hover:hover){${at("hoverLift", ` :is(${CARDS.slice(4, -1)},button,a[class]):hover`)}{translate:0 -5px}}`,
};

const STYLE = new RegExp(`\\s*<style id="${STYLE_ID}">[\\s\\S]*?</style>`, "gi");
const MARK = new RegExp(`\\s${ATTR}="([a-zA-Z]*)"`, "g");

/** The way each part of the page moves, in the order of findPageBoxes. */
export function motionsOf(html: string): SiteMotion[] {
  return findPageBoxes(html).map((b) => { const m = new RegExp(`^<[^>]*?\\s${ATTR}="([a-zA-Z]*)"`).exec(html.slice(b.start, b.end)); return m && isSiteMotion(m[1]) ? m[1] : "none"; });
}

/** The page with its parts moving so: all of them, or the one at `part`. The same page again when nothing of it changes. */
export function withMotion(html: string, way: SiteMotion, part: number | null = null): string {
  const now = motionsOf(html), want = now.map((m, i) => (part === null || part === i ? way : m));
  let out = html;
  // From the last to the first, so the places of those before it stay true.
  findPageBoxes(html).map((b, i) => ({ b, way: want[i] })).reverse().forEach(({ b, way: w }) => {
    const open = /^<[a-zA-Z][a-zA-Z0-9-]*/.exec(out.slice(b.start))!;
    const tagEnd = b.start + /^<(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(out.slice(b.start))![0].length;
    const tag = out.slice(b.start, tagEnd).replace(MARK, "");
    out = out.slice(0, b.start) + (w === "none" ? tag : `${open[0]} ${ATTR}="${w}"${tag.slice(open[0].length)}`) + out.slice(tagEnd);
  });
  out = out.replace(STYLE, "");
  const used = [...new Set(want)].filter((w): w is Exclude<SiteMotion, "none"> => w !== "none");
  if (used.length === 0) return out;
  const style = `<style id="${STYLE_ID}">@media (prefers-reduced-motion:no-preference){${SITE_MOTIONS.filter((w) => (used as string[]).includes(w)).map((w) => CSS[w as Exclude<SiteMotion, "none">]).join("")}}</style>`;
  const head = /<\/head\s*>/i.exec(out);
  if (head) return `${out.slice(0, head.index)}${style}${out.slice(head.index)}`;
  const body = /<body\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(out);
  return body ? `${out.slice(0, body.index + body[0].length)}${style}${out.slice(body.index + body[0].length)}` : `${style}${out}`;
}
