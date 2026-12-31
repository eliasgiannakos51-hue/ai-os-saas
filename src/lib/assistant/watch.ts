/**
 * WATCHING, INSTEAD OF LOOKING ONCE (the owner's third video, 2026-12-31).
 * While the screen or the camera is open the page itself compares small grey
 * copies of the picture, for free and without sending any of them. Only when
 * something really changed and then settled does one full picture go with a
 * question, so an hour of a still screen costs nothing.
 *
 * Held twice: not more often than GAP_MS, and at most MOST pictures before it
 * stops and says so. What one picture costs is shown before it starts.
 *
 * Pure: scripts/tests/assistant-watch.test.mjs runs it.
 */
export const SMALL = { w: 48, h: 27 };
export const TICK_MS = 1000;
export const GAP_MS = 20_000;
export const MOST = 20;
/** A cell counts as changed past this many of 255; camera noise and a blinking cursor stay under it. */
const CELL = 22;
/** The share of cells that makes it a change worth a look, and under which two pictures in a row are «still». */
const CHANGED = 0.035;
const STILL = 0.012;

/** RGBA pixels as one brightness each. */
export function grey(rgba: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(rgba.length >> 2);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  return out;
}

/** The share of the picture that is different, 0 to 1. */
export function differs(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length === 0) return 1;
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > CELL) n++;
  return n / a.length;
}

export class Watcher {
  /** The picture as it was at the last look. */
  private known: Uint8Array | null = null;
  private before: Uint8Array | null = null;
  private last = -Infinity;
  looks = 0;

  /** One small picture. True when this is the moment to look properly. */
  see(frame: Uint8Array, now: number): boolean {
    const before = this.before;
    this.before = frame;
    if (!this.known) { this.known = frame; return false; }
    if (this.over || now - this.last < GAP_MS || !before) return false;
    if (differs(this.known, frame) < CHANGED || differs(before, frame) > STILL) return false;
    this.known = frame;
    this.last = now;
    this.looks += 1;
    return true;
  }
  get over(): boolean { return this.looks >= MOST; }
}
