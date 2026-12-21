import type { Surface } from "@/lib/three-d/parts";

/*
 * SURFACES DRAWN FROM NOISE (2026-12-21, the owner's list: 336, 3D
 * textures, which waited for a 3D provider). Each is a tileable pattern of
 * shades of the part's own colour (lib/three-d/mesh.ts puts it on the
 * part), so a «brick» wall in #a0522d is red brick and in #888888 grey
 * brick; the joints of brick and tiles (JOINT) are a light mortar. Pure and seeded: the same surface is the same pixels,
 * on the server, in the page and in the gate (scripts/tests/model-3d.test.mjs).
 */

export const SURFACE_SIZE = 256;
/** surfaceAt returns this for the mortar between bricks and the grout between tiles. */
export const JOINT = 2;
const MORTAR = [214, 208, 196];

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Value noise that wraps every `period` cells, so the pattern tiles without a seam. */
function noise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const at = (a: number, b: number) => hash(((a % period) + period) % period, ((b % period) + period) % period, seed);
  const top = at(xi, yi) * (1 - sx) + at(xi + 1, yi) * sx;
  const bottom = at(xi, yi + 1) * (1 - sx) + at(xi + 1, yi + 1) * sx;
  return top * (1 - sy) + bottom * sy;
}

/** Several octaves of noise, each twice as fine, `base` cells across the tile. */
function fbm(u: number, v: number, base: number, octaves: number, seed: number): number {
  let sum = 0, amp = 0.5, total = 0, cells = base;
  for (let o = 0; o < octaves; o++) {
    sum += noise(u * cells, v * cells, cells, seed + o) * amp;
    total += amp;
    amp /= 2;
    cells *= 2;
  }
  return sum / total;
}

/** The pattern's value at (u, v) in [0, 1) of one tile. */
export function surfaceAt(kind: Surface, u: number, v: number): number {
  switch (kind) {
    case "wood": {
      // Rings along the grain, wobbled by noise.
      const ring = Math.sin((v * 18 + fbm(u, v, 4, 3, 11) * 6) * Math.PI);
      return 0.68 + 0.18 * ring + 0.14 * (fbm(u, v, 32, 2, 12) - 0.5);
    }
    case "brick": {
      // Four rows of bricks, each row shifted half a brick, light mortar between.
      const rows = 8, cols = 4;
      const row = Math.floor(v * rows);
      const x = u * cols + (row % 2) * 0.5;
      const inX = x - Math.floor(x), inY = v * rows - row;
      if (inX < 0.04 || inX > 0.96 || inY < 0.08 || inY > 0.92) return JOINT;
      return 0.78 + 0.2 * hash(Math.floor(x) % cols, row, 21) + 0.1 * (fbm(u, v, 16, 2, 22) - 0.5);
    }
    case "marble": {
      const vein = Math.abs(Math.sin((u * 3 + v * 2 + fbm(u, v, 4, 5, 31) * 4) * Math.PI));
      return 0.75 + 0.3 * Math.pow(vein, 0.25) - 0.1;
    }
    case "fabric": {
      const weave = (Math.sin(u * 128 * Math.PI) * Math.sin(v * 128 * Math.PI) + 1) / 2;
      return 0.8 + 0.12 * weave + 0.1 * (fbm(u, v, 8, 2, 41) - 0.5);
    }
    case "brushed":
      return 0.85 + 0.25 * (noise(u * 4, v * 160, 4, 51) - 0.5) + 0.05 * (noise(u * 64, v * 2, 64, 52) - 0.5);
    case "grass":
      return 0.65 + 0.4 * fbm(u, v, 32, 3, 61) * (0.7 + 0.3 * noise(u * 128, v * 128, 128, 62));
    case "tiles": {
      const x = u * 4, y = v * 4;
      const inX = x - Math.floor(x), inY = y - Math.floor(y);
      if (inX < 0.03 || inX > 0.97 || inY < 0.03 || inY > 0.97) return JOINT;
      return 0.95 + 0.06 * (fbm(u, v, 8, 2, 71) - 0.5);
    }
    case "concrete":
      return 0.8 + 0.25 * (fbm(u, v, 8, 5, 81) - 0.5) - (hash(Math.floor(u * 256), Math.floor(v * 256), 82) > 0.985 ? 0.2 : 0);
    case "sand":
      return 0.85 + 0.12 * (fbm(u, v, 6, 3, 91) - 0.5) + 0.12 * (hash(Math.floor(u * 256), Math.floor(v * 256), 92) - 0.5);
    case "stone": {
      const f = fbm(u, v, 6, 5, 101);
      return 0.6 + 0.5 * f + (Math.abs(f - 0.5) < 0.012 ? -0.25 : 0);
    }
  }
}

/** The tile as RGBA bytes, SURFACE_SIZE square: the pattern's shade times the part's colour (#rrggbb), mortar where it is a joint. */
export function surfacePixels(kind: Surface, colour: string, size = SURFACE_SIZE): Uint8Array {
  const rgb = [1, 3, 5].map((k) => parseInt(colour.slice(k, k + 2), 16) || 0);
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const v = surfaceAt(kind, x / size, y / size);
      const i = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) out[i + c] = v === JOINT ? MORTAR[c] : Math.max(0, Math.min(255, Math.round(rgb[c] * v)));
      out[i + 3] = 255;
    }
  return out;
}

/** How many times a tile repeats across a face `metres` wide: brick 0.5 m a tile, the finer ones less. */
export function surfaceRepeat(kind: Surface, metres: number): number {
  const tile = kind === "brick" || kind === "tiles" ? 0.6 : kind === "wood" ? 0.8 : kind === "fabric" ? 0.3 : kind === "grass" || kind === "sand" ? 1 : 1.2;
  return Math.max(1, Math.round(metres / tile));
}
