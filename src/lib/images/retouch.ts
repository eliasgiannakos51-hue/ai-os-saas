/**
 * PHOTO RETOUCHING ON THE DEVICE (2026-12-19, the owner's list of 510:
 * 106-115 — «δρόμος χωρίς κλειδί όπου γίνεται»). Every operation here is
 * plain arithmetic on pixels, run in the person's browser on a canvas: no
 * image provider, no key, no upload.
 *
 * What it honestly is: colour, light, styles, sharpening, a restored look
 * for an old photo (levels, a little smoothing, sharpening), a larger copy
 * (bicubic, sharpened — larger, not more detailed), and the background of
 * a photo taken on a plain backdrop removed or replaced. Removing an
 * OBJECT, adding one, or cutting a person out of a busy scene needs an
 * image model (GEMINI_API_KEY / remove.bg), and the screen says so.
 *
 * Pure: every function takes and returns { data, width, height } with
 * RGBA bytes, so scripts/tests/photo-retouch.test.mjs runs them in Node.
 */

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

export const MAX_RETOUCH_SIDE = 4096;

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const copy = (p: Pixels): Pixels => ({ data: new Uint8ClampedArray(p.data), width: p.width, height: p.height });

export type Adjust = { brightness?: number; contrast?: number; saturation?: number; warmth?: number };

/** Each in −100…100: light, contrast, colour strength, warm (+) or cool (−). */
export function adjust(p: Pixels, a: Adjust): Pixels {
  const out = copy(p);
  const d = out.data;
  const b = ((a.brightness ?? 0) / 100) * 80;
  const c = 1 + (a.contrast ?? 0) / 100;
  const s = 1 + (a.saturation ?? 0) / 100;
  const w = ((a.warmth ?? 0) / 100) * 30;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], bl = d[i + 2];
    const grey = 0.299 * r + 0.587 * g + 0.114 * bl;
    r = grey + (r - grey) * s;
    g = grey + (g - grey) * s;
    bl = grey + (bl - grey) * s;
    r = (r - 128) * c + 128 + b + w;
    g = (g - 128) * c + 128 + b;
    bl = (bl - 128) * c + 128 + b - w;
    d[i] = clamp(r);
    d[i + 1] = clamp(g);
    d[i + 2] = clamp(bl);
  }
  return out;
}

export const STYLES = ["bw", "noir", "sepia", "vintage", "pop", "sketch", "cool", "warm"] as const;
export type Style = (typeof STYLES)[number];

export function applyStyle(p: Pixels, style: Style): Pixels {
  if (style === "cool") return adjust(p, { warmth: -60, saturation: -10 });
  if (style === "warm") return adjust(p, { warmth: 60, saturation: 10 });
  if (style === "sketch") return sketch(p);
  const out = copy(p);
  const d = out.data;
  const { width, height } = p;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const grey = 0.299 * r + 0.587 * g + 0.114 * b;
    if (style === "bw") d[i] = d[i + 1] = d[i + 2] = grey;
    else if (style === "noir") d[i] = d[i + 1] = d[i + 2] = clamp((grey - 128) * 1.8 + 118);
    else if (style === "sepia" || style === "vintage") {
      d[i] = clamp(0.393 * r + 0.769 * g + 0.189 * b);
      d[i + 1] = clamp(0.349 * r + 0.686 * g + 0.168 * b);
      d[i + 2] = clamp(0.272 * r + 0.534 * g + 0.131 * b);
      if (style === "vintage") {
        // Faded blacks and a darker edge.
        const x = ((i / 4) % width) / width - 0.5;
        const y = Math.floor(i / 4 / width) / height - 0.5;
        const v = 1 - Math.min(0.55, (x * x + y * y) * 1.4);
        for (let k = 0; k < 3; k++) d[i + k] = clamp((d[i + k] * 0.85 + 30) * v);
      }
    } else if (style === "pop") {
      for (let k = 0; k < 3; k++) d[i + k] = Math.round(clamp((d[i + k] - 128) * 1.3 + 128) / 85) * 85;
    }
  }
  return out;
}

