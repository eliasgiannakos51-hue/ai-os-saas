/**
 * CUTTING A VIDEO INTO CLIPS ON THE DEVICE (2026-12-19, the owner's list
 * of 510: 140 «μεγάλα βίντεο σε μικρά αποσπάσματα», 283 «podcast σε
 * σύντομα βίντεο», 136/139 light and look — «δρόμος χωρίς κλειδί»).
 *
 * The person's own video is played in their browser and the chosen part
 * recorded again (lib/editing/record.ts): cut, made vertical for
 * Shorts / Reels / TikTok, given a look, and a caption. Nothing is
 * uploaded, no provider, no key, no charge.
 *
 * Pure: the clip arithmetic and the words typed in the field are read
 * here, and scripts/tests/clip-editor.test.mjs runs them.
 */

export type Clip = { start: number; end: number };
export const FILTERS = ["none", "bw", "vivid", "bright", "warm", "cool"] as const;
export type ClipFilter = (typeof FILTERS)[number];
export const MAX_CLIPS = 30;
export const MIN_CLIP = 1;

/** The canvas filter for a look (CanvasRenderingContext2D.filter). */
export const FILTER_CSS: Record<ClipFilter, string> = {
  none: "none",
  bw: "grayscale(1) contrast(1.1)",
  vivid: "saturate(1.45) contrast(1.08)",
  bright: "brightness(1.15) contrast(1.05)",
  warm: "sepia(0.25) saturate(1.2)",
  cool: "hue-rotate(-12deg) saturate(1.05) brightness(1.03)",
};

/** "1:05", "65", "1:02:03", "65s", "1.5" → seconds; null when it is not a time. */
export function parseTime(raw: string): number | null {
  const s = raw.trim().replace(/s$/i, "").replace(",", ".");
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(s);
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

/** A clip inside the video, at least MIN_CLIP long, start before end. Null when nothing is left. */
export function clampClip(c: Clip, duration: number): Clip | null {
  const start = Math.max(0, Math.min(c.start, c.end));
  const end = Math.min(duration, Math.max(c.start, c.end));
  return end - start >= MIN_CLIP ? { start, end } : null;
}

/** The whole video in `n` equal clips (2…MAX_CLIPS). */
export function equalParts(duration: number, n: number): Clip[] {
  const k = Math.max(2, Math.min(MAX_CLIPS, Math.floor(n)));
  const len = duration / k;
  return Array.from({ length: k }, (_, i) => ({ start: i * len, end: (i + 1) * len })).filter((c) => c.end - c.start >= MIN_CLIP);
}

/** Clips of at most `seconds` each, covering the whole video — «κόψε το σε 60άρια για Shorts». */
export function partsOf(duration: number, seconds: number): Clip[] {
  const len = Math.max(MIN_CLIP, seconds);
  const out: Clip[] = [];
  for (let s = 0; s < duration && out.length < MAX_CLIPS; s += len) out.push({ start: s, end: Math.min(duration, s + len) });
  return out.filter((c) => c.end - c.start >= MIN_CLIP);
}

export type EditWords =
  | { kind: "upscale"; on: boolean }
  | { kind: "cut"; clip: Clip }
  | { kind: "parts"; clips: Clip[] }
  | { kind: "vertical"; on: boolean }
  | { kind: "filter"; filter: ClipFilter }
  | { kind: "caption"; text: string };

/** Words typed in the field, read as an edit — free, no model (Greek and English). */
export function editFromWords(raw: string, duration: number): EditWords | null {
  const t = raw.toLowerCase();
  const caption = /(?:λεζάντα|τίτλος|caption|title)\s*[:：]\s*(.+)$/i.exec(raw);
  if (caption) return { kind: "caption", text: caption[1].trim().slice(0, 120) };
  const range = /(\d[\d:.,]*s?)\s*(?:-|–|έως|ως|μέχρι|to|until)\s*(\d[\d:.,]*s?)/.exec(t);
  if (range) {
    const a = parseTime(range[1]), b = parseTime(range[2]);
    const clip = a !== null && b !== null ? clampClip({ start: a, end: b }, duration) : null;
    if (clip) return { kind: "cut", clip };
  }
  if (/μεγάλωσ|μεγέθυν|2x|2×|upscale|bigger|higher resolution|μεγαλύτερη ανάλυση/.test(t)) return { kind: "upscale", on: !/χωρίς|όχι|no |off/.test(t) };
  const pieces = /(\d+)\s*(?:κομμάτια|μέρη|κλιπ|clips|parts|pieces)/.exec(t);
  if (pieces) return { kind: "parts", clips: equalParts(duration, Number(pieces[1])) };
  const each = /(?:ανά|κάθε|every|of)\s*(\d+)\s*(?:δευτ|sec|s(?![a-z]))|(\d+)\s*(?:άρια|second clips|-second)/.exec(t);
  if (each) return { kind: "parts", clips: partsOf(duration, Number(each[1] ?? each[2])) };
  if (/shorts|reels|tiktok|κάθετ|vertical|9:16/.test(t)) return { kind: "vertical", on: !/οριζόντ|horizontal|16:9/.test(t) };
  if (/οριζόντ|horizontal|16:9/.test(t)) return { kind: "vertical", on: false };
  if (/ασπρόμαυρ|black and white|b&w/.test(t)) return { kind: "filter", filter: "bw" };
  if (/ζωντ[αά]ν|έντονα χρώματα|vivid/.test(t)) return { kind: "filter", filter: "vivid" };
  if (/φωτειν|bright/.test(t)) return { kind: "filter", filter: "bright" };
  if (/ζεστ|warm/.test(t)) return { kind: "filter", filter: "warm" };
  if (/ψυχρ|cool/.test(t)) return { kind: "filter", filter: "cool" };
  if (/χωρίς φίλτρο|κανονικ|no filter|original/.test(t)) return { kind: "filter", filter: "none" };
  return null;
}

/**
 * WHERE THE PICTURE GOES in the clip's frame: the whole video for a
 * landscape clip; the centre, cut to 9:16, for a vertical one.
 *
 * `upscale` (2026-12-21, the owner's list: 137 «αναβάθμιση ανάλυσης
 * βίντεο»): twice the pixels each way, smoothed, up to 3840 on the long
 * side. What that honestly is: a bigger file that plays sharp on a large
 * screen, NOT detail that was not filmed; inventing detail needs a
 * provider, and the screen says so (dashboard.editing.clips.upscaleNote).
 */
export const MAX_UPSCALED_SIDE = 3840;
export function cropFor(videoW: number, videoH: number, vertical: boolean, upscale = false): { sx: number; sy: number; sw: number; sh: number; outW: number; outH: number } {
  if (!vertical) {
    const scale = upscale ? Math.min(2, MAX_UPSCALED_SIDE / Math.max(videoW, videoH)) : Math.min(1, 1920 / Math.max(videoW, videoH));
    return { sx: 0, sy: 0, sw: videoW, sh: videoH, outW: Math.round((videoW * scale) / 2) * 2, outH: Math.round((videoH * scale) / 2) * 2 };
  }
  const want = 9 / 16;
  const sw = videoW / videoH > want ? videoH * want : videoW;
  const sh = videoW / videoH > want ? videoH : videoW / want;
  // 1080×1920 is what Shorts, Reels and TikTok take; 2× of that is 2160×3840.
  return { sx: (videoW - sw) / 2, sy: (videoH - sh) / 2, sw, sh, outW: upscale ? 2160 : 1080, outH: upscale ? 3840 : 1920 };
}
