import sharp from "sharp";

/**
 * THE ARITHMETIC ROUND A PICTURE'S MODEL, on the server
 * (lib/images/make-picture.ts): what makes «only this area» true whatever the model
 * sends back, and cuts a background away where no model returns a transparent one.
 *
 * scripts/tests/image-pixels.itest.mjs runs it on pictures it draws.
 */
export type Picture = { data: Buffer; mime: string };
const open = (data: Buffer) => sharp(data, { limitInputPixels: 140_000_000 });
const png = (data: Buffer): Picture => ({ data, mime: "image/png" });

export async function sizeOf(data: Buffer): Promise<{ width: number; height: number }> {
  const m = await open(data).metadata();
  // A photo that says it is turned is as wide as it looks.
  const turned = (m.orientation ?? 1) >= 5;
  return { width: (turned ? m.height : m.width) ?? 0, height: (turned ? m.width : m.height) ?? 0 };
}

/** What may be sent to a model: upright, no larger than it needs, and a picture at all. */
export async function forModel(data: Buffer, side = 2048): Promise<Picture> {
  const out = await open(data).rotate().resize({ width: side, height: side, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
  return { data: out, mime: "image/jpeg" };
}

/** The mask the person painted, one number a dot, as large as the picture: white is the area. Null when nothing was painted. */
async function maskOf(mask: Buffer, size: { width: number; height: number }, soft: number): Promise<Buffer | null> {
  let m = open(mask).flatten({ background: "#000000" }).resize({ width: size.width, height: size.height, fit: "fill" }).greyscale();
  if (soft >= 0.3) m = m.blur(soft);
  const raw = await m.extractChannel(0).raw().toBuffer();
  return raw.some((v) => v > 40) ? raw : null;
}
export const MARK = { r: 255, g: 0, b: 255 };

/** The picture with the area painted over, so that the model is shown where. */
export async function marked(source: Buffer, mask: Buffer): Promise<Picture | null> {
  const size = await sizeOf(source);
  const where = await maskOf(mask, size, 0);
  if (!where) return null;
  const { data } = await open(source).rotate().removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < where.length; i++) if (where[i] > 127) { data[i * 3] = MARK.r; data[i * 3 + 1] = MARK.g; data[i * 3 + 2] = MARK.b; }
  return png(await sharp(data, { raw: { ...size, channels: 3 } }).png().toBuffer());
}

/**
 * ONLY THE AREA. What came back is laid over the picture inside the painted area, its
 * edge softened by a few dots, and everywhere else the picture's own dots stay.
 */
export async function insideOnly(source: Buffer, made: Buffer, mask: Buffer): Promise<Picture | null> {
  const size = await sizeOf(source);
  const where = await maskOf(mask, size, Math.max(1.2, Math.min(size.width, size.height) / 200));
  if (!where) return null;
  const was = await open(source).rotate().removeAlpha().toColourspace("srgb").raw().toBuffer();
  const now = await open(made).removeAlpha().resize({ width: size.width, height: size.height, fit: "cover" }).toColourspace("srgb").raw().toBuffer();
  for (let i = 0; i < where.length; i++) {
    const a = where[i] / 255;
    if (a === 0) continue;
    for (let c = i * 3; c < i * 3 + 3; c++) was[c] = Math.round(was[c] * (1 - a) + now[c] * a);
  }
  return png(await sharp(was, { raw: { ...size, channels: 3 } }).png().toBuffer());
}

/** Green or magenta, whichever the picture has less of. */
export async function keyColour(source: Buffer): Promise<{ name: string; rgb: [number, number, number] }> {
  const { data } = await open(source).removeAlpha().resize(96, 96, { fit: "fill" }).toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  let green = 0;
  let magenta = 0;
  for (let i = 0; i < data.length; i += 3) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (g > r + 30 && g > b + 30) green++;
    if (r > g + 30 && b > g + 30) magenta++;
  }
  return magenta < green ? { name: "magenta (#FF00FF)", rgb: [255, 0, 255] } : { name: "green (#00FF00)", rgb: [0, 255, 0] };
}

/** The plain colour taken out: clear where it is that colour, in between at the edges, and none of it left on the subject. Null when there was no such background. */
export async function keyedOut(made: Buffer, rgb: readonly [number, number, number]): Promise<Picture | null> {
  const { data, info } = await open(made).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const dots = info.width * info.height;
  // The model's own idea of the colour is what its corners and edges show.
  const edge: number[][] = [[], [], []];
  for (let x = 0; x < info.width; x += 4) for (const y of [0, info.height - 1]) { const i = (y * info.width + x) * 3; for (let c = 0; c < 3; c++) edge[c].push(data[i + c]); }
  const key = edge.map((l) => l.sort((a, b) => a - b)[Math.floor(l.length / 2)]);
  if (Math.hypot(key[0] - rgb[0], key[1] - rgb[1], key[2] - rgb[2]) > 150) return null;
  const out = Buffer.alloc(dots * 4);
  const green = rgb[1] > 128;
  let clear = 0;
  for (let i = 0; i < dots; i++) {
    let [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
    const far = Math.hypot(r - key[0], g - key[1], b - key[2]);
    const a = Math.max(0, Math.min(1, (far - 60) / 90));
    if (a < 0.02) clear++;
    // The key's light on the edge of the subject.
    if (green) g = Math.min(g, Math.max(r, b) + Math.round(8 * a));
    else { const most = g + Math.round(8 * a) + 20; if (r > most && b > most && a < 1) { r = Math.min(r, most); b = Math.min(b, most); } }
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = Math.round(a * 255);
  }
  if (clear < dots * 0.02 || clear > dots * 0.995) return null;
  return png(await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer());
}

/** Twice as wide and as high, for 8K: larger, and not more detailed. */
export async function doubled(data: Buffer): Promise<Picture> {
  const { width, height } = await sizeOf(data);
  return { data: await open(data).resize({ width: width * 2, height: height * 2, kernel: "lanczos3" }).sharpen({ sigma: 0.8 }).jpeg({ quality: 92 }).toBuffer(), mime: "image/jpeg" };
}

/** Whether anything in it is see-through: a cut-out must be. */
export async function seeThrough(data: Buffer): Promise<boolean> {
  const m = await open(data).metadata();
  if (!m.hasAlpha) return false;
  const { channels } = await open(data).stats();
  return channels[channels.length - 1].min < 16;
}
