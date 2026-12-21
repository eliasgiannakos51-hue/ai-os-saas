import type { Pixels } from "@/lib/images/retouch";

/**
 * AN OBJECT TAKEN OUT OF A PHOTO, OR PUT INTO ONE, ON THE DEVICE
 * (2026-12-21, the owner's list of 510, numbers 108 and 109, which waited
 * for an image model's key).
 *
 * TAKING OUT (fillRegion) is exemplar-based filling: the person paints
 * over the object; the painted area is filled from its edge inward, one
 * 9×9 patch at a time, each copied from the most alike patch of the
 * photo around it (Criminisi, Pérez and Toyama, 2004), the search spread
 * the way PatchMatch spreads it (Barnes et al., 2009): random candidates,
 * the neighbours' sources, then a local refinement. It is very good on
 * sky, walls, grass, sand, water and repeating texture; on a face or on a
 * straight line that crosses the object it can leave a seam, and the page
 * says so (dashboard.images.retouch.objects.note) and keeps «Αναίρεση».
 * The patch grows with the area (9, 11 or 15 pixels), so a large object
 * carries the structure around it further in.
 *
 * PUTTING IN (placeObject) composites a second photo of the person's,
 * cut from its background by removeBackground (lib/images/retouch.ts), at
 * a place and size they choose, with a one-pixel soft edge.
 *
 * Pure arithmetic on pixel arrays, so node:test runs it the same.
 */

const RANDOM_CANDIDATES = 900;

/** A small, seeded random source: the same photo and brush give the same result. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** The painted area grown by `by` pixels: a brush stroke stops at the object's outline, its halo does not. */
export function dilate(mask: Uint8Array, w: number, h: number, by: number): Uint8Array {
  let cur = mask;
  for (let k = 0; k < by; k++) {
    const next = new Uint8Array(cur);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (cur[i]) continue;
        if ((x > 0 && cur[i - 1]) || (x < w - 1 && cur[i + 1]) || (y > 0 && cur[i - w]) || (y < h - 1 && cur[i + w])) next[i] = 1;
      }
    cur = next;
  }
  return cur;
}

