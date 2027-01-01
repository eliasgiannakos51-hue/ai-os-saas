/**
 * A ZIP OPENED AND WRITTEN IN THE BROWSER, with what the browser already has
 * (CompressionStream, DecompressionStream) and no library. Word, PowerPoint and
 * Excel files are zips too; Coding opens a project sent as one
 * (src/components/coding/coding-stage.tsx).
 *
 * NOTHING IS TRUSTED. The sizes a zip says of itself are checked while it is being
 * opened and not believed: one file past `maxFile`, or all of them past `maxTotal`,
 * stops the reading (a small zip can hold gigabytes). A name that climbs out of its
 * folder is refused.
 *
 * Runs the same in Node, where scripts/tests/web-zip.test.mjs checks it.
 */
export type ZipFile = { name: string; bytes: Uint8Array };
export class ZipProblem extends Error {
  constructor(readonly code: "not_zip" | "too_large" | "encrypted" | "broken") {
    super(code);
  }
}

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, most: number): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, BufferSource>).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) {
      await reader.cancel().catch(() => {});
      throw new ZipProblem("too_large");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const climbs = (name: string) => name.startsWith("/") || name.includes("\\") || name.includes("\0") || name.split("/").some((p) => p === "..");

export async function readZip(bytes: Uint8Array, { maxFile = 60_000_000, maxTotal = 200_000_000, maxFiles = 5_000, want = () => true }: { maxFile?: number; maxTotal?: number; maxFiles?: number; want?: (name: string, size: number) => boolean } = {}): Promise<ZipFile[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record: 22 bytes and a comment of at most 65,535.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new ZipProblem("not_zip");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count > maxFiles) throw new ZipProblem("too_large");
  const files: ZipFile[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new ZipProblem("broken");
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (name.endsWith("/") || climbs(name) || !want(name, size)) continue;
    if (flags & 1) throw new ZipProblem("encrypted");
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new ZipProblem("broken");
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (from + packed > bytes.length) throw new ZipProblem("broken");
    const body = bytes.subarray(from, from + packed);
    if (method !== 0 && method !== 8) throw new ZipProblem("broken");
    const most = Math.min(maxFile, maxTotal - total);
    if (method === 0 && body.length > most) throw new ZipProblem("too_large");
    const open = method === 0 ? body.slice() : await through(body, new DecompressionStream("deflate-raw"), most).catch((e) => { throw e instanceof ZipProblem ? e : new ZipProblem("broken"); });
    total += open.length;
    files.push({ name, bytes: open });
  }
  return files;
}

/** The files in the order given: an Office file must keep `[Content_Types].xml` where it was. */
export async function writeZip(files: readonly ZipFile[]): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let at = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const packed = await through(f.bytes, new CompressionStream("deflate-raw"), Infinity);
    const store = packed.length >= f.bytes.length;
    const body = store ? f.bytes : packed;
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true);
    head.setUint16(8, store ? 0 : 8, true);
    head.setUint16(12, 0x21, true);
    head.setUint32(14, crc32(f.bytes), true);
    head.setUint32(18, body.length, true);
    head.setUint32(22, f.bytes.length, true);
    head.setUint16(26, name.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    for (let i = 4; i < 28; i += 2) entry.setUint16(i + 2, head.getUint16(i, true), true);
    entry.setUint32(42, at, true);
    parts.push(new Uint8Array(head.buffer), name, body);
    index.push(new Uint8Array(entry.buffer), name);
    at += 30 + name.length + body.length;
  }
  const size = index.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  const all = [...parts, ...index, new Uint8Array(end.buffer)];
  const out = new Uint8Array(at + size + 22);
  let put = 0;
  for (const p of all) {
    out.set(p, put);
    put += p.length;
  }
  return out;
}
