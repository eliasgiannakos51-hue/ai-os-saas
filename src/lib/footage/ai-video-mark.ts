import { aiLabel } from "@/lib/images/ai-mark";

/**
 * «Marked as AI-made in the file» (docs/design/approved/16-Films.png), for a clip and for
 * a whole video put together from clips: the label a picture carries (lib/images/
 * ai-mark.ts), in the place an MP4 keeps XMP: a box of its own at the end, under the name
 * the XMP specification gives it. Nothing of the film moves.
 *
 * Pure: scripts/tests/footage.test.mjs runs it.
 */
const XMP_BOX = [0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac];

export function markAiVideo(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const mp4 = bytes.length > 12 && String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]) === "ftyp";
  if (!mp4) return new Uint8Array(bytes);
  const packet = new TextEncoder().encode(aiLabel("made"));
  const size = 24 + packet.length;
  const out = new Uint8Array(bytes.length + size);
  out.set(bytes, 0);
  out.set([size >>> 24, (size >>> 16) & 255, (size >>> 8) & 255, size & 255, 0x75, 0x75, 0x69, 0x64, ...XMP_BOX], bytes.length);
  out.set(packet, bytes.length + 24);
  return out;
}
