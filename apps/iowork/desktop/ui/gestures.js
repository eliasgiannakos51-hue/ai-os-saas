// WHAT ONE HAND IS DOING — the same rules as IONEXA's own
// src/lib/assistant/gestures.ts, in plain JavaScript for IOWork's hands
// window (no bundler here). scripts/tests/assistant-gestures.test.mjs runs
// both on the same hands and requires the same answers, so the two cannot
// drift apart.
//
// 21 points from the hand tracker (0 wrist, 4 thumb tip, 8 index tip, 12
// middle tip, 16 ring tip, 20 little tip), x and y from 0 to 1.

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const PINCH_ON = 0.32;
export const PINCH_OFF = 0.45;

function fingerOut(lm, tip, pip) {
  return dist(lm[tip], lm[0]) > dist(lm[pip], lm[0]) * 1.15;
}

export function readHand(lm, wasPinching = false) {
  if (!lm || lm.length < 21 || lm.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
  const size = dist(lm[0], lm[9]);
  if (size < 0.02) return null;
  const gap = dist(lm[4], lm[8]) / size;
  const indexReaches = dist(lm[8], lm[0]) > dist(lm[5], lm[0]) * 1.05;
  const pinch = indexReaches && (wasPinching ? gap < PINCH_OFF : gap < PINCH_ON);
  const fingers = [fingerOut(lm, 8, 6), fingerOut(lm, 12, 10), fingerOut(lm, 16, 14), fingerOut(lm, 20, 18)];
  const thumbOut = dist(lm[4], lm[5]) / size > 0.55;
  const openPalm = !pinch && thumbOut && fingers.every(Boolean);
  const twoFingers = !pinch && fingers[0] && fingers[1] && !fingers[2] && !fingers[3];
  return { point: { x: 1 - lm[8].x, y: lm[8].y }, pinch, openPalm, twoFingers };
}

export class PointerFilter {
  constructor(smoothing = 0.35, margin = 0.15) {
    this.smoothing = smoothing;
    this.margin = margin;
    this.x = null;
    this.y = null;
  }
  next(p) {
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

export class Held {
  constructor(ms) {
    this.ms = ms;
    this.since = null;
  }
  step(on, now) {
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