function greyOf(p: Pixels): Float32Array {
  const g = new Float32Array(p.width * p.height);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * p.data[i * 4] + 0.587 * p.data[i * 4 + 1] + 0.114 * p.data[i * 4 + 2];
  return g;
}

/** A pencil drawing: the edges (Sobel), dark on white. */
export function sketch(p: Pixels): Pixels {
  const { width: w, height: h } = p;
  const g = greyOf(p);
  const out = copy(p);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = (xx: number, yy: number) => g[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      const v = clamp(255 - Math.hypot(gx, gy) * 0.8);
      const i = (y * w + x) * 4;
      out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
    }
  }
  return out;
}

/** Unsharp mask with a 3×3 blur: amount 0…2. */
export function sharpen(p: Pixels, amount = 0.6): Pixels {
  const { width: w, height: h } = p;
  const out = copy(p);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let k = 0; k < 3; k++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx));
          const yy = Math.min(h - 1, Math.max(0, y + dy));
          sum += p.data[(yy * w + xx) * 4 + k];
        }
        const i = (y * w + x) * 4 + k;
        out.data[i] = clamp(p.data[i] + (p.data[i] - sum / 9) * amount);
      }
    }
  }
  return out;
}

/** Each channel stretched so its darkest 1% is black and its brightest 1% white. */
export function autoLevels(p: Pixels): Pixels {
  const out = copy(p);
  const n = p.width * p.height;
  for (let k = 0; k < 3; k++) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) hist[p.data[i * 4 + k]]++;
    let lo = 0, hi = 255, acc = 0;
    for (; lo < 255; lo++) if ((acc += hist[lo]) > n * 0.01) break;
    acc = 0;
    for (; hi > 0; hi--) if ((acc += hist[hi]) > n * 0.01) break;
    if (hi <= lo) continue;
    for (let i = 0; i < n; i++) out.data[i * 4 + k] = clamp(((p.data[i * 4 + k] - lo) * 255) / (hi - lo));
  }
  return out;
}

/** A 3×3 median: specks and grain out, edges kept. */
export function denoise(p: Pixels): Pixels {
  const { width: w, height: h } = p;
  const out = copy(p);
  const v = new Array<number>(9);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let k = 0; k < 3; k++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          v[n++] = p.data[(Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))) * 4 + k];
        }
        v.sort((a, b) => a - b);
        out.data[(y * w + x) * 4 + k] = v[4];
      }
    }
  }
  return out;
}

/** An old photograph, brought back: levels, grain out, a little sharper. */
export function restore(p: Pixels): Pixels {
  return sharpen(denoise(autoLevels(p)), 0.5);
}

/** Twice the size, bicubic (Catmull-Rom), then sharpened a little. Larger, not more detailed. */
export function upscale2x(p: Pixels): Pixels {
  const w = p.width * 2, h = p.height * 2;
  if (w > MAX_RETOUCH_SIDE || h > MAX_RETOUCH_SIDE) return p;
  const out: Pixels = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  const cubic = (t: number, a: number, b: number, c: number, d: number) =>
    b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const px = (x: number, y: number, k: number) => p.data[(Math.min(p.height - 1, Math.max(0, y)) * p.width + Math.min(p.width - 1, Math.max(0, x))) * 4 + k];
  for (let y = 0; y < h; y++) {
    const sy = (y + 0.5) / 2 - 0.5;
    const y0 = Math.floor(sy), ty = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = (x + 0.5) / 2 - 0.5;
      const x0 = Math.floor(sx), tx = sx - x0;
      for (let k = 0; k < 4; k++) {
        const row = (yy: number) => cubic(tx, px(x0 - 1, yy, k), px(x0, yy, k), px(x0 + 1, yy, k), px(x0 + 2, yy, k));
        out.data[(y * w + x) * 4 + k] = clamp(cubic(ty, row(y0 - 1), row(y0), row(y0 + 1), row(y0 + 2)));
      }
    }
  }
  return sharpen(out, 0.4);
}