/** The core: fills `mask` in an RGBA buffer of w×h, in place. */
async function fillCore(data: Uint8ClampedArray, w: number, h: number, maskIn: Uint8Array, seed: number, R: number, onProgress?: (share: number) => void): Promise<void> {
  const mask = new Uint8Array(maskIn);
  const size = w * h;
  // A patch may be a source only if none of it was painted: the integral of the ORIGINAL mask answers that in O(1).
  const integral = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += maskIn[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const paintedIn = (x0: number, y0: number, x1: number, y1: number) =>
    integral[(y1 + 1) * (w + 1) + x1 + 1] - integral[y0 * (w + 1) + x1 + 1] - integral[(y1 + 1) * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
  const sources: number[] = [];
  for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) if (paintedIn(x - R, y - R, x + R, y + R) === 0) sources.push(y * w + x);
  if (sources.length === 0) return;

  const conf = new Float32Array(size);
  for (let i = 0; i < size; i++) conf[i] = mask[i] ? 0 : 1;
  const srcOf = new Int32Array(size).fill(-1);
  const random = rng(seed);
  let unknown: number[] = [];
  for (let i = 0; i < size; i++) if (mask[i]) unknown.push(i);

  const lum = (i: number) => data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;

  const total = unknown.length;
  // The page is not frozen while this runs: it yields every 40 ms and says how far it is.
  let lastYield = Date.now();
  while (unknown.length) {
    if (Date.now() - lastYield > 40) {
      onProgress?.(1 - unknown.length / total);
      await new Promise((r) => setTimeout(r, 0));
      lastYield = Date.now();
    }
    // THE FRONT: painted pixels with a known neighbour. The next patch is the one most of whose
    // pixels are trusted (confidence), nudged towards strong edges so lines are carried in first.
    let best = -1;
    let bestPriority = -1;
    for (const i of unknown) {
      const x = i % w, y = (i / w) | 0;
      const front = (x > 0 && !mask[i - 1]) || (x < w - 1 && !mask[i + 1]) || (y > 0 && !mask[i - w]) || (y < h - 1 && !mask[i + w]);
      if (!front) continue;
      let c = 0, n = 0, gx = 0, gy = 0;
      for (let dy = -R; dy <= R; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          c += conf[yy * w + xx];
          n++;
        }
      }
      if (x > 0 && x < w - 1 && !mask[i - 1] && !mask[i + 1]) gx = lum(i + 1) - lum(i - 1);
      if (y > 0 && y < h - 1 && !mask[i - w] && !mask[i + w]) gy = lum(i + w) - lum(i - w);
      const priority = (c / n) * (0.2 + Math.min(1, Math.hypot(gx, gy) / 120));
      if (priority > bestPriority) {
        bestPriority = priority;
        best = i;
      }
    }
    if (best < 0) break;
    const px = best % w, py = (best / w) | 0;

    // THE SEARCH: the patch of the photo most like what is known around `best`.
    const ssd = (s: number, limit: number) => {
      const sx = s % w, sy = (s / w) | 0;
      let sum = 0;
      for (let dy = -R; dy <= R; dy++) {
        const ty = py + dy;
        if (ty < 0 || ty >= h) continue;
        for (let dx = -R; dx <= R; dx++) {
          const tx = px + dx;
          if (tx < 0 || tx >= w) continue;
          const t = ty * w + tx;
          if (mask[t]) continue;
          const q = ((sy + dy) * w + sx + dx) * 4, a = t * 4;
          const dr = data[a] - data[q], dg = data[a + 1] - data[q + 1], db = data[a + 2] - data[q + 2];
          sum += dr * dr + dg * dg + db * db;
          if (sum >= limit) return sum;
        }
      }
      return sum;
    };
    let bestSrc = sources[(random() * sources.length) | 0];
    let bestCost = ssd(bestSrc, Infinity);
    const tryOne = (s: number) => {
      const c = ssd(s, bestCost);
      if (c < bestCost) {
        bestCost = c;
        bestSrc = s;
      }
    };
    // The neighbours' sources, moved by the offset: a texture carried on continues.
    for (let dy = -R - 1; dy <= R + 1; dy++)
      for (let dx = -R - 1; dx <= R + 1; dx++) {
        const nx = px + dx, ny = py + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const from = srcOf[ny * w + nx];
        if (from < 0) continue;
        const cx = (from % w) - dx, cy = ((from / w) | 0) - dy;
        if (cx < R || cy < R || cx >= w - R || cy >= h - R) continue;
        if (paintedIn(cx - R, cy - R, cx + R, cy + R) === 0) tryOne(cy * w + cx);
      }
    for (let k = 0; k < RANDOM_CANDIDATES; k++) tryOne(sources[(random() * sources.length) | 0]);
    // Nearer candidates are likelier to match: a second, local round.
    for (let k = 0; k < 200; k++) {
      const rx = px + Math.round((random() - 0.5) * 2 * Math.max(16, R * 6));
      const ry = py + Math.round((random() - 0.5) * 2 * Math.max(16, R * 6));
      if (rx < R || ry < R || rx >= w - R || ry >= h - R) continue;
      if (paintedIn(rx - R, ry - R, rx + R, ry + R) === 0) tryOne(ry * w + rx);
    }
    for (let round = 0; round < 2; round++) {
      const bx = bestSrc % w, by = (bestSrc / w) | 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const cx = bx + dx, cy = by + dy;
          if ((dx || dy) && cx >= R && cy >= R && cx < w - R && cy < h - R && paintedIn(cx - R, cy - R, cx + R, cy + R) === 0) tryOne(cy * w + cx);
        }
    }

    // THE COPY: only the painted pixels of the patch, each remembering where it came from.
    const sx = bestSrc % w, sy = (bestSrc / w) | 0;
    let c = 0, n = 0;
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const tx = px + dx, ty = py + dy;
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
        c += conf[ty * w + tx];
        n++;
      }
    const cNew = c / n;
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const tx = px + dx, ty = py + dy;
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
        const t = ty * w + tx;
        if (!mask[t]) continue;
        const s = (sy + dy) * w + sx + dx;
        data[t * 4] = data[s * 4];
        data[t * 4 + 1] = data[s * 4 + 1];
        data[t * 4 + 2] = data[s * 4 + 2];
        data[t * 4 + 3] = 255;
        mask[t] = 0;
        conf[t] = cNew;
        srcOf[t] = s;
      }
    unknown = unknown.filter((i) => mask[i]);
  }
}

/** The dashed frame round an object being placed: drawn on the PHOTO, so white over any picture, not a theme colour. */
export const PLACE_OUTLINE = "rgba(255,255,255,0.8)";

export type FillOutcome = { pixels: Pixels; filled: number } | null;

/** Above this many painted pixels the page asks for a smaller stroke: a fill that size takes a minute on a phone and leaves seams. */
export const MAX_FILL_PIXELS = 250_000;

/**
 * Fills the painted area of `p`. Works inside a window around it (the
 * object's size again on every side, at least 40 pixels), and above 400,000
 * painted pixels at half size, with the filled pixels scaled back up — so a
 * large object takes seconds, not minutes, on a phone.
 */
