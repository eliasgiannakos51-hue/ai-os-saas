/**
 * WHAT ONE HAND IS DOING, from the 21 points a hand tracker returns
 * (MediaPipe's hand landmarks: 0 wrist, 4 thumb tip, 8 index tip, 12
 * middle tip, 16 ring tip, 20 little tip; x and y from 0 to 1 across the
 * camera picture).
 *
 * Four things, the ones the owner's video showed (2026-12-29):
 *   point     where the index finger points — the cursor;
 *   pinch     thumb and index tips together — a click, held for a drag;
 *   open palm all five fingers out, held — stop everything;
 *   two       index and middle out — scrolling as the hand moves.
 *
 * The Mac app reads the hand with the same rules, in plain JavaScript
 * (apps/iowork/desktop/ui/gestures.js); scripts/tests/assistant-gestures.test.mjs
 * holds the two to the same answers.
 *
 * Measured against the size of the hand itself (wrist to the middle
 * finger's knuckle), so it works close to the camera and far from it. The
 * idea of the open palm as "stop" is Open Ultron's vision mode
 * (github.com/codeWithNitish01/OpenUltron, Apache-2.0, THIRD-PARTY-NOTICES.md); the
 * code is IONEXA's own.
 *
 * Pure: no camera, no DOM. scripts/tests/assistant-gestures.test.mjs feeds
 * it hands built by hand.
 */

export type Point = { x: number; y: number };

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Pinch closes below this share of the hand's size and opens above the second: a gap, so it does not flicker. */
export const PINCH_ON = 0.32;
export const PINCH_OFF = 0.45;

export type HandReading = {
  /** Where the index tip points, mirrored so moving right moves right; 0..1. */
  point: Point;
  pinch: boolean;
  openPalm: boolean;
  /** Index and middle out, ring and little in: scrolling, as the hand moves up or down. */
  twoFingers: boolean;
};

/** A finger is out when its tip is further from the wrist than its middle joint. */
function fingerOut(lm: Point[], tip: number, pip: number): boolean {
  return dist(lm[tip], lm[0]) > dist(lm[pip], lm[0]) * 1.15;
}

/**
 * Read one hand. `wasPinching` carries the last answer so the pinch has
 * hysteresis. Returns null when the points are not a hand.
 */
export function readHand(lm: Point[] | null | undefined, wasPinching = false): HandReading | null {
  if (!lm || lm.length < 21 || lm.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
  const size = dist(lm[0], lm[9]);
  if (size < 0.02) return null;
  const gap = dist(lm[4], lm[8]) / size;
  // A fist brings the thumb onto a curled index too: a pinch needs the
  // index tip out past its own knuckle, or every fist would be a click.
  const indexReaches = dist(lm[8], lm[0]) > dist(lm[5], lm[0]) * 1.05;
  const pinch = indexReaches && (wasPinching ? gap < PINCH_OFF : gap < PINCH_ON);
  const fingers = [fingerOut(lm, 8, 6), fingerOut(lm, 12, 10), fingerOut(lm, 16, 14), fingerOut(lm, 20, 18)];
  // The thumb is out when its tip is well away from the index's knuckle.
  const thumbOut = dist(lm[4], lm[5]) / size > 0.55;
  const openPalm = !pinch && thumbOut && fingers.every(Boolean);
  const twoFingers = !pinch && fingers[0] && fingers[1] && !fingers[2] && !fingers[3];
  return { point: { x: 1 - lm[8].x, y: lm[8].y }, pinch, openPalm, twoFingers };
}

/**
 * The pointer, smoothed so a hand's tremor does not shake it, and mapped
 * from the middle of the camera's picture to the whole screen (a hand
 * cannot comfortably reach the picture's edges).
 */
export class PointerFilter {
  private x: number | null = null;
  private y: number | null = null;
  constructor(private readonly smoothing = 0.35, private readonly margin = 0.15) {}
  next(p: Point): Point {
    const span = 1 - 2 * this.margin;
    const tx = Math.min(1, Math.max(0, (p.x - this.margin) / span));
    const ty = Math.min(1, Math.max(0, (p.y - this.margin) / span));
    this.x = this.x === null ? tx : this.x + (tx - this.x) * this.smoothing;
    this.y = this.y === null ? ty : this.y + (ty - this.y) * this.smoothing;
    return { x: this.x, y: this.y };
  }
  reset() {
    this.x = null;
    this.y = null;
  }
}

/** Something that must be held for a while before it counts (the open palm). */
export class Held {
  private since: number | null = null;
  constructor(private readonly ms: number) {}
  /** True once, the moment `on` has lasted `ms`; false until it is released. */
  step(on: boolean, now: number): boolean {
    if (!on) {
      this.since = null;
      return false;
    }
    if (this.since === null) this.since = now;
    if (this.since >= 0 && now - this.since >= this.ms) {
      this.since = -1;
      return true;
    }
    return false;
  }
}
