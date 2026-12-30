/**
 * WHICH FILES THE AUTO EDIT MAY TOUCH — the safe heart of «κάνε βίντεο με τις
 * φωτογραφίες στον υπολογιστή» (the owner, 2026-12-30). When the Assistant
 * points the Auto Edit at a folder on the computer, EVERY name found there
 * passes through here first, and only still images and video come out: a
 * script, an app, an archive, a document — anything that is not plainly a
 * photo or a clip — is dropped, by name, before it is ever read or drawn.
 *
 * This is an ALLOWLIST, not a blocklist: a name is kept only when its last
 * extension is one of the picture or video kinds below, so an unknown or a
 * disguised extension («holiday.jpg.exe» → `exe`) falls through and is
 * dropped. Nothing here reads a file, opens it, or reaches the network; it
 * is pure string work, run by scripts/tests/assistant-media.test.mjs.
 */

export type MediaKind = "image" | "video";

/** Still-image kinds the editor can draw on a canvas. */
export const IMAGE_EXT = ["jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "bmp", "tif", "tiff", "avif"] as const;
/** Video kinds a browser can usually decode and play muted on a canvas. */
export const VIDEO_EXT = ["mp4", "mov", "webm", "m4v", "avi", "mkv", "mpg", "mpeg", "3gp", "ogv"] as const;

/** The most we take from one folder, so a huge library does not freeze the device. */
export const MAX_MEDIA = 40;

/** The last extension of a file name, lower case, or "" when there is none. */
export function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name; // a path keeps only its last part
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase().trim() : "";
}

/** "image", "video", or null when the name is not a kind the editor accepts. */
export function mediaKind(name: string): MediaKind | null {
  const ext = extensionOf(name);
  if ((IMAGE_EXT as readonly string[]).includes(ext)) return "image";
  if ((VIDEO_EXT as readonly string[]).includes(ext)) return "video";
  return null;
}

/** True only for a photo or a clip: the one gate the folder's files pass. */
export function isSafeMedia(name: string): boolean {
  return mediaKind(name) !== null;
}

export type PickedMedia = { name: string; kind: MediaKind };
export type MediaPick = {
  /** the photos and clips to use, newest-name order, capped at MAX_MEDIA. */
  media: PickedMedia[];
  /** how many names were not a photo or a clip (a script, a doc, an app…). */
  dropped: number;
  /** how many safe files were left out because the folder held more than MAX_MEDIA. */
  over: number;
};

/**
 * From every name in a folder, keep only the photos and clips. Duplicates
 * (same name, case ignored) collapse to one; the rest are ordered by name so
 * a numbered burst (IMG_2, IMG_10) reads in order, then capped at MAX_MEDIA.
 */
export function pickMedia(names: string[], opts: { max?: number } = {}): MediaPick {
  const max = opts.max ?? MAX_MEDIA;
  const seen = new Set<string>();
  const safe: PickedMedia[] = [];
  let dropped = 0;
  for (const raw of names) {
    const name = (raw.split(/[\\/]/).pop() ?? raw).trim();
    if (!name) { continue; }
    const kind = mediaKind(name);
    if (!kind) { dropped++; continue; }
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    safe.push({ name, kind });
  }
  safe.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  const over = Math.max(0, safe.length - max);
  return { media: safe.slice(0, max), dropped, over };
}
