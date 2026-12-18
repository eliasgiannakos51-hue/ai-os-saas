/**
 * A LOGO OR GRAPHIC, DRAWN AS SVG, MADE SAFE TO OPEN (2026-12-18, the
 * owner's list «Φωτογραφίες, βίντεο και γραφιστική»: λογότυπα, αφίσες,
 * διαγράμματα, storyboard). The model writes the SVG markup
 * (api/iowork/device/make, makeGraphic); this decides what of it reaches the
 * person's computer.
 *
 * An SVG is a document a browser RUNS: a <script>, an onload=, a
 * javascript: link, a <foreignObject> with HTML in it, an <image> or a
 * <use> pointing at another site all execute or fetch when the file is
 * opened. So this is an allow-by-construction check, not a cleanup:
 * anything of that kind makes the answer unusable (nothing is half-kept),
 * and the computer refuses the same markers again before it saves
 * (svg_is_plain in the IOWork agent crate, agent.rs).
 *
 * Pure: scripts/tests/iowork-commands.test.mjs runs it.
 */

/** An SVG at most this long (a logo is a few KB; a poster tens). */
export const MAX_SVG_CHARS = 400_000;

/** Markers that run something, reach out, or embed HTML. Case-blind. */
const FORBIDDEN = [
  /<script/i,
  /<foreignobject/i,
  /<iframe/i,
  /<embed/i,
  /<object/i,
  /<!doctype/i,
  /<!entity/i,
  /javascript:/i,
  /vbscript:/i,
  /data:text\/html/i,
  /@import/i,
  // An event handler attribute: whitespace, on…, then = (onload=, onclick =).
  /[\s"'/]on[a-z]+\s*=/i,
  // Any link or style reference that leaves the file: href / xlink:href /
  // url(...) to anything but an id inside it (#…) or an embedded picture.
  /href\s*=\s*["']\s*(?!#|data:image\/(?:png|jpeg|gif|webp);base64,)/i,
  /url\(\s*["']?\s*(?!#|data:image\/(?:png|jpeg|gif|webp);base64,)/i,
];

/**
 * The SVG to save, or null when it is not one plain picture: it must be a
 * single <svg …>…</svg> element with a viewBox (so it scales), nothing
 * before or after it but an XML declaration and whitespace, and none of
 * the FORBIDDEN markers anywhere.
 */
export function plainSvg(raw: string): string | null {
  const text = raw.trim().replace(/^```(?:svg|xml)?\s*/i, "").replace(/```\s*$/, "").trim();
  if (!text || text.length > MAX_SVG_CHARS) return null;
  const body = text.replace(/^<\?xml[^>]*\?>\s*/i, "");
  if (!/^<svg[\s>]/i.test(body) || !/<\/svg>$/i.test(body)) return null;
  if ((body.match(/<svg[\s>]/gi) ?? []).length !== 1) return null;
  const open = /^<svg[^>]*>/i.exec(body)?.[0] ?? "";
  if (!/viewBox\s*=/i.test(open)) return null;
  if (FORBIDDEN.some((re) => re.test(body))) return null;
  const withNs = /xmlns\s*=/.test(open) ? body : body.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return `<?xml version="1.0" encoding="UTF-8"?>\n${withNs}\n`;
}

/** What the model is told: one picture, drawn, nothing that runs or reaches out. */
export const GRAPHIC_SYSTEM_PROMPT = [
  "You are a senior graphic designer. You draw ONE finished graphic as SVG markup with the draw_svg tool: a logo, an icon, a poster, a banner, a diagram or a storyboard page — whatever the person asked for, in their language for any words in it.",
  "Rules for the SVG:",
  "- One <svg> element with xmlns and a viewBox (a logo: viewBox=\"0 0 512 512\"; a poster: \"0 0 1240 1754\"; a banner: \"0 0 1500 500\"; a diagram or storyboard: whatever fits). No width/height in px needed.",
  "- Shapes, paths, gradients, text with font-family stacks people have (e.g. 'Helvetica Neue, Arial, sans-serif'). Text must stay inside the canvas.",
  "- NEVER <script>, event attributes (onload, onclick…), <foreignObject>, <iframe>, <image> or href/url() to anything outside the file (only #ids inside it), @import or web fonts.",
  "- A logo: a simple, memorable mark that works small and in one colour, with the name set beside or under it; a deliberate palette of 2–3 colours; generous spacing; nothing clip-art-like.",
  "- Never copy or imitate an existing brand's logo, mascot or trademark, or a known character. If asked to, draw an original one in the requested spirit instead.",
  "Then a one-sentence reply in the person's language saying what you drew.",
].join("\n");

export const DRAW_SVG_TOOL = {
  name: "draw_svg",
  description: "The finished graphic as SVG markup, and one sentence about it.",
  inputSchema: {
    type: "object",
    properties: {
      svg: { type: "string", description: "The whole SVG document, starting with <svg and ending with </svg>." },
      reply: { type: "string", description: "One sentence, in the person's language, saying what was drawn." },
    },
    required: ["svg", "reply"],
  },
} as const;
