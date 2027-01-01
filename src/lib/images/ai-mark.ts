/**
 * «MARKED AS AI-MADE INSIDE THE FILE» (docs/design/approved/14-Image.png): the label the
 * press and the large sites read, written into the picture itself: IPTC's digital source
 * type, in XMP. lib/images/provenance.ts is the reader of the same label, and the test
 * has it read what is written here.
 *
 * Only the label is added: no dot of the picture changes. Used on the server when a
 * picture is stored and in the browser when one is put together with its words on top.
 *
 * Pure: scripts/tests/image-stage.test.mjs runs it.
 */
const SOURCE = { made: "trainedAlgorithmicMedia", edited: "compositeWithTrainedAlgorithmicMedia" } as const;
/** The label itself; a video carries the same one (lib/footage/ai-video-mark.ts). */
export const aiLabel = (kind: keyof typeof SOURCE) =>
  `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="IONEXA"><Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/${SOURCE[kind]}</Iptc4xmpExt:DigitalSourceType></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="r"?>`;

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
function join(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
let table: Uint32Array | null = null;
function crc(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const u32 = (n: number) => Uint8Array.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

/** The picture with its label. A kind of file it does not know comes back as it was. */
export function markAiMade(bytes: Uint8Array, kind: keyof typeof SOURCE = "made"): Uint8Array<ArrayBuffer> {
  const packet = new TextEncoder().encode(aiLabel(kind));
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (png) {
    // After the head (always 8 + 25 bytes): an iTXt piece under the name XMP has in a PNG.
    const body = join([ascii("iTXt"), ascii("XML:com.adobe.xmp"), new Uint8Array(5), packet]);
    return join([bytes.subarray(0, 33), u32(body.length - 4), body, u32(crc(body)), bytes.subarray(33)]);
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const body = join([ascii("http://ns.adobe.com/xap/1.0/\0"), packet]);
    const length = body.length + 2;
    // After the JFIF head when there is one: some readers want that first.
    const first = bytes[2] === 0xff && bytes[3] === 0xe0 ? 4 + ((bytes[4] << 8) | bytes[5]) : 2;
    return join([bytes.subarray(0, first), Uint8Array.from([0xff, 0xe1, length >> 8, length & 255]), body, bytes.subarray(first)]);
  }
  return join([bytes]);
}