export async function fillRegion(p: Pixels, painted: Uint8Array, seed = 7, onProgress?: (share: number) => void): Promise<FillOutcome> {
  const { width: w, height: h } = p;
  const mask = dilate(painted, w, h, 2);
  let x0 = w, y0 = h, x1 = -1, y1 = -1, count = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        count++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (!count) return null;
  const pad = Math.max(40, Math.max(x1 - x0, y1 - y0));
  const rx0 = Math.max(0, x0 - pad), ry0 = Math.max(0, y0 - pad), rx1 = Math.min(w - 1, x1 + pad), ry1 = Math.min(h - 1, y1 + pad);
  // A larger area takes a larger patch, which carries structure (joints, edges) further; only
  // past 400,000 painted pixels does the work drop to half size.
  const R = count > 60_000 ? 7 : count > 15_000 ? 5 : 4;
  const scale = count > 400_000 ? 0.5 : 1;
  const rw = Math.max(2 * R + 2, Math.round((rx1 - rx0 + 1) * scale)), rh = Math.max(2 * R + 2, Math.round((ry1 - ry0 + 1) * scale));
  const region = new Uint8ClampedArray(rw * rh * 4);
  const rmask = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++)
    for (let x = 0; x < rw; x++) {
      const ox = Math.min(w - 1, rx0 + Math.floor(x / scale)), oy = Math.min(h - 1, ry0 + Math.floor(y / scale));
      const o = oy * w + ox, r = y * rw + x;
      region.set(p.data.subarray(o * 4, o * 4 + 4), r * 4);
      rmask[r] = mask[o];
    }
  await fillCore(region, rw, rh, rmask, seed, R, onProgress);
  const out = new Uint8ClampedArray(p.data);
  for (let y = ry0; y <= ry1; y++)
    for (let x = rx0; x <= rx1; x++) {
      const o = y * w + x;
      if (!mask[o]) continue;
      // Back to full size: bilinear from the region, so a half-size fill is not blocky.
      const fx = Math.min(rw - 1, (x - rx0) * scale), fy = Math.min(rh - 1, (y - ry0) * scale);
      const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy;
      const jx = Math.min(rw - 1, ix + 1), jy = Math.min(rh - 1, iy + 1);
      for (let c = 0; c < 3; c++) {
        const v =
          region[(iy * rw + ix) * 4 + c] * (1 - ax) * (1 - ay) + region[(iy * rw + jx) * 4 + c] * ax * (1 - ay) + region[(jy * rw + ix) * 4 + c] * (1 - ax) * ay + region[(jy * rw + jx) * 4 + c] * ax * ay;
        out[o * 4 + c] = v;
      }
      out[o * 4 + 3] = 255;
    }
  return { pixels: { data: out, width: w, height: h }, filled: count };
}

/**
 * A second photo, already cut from its background, put onto `base` with
 * its centre at (cx, cy) and its width `width` pixels. Its alpha is
 * softened by one pixel at the edge so it does not look pasted.
 */
export function placeObject(base: Pixels, obj: Pixels, cx: number, cy: number, width: number): Pixels {
  const out = new Uint8ClampedArray(base.data);
  const scale = width / obj.width;
  const ow = Math.max(1, Math.round(obj.width * scale)), oh = Math.max(1, Math.round(obj.height * scale));
  const left = Math.round(cx - ow / 2), top = Math.round(cy - oh / 2);
  const alphaAt = (x: number, y: number) => {
    const sx = Math.min(obj.width - 1, Math.max(0, Math.floor(x / scale))), sy = Math.min(obj.height - 1, Math.max(0, Math.floor(y / scale)));
    return obj.data[(sy * obj.width + sx) * 4 + 3];
  };
  for (let y = 0; y < oh; y++) {
    const by = top + y;
    if (by < 0 || by >= base.height) continue;
    for (let x = 0; x < ow; x++) {
      const bx = left + x;
      if (bx < 0 || bx >= base.width) continue;
      // The soft edge: the mean alpha of the pixel and its four neighbours.
      const a = (alphaAt(x, y) * 2 + alphaAt(x - 1, y) + alphaAt(x + 1, y) + alphaAt(x, y - 1) + alphaAt(x, y + 1)) / 6 / 255;
      if (a <= 0) continue;
      const sx = Math.min(obj.width - 1, Math.floor(x / scale)), sy = Math.min(obj.height - 1, Math.floor(y / scale));
      const s = (sy * obj.width + sx) * 4, d = (by * base.width + bx) * 4;
      for (let c = 0; c < 3; c++) out[d + c] = obj.data[s + c] * a + out[d + c] * (1 - a);
    }
  }
  return { data: out, width: base.width, height: base.height };
}

/** A round brush dab at (x, y) of radius r into a w×h mask. */
export function paint(mask: Uint8Array, w: number, h: number, x: number, y: number, r: number): void {
  const r2 = r * r;
  for (let dy = -r; dy <= r; dy++) {
    const yy = Math.round(y + dy);
    if (yy < 0 || yy >= h) continue;
    for (let dx = -r; dx <= r; dx++) {
      const xx = Math.round(x + dx);
      if (xx < 0 || xx >= w || dx * dx + dy * dy > r2) continue;
      mask[yy * w + xx] = 1;
    }
  }
}