/**
 * THE BACKGROUND OF A PHOTO ON A PLAIN BACKDROP, made transparent: the
 * colours along the border are the backdrop, and every pixel joined to
 * the border by pixels within `tolerance` (0…100) of one of them is
 * cleared. Returns how much was cleared, so the screen can say when a
 * busy background was not found.
 */
export function removeBackground(p: Pixels, tolerance = 30): { pixels: Pixels; cleared: number } {
  const { width: w, height: h } = p;
  const out = copy(p);
  const d = out.data;
  const limit = (tolerance / 100) * 160;
  const samples: number[][] = [];
  const step = Math.max(1, Math.floor((w + h) / 60));
  for (let x = 0; x < w; x += step) samples.push([x, 0], [x, h - 1]);
  for (let y = 0; y < h; y += step) samples.push([0, y], [w - 1, y]);
  const border = samples.map(([x, y]) => {
    const i = (y * w + x) * 4;
    return [p.data[i], p.data[i + 1], p.data[i + 2]];
  });
  // THE BACKDROP IS WHAT MOST OF THE BORDER SHARES: the median colour, and
  // the border samples close to it. A border with no such majority is a
  // busy background, which this cannot separate — nothing is cleared, and
  // the screen says so.
  const median = [0, 1, 2].map((k) => border.map((c) => c[k]).sort((a, b) => a - b)[Math.floor(border.length / 2)]);
  const near = (c: number[]) => Math.abs(c[0] - median[0]) + Math.abs(c[1] - median[1]) + Math.abs(c[2] - median[2]) <= limit;
  const keys = border.filter(near);
  if (keys.length < border.length * 0.6) return { pixels: out, cleared: 0 };
  const isBackdrop = (i: number) => keys.some(([r, g, b]) => Math.abs(p.data[i] - r) + Math.abs(p.data[i + 1] - g) + Math.abs(p.data[i + 2] - b) <= limit);
  const seen = new Uint8Array(w * h);
  const queue: number[] = [];
  for (const [x, y] of samples) {
    const n = y * w + x;
    if (!seen[n] && isBackdrop(n * 4)) {
      seen[n] = 1;
      queue.push(n);
    }
  }
  let cleared = 0;
  while (queue.length) {
    const n = queue.pop()!;
    d[n * 4 + 3] = 0;
    cleared++;
    const x = n % w, y = (n - x) / w;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const m = ny * w + nx;
      if (!seen[m] && isBackdrop(m * 4)) {
        seen[m] = 1;
        queue.push(m);
      }
    }
  }
  // A one-pixel soft edge where the subject meets what was cleared.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = y * w + x;
      if (d[n * 4 + 3] === 0) continue;
      const touches = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].some(([nx, ny]) => nx >= 0 && ny >= 0 && nx < w && ny < h && d[(ny * w + nx) * 4 + 3] === 0);
      if (touches) d[n * 4 + 3] = 160;
    }
  }
  return { pixels: out, cleared: cleared / (w * h) };
}

/** What was cleared, filled: a colour, or the original photo blurred behind the subject. */
export function replaceBackground(cut: Pixels, original: Pixels, fill: { colour: [number, number, number] } | { blur: true }): Pixels {
  const back = "colour" in fill ? null : boxBlur(original, Math.max(4, Math.round(Math.min(original.width, original.height) / 40)));
  const out = copy(cut);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    const [r, g, b] = back ? [back.data[i], back.data[i + 1], back.data[i + 2]] : (fill as { colour: [number, number, number] }).colour;
    d[i] = clamp(d[i] * a + r * (1 - a));
    d[i + 1] = clamp(d[i + 1] * a + g * (1 - a));
    d[i + 2] = clamp(d[i + 2] * a + b * (1 - a));
    d[i + 3] = 255;
  }
  return out;
}

