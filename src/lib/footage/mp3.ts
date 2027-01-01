import { aiLabel } from "@/lib/images/ai-mark";

/**
 * ONE MP3 OUT OF MANY, without making any of them again: the spoken lines come as MP3 at
 * one rate (44.1 kHz, 128 kbit/s, lib/footage/voices.ts), and an MP3 is a row of pieces
 * that stand one after the other. Between two lines go pieces of silence, and in front of
 * it all the label that says AI made it (ID3, the XMP of lib/images/ai-mark.ts).
 *
 * Pure: scripts/tests/speech.test.mjs runs it.
 */
const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const RATES = [44100, 48000, 32000];
const SAMPLES = 1152;

/** One piece at this place: how long it is and what it is made for. Only what the voices give: MPEG-1, Layer III. */
function pieceAt(b: Uint8Array, at: number): { size: number; rate: number } | null {
  if (at + 4 > b.length || b[at] !== 0xff || (b[at + 1] & 0xfe) !== 0xfa) return null;
  const kbps = KBPS[b[at + 2] >> 4], rate = RATES[(b[at + 2] >> 2) & 3];
  return kbps && rate ? { size: Math.floor((144_000 * kbps) / rate) + ((b[at + 2] >> 1) & 1), rate } : null;
}
/** The pieces of a file, without what stands before and after them, and without the one that only describes it. */
export function pieces(b: Uint8Array): { body: Uint8Array; count: number; rate: number; head: Uint8Array } | null {
  let at = 0;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) at = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127));
  while (at < b.length && !(pieceAt(b, at) && (at + pieceAt(b, at)!.size >= b.length || pieceAt(b, at + pieceAt(b, at)!.size)))) at++;
  const first = pieceAt(b, at);
  if (!first) return null;
  const word = (from: number) => String.fromCharCode(...b.subarray(from, from + 4));
  if ([at + 21, at + 36].some((x) => word(x) === "Xing" || word(x) === "Info")) at += first.size;
  const from = at;
  let count = 0;
  for (let p = pieceAt(b, at); p && at + p.size <= b.length; p = pieceAt(b, at)) { at += p.size; count++; }
  return count > 0 ? { body: b.subarray(from, at), count, rate: first.rate, head: b.slice(from, from + 4) } : null;
}
export const mp3Ms = (b: Uint8Array): number => { const p = pieces(b); return p ? Math.round((p.count * SAMPLES * 1000) / p.rate) : 0; };

/** Silence of about so long, in pieces like the ones beside it: nothing in them but their heading. */
function silence(ms: number, head: Uint8Array, rate: number): Uint8Array {
  const own = Uint8Array.from([head[0], head[1] | 1, head[2] & ~2, head[3]]);
  const { size } = pieceAt(own, 0)!;
  const n = Math.max(0, Math.round((ms * rate) / 1000 / SAMPLES));
  const out = new Uint8Array(n * size);
  for (let i = 0; i < n; i++) out.set(own, i * size);
  return out;
}

function tag(title: string): Uint8Array {
  const enc = new TextEncoder();
  const frame = (id: string, body: Uint8Array) => { const n = body.length; return [...enc.encode(id), n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, 0, 0, ...body]; };
  const utf16 = (s: string) => { const out = [1, 0xff, 0xfe]; for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 255, s.charCodeAt(i) >> 8); return Uint8Array.from(out); };
  const body = [...frame("TIT2", utf16(title.slice(0, 200))), ...frame("PRIV", Uint8Array.from([...enc.encode("XMP\0"), ...enc.encode(aiLabel("made"))]))];
  const n = body.length;
  return Uint8Array.from([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127, ...body]);
}

/** The whole of it: every line in order, the breath after each, the title and the label in front. Null when one of them is not such an MP3. */
export function joinMp3(lines: readonly { bytes: Uint8Array; gapMs: number }[], title: string): Uint8Array<ArrayBuffer> | null {
  const parts: Uint8Array[] = [tag(title)];
  for (const l of lines) {
    const p = pieces(l.bytes);
    if (!p) return null;
    parts.push(p.body);
    if (l.gapMs > 0) parts.push(silence(l.gapMs, p.head, p.rate));
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