/** A separable box blur of the given radius, twice (close to Gaussian). */
export function boxBlur(p: Pixels, radius: number): Pixels {
  let cur = copy(p);
  const { width: w, height: h } = p;
  for (let pass = 0; pass < 2; pass++) {
    for (const horizontal of [true, false]) {
      const next = copy(cur);
      const len = horizontal ? w : h;
      const lines = horizontal ? h : w;
      for (let line = 0; line < lines; line++) {
        for (let k = 0; k < 3; k++) {
          let sum = 0;
          const at = (t: number) => {
            const c = Math.min(len - 1, Math.max(0, t));
            return cur.data[((horizontal ? line * w + c : c * w + line) * 4) + k];
          };
          for (let t = -radius; t <= radius; t++) sum += at(t);
          for (let t = 0; t < len; t++) {
            next.data[((horizontal ? line * w + t : t * w + line) * 4) + k] = sum / (2 * radius + 1);
            sum += at(t + radius + 1) - at(t - radius);
          }
        }
      }
      cur = next;
    }
  }
  return cur;
}

/** Words typed in the field, read as an edit — free, no model (Greek and English). */
export function editFromWords(text: string): { kind: "style"; style: Style } | { kind: "adjust"; adjust: Adjust } | { kind: "restore" } | { kind: "upscale" } | { kind: "sharpen" } | { kind: "removeBackground" } | { kind: "erase" } | null {
  const t = text.toLowerCase();
  if (/ασπρόμαυρ|black and white|b&w|grayscale|greyscale/.test(t)) return { kind: "style", style: /δραματικ|noir|dramatic/.test(t) ? "noir" : "bw" };
  if (/σέπια|sepia/.test(t)) return { kind: "style", style: "sepia" };
  if (/vintage|ρετρό|retro|παλιακ/.test(t)) return { kind: "style", style: "vintage" };
  if (/σκίτσο|μολύβι|sketch|pencil/.test(t)) return { kind: "style", style: "sketch" };
  if (/pop|κόμικ|comic|αφίσα/.test(t)) return { kind: "style", style: "pop" };
  if (/φόντο|background/.test(t)) return { kind: "removeBackground" };
  // After «φόντο»: «σβήσε το φόντο» is the background. Anything else to take away opens the brush
  // (lib/images/objects.ts), because words cannot say WHERE in the photo.
  if (/σβήσ|σβησ|αφαίρεσ|βγάλ|εξαφάνισ|erase|remove|get rid/.test(t)) return { kind: "erase" };
  if (/παλι[άα] φωτογραφ|επαναφορ|αποκατάστα|restore|old photo/.test(t)) return { kind: "restore" };
  if (/μεγάλωσ|ανάλυση|upscale|bigger|larger|2x/.test(t)) return { kind: "upscale" };
  if (/όξυνσ|πιο καθαρ|sharp/.test(t)) return { kind: "sharpen" };
  if (/ζεστ|warm/.test(t)) return { kind: "style", style: "warm" };
  if (/ψυχρ|κρύ|cool|cold/.test(t)) return { kind: "style", style: "cool" };
  const more = /πιο|more|brighter|increase|ανέβασ/.test(t);
  const less = /λιγότερ|less|darker|σκοτειν|κατέβασ|μείωσ/.test(t);
  const sign = less ? -1 : 1;
  if (/φωτειν|φως|bright|light|dark|σκοτειν/.test(t)) return { kind: "adjust", adjust: { brightness: (/dark|σκοτειν/.test(t) ? -1 : sign) * 25 } };
  if (/αντίθεση|contrast/.test(t)) return { kind: "adjust", adjust: { contrast: sign * 25 } };
  if (/χρώμα|χρώματα|ζωντ[αά]ν|colou?r|vivid|saturat/.test(t)) return { kind: "adjust", adjust: { saturation: sign * 30 } };
  return more ? { kind: "adjust", adjust: { brightness: 15 } } : null;
}
