/**
 * WAS THIS PICTURE MADE WITH AI? (2026-12-22). The checks the big
 * assistants now offer, done here on the device and honestly bounded:
 * this reads the LABELS that tools write inside a picture —
 *
 *  - the IPTC «digital source type» (in XMP and inside C2PA Content
 *    Credentials): trainedAlgorithmicMedia = made by AI,
 *    compositeWithTrainedAlgorithmicMedia = edited with AI,
 *    digitalCapture = from a camera;
 *  - a C2PA manifest («Content Credentials») and the tool that signed it;
 *  - the settings image generators leave in a PNG (Stable Diffusion's
 *    «parameters», ComfyUI's «workflow», NovelAI, Midjourney's job id);
 *  - the software named in XMP.
 *
 * What it cannot do, and the page says it (dashboard.images.retouch.provenance.limit):
 * a label proves where a picture came from only when it is there. A
 * screenshot, a social app or a re-save strips them all, and no label is
 * NOT proof that a person made it. Invisible watermarks (Google's
 * SynthID) need their maker's own detector. It also does not verify the
 * C2PA signature; it reports what the manifest says.
 *
 * Pure: scripts/tests/round-1222.test.mjs (section 2) runs it on made files.
 */

export type Verdict = "ai" | "ai-edited" | "camera" | "unknown";
export type Provenance = { verdict: Verdict; credentials: boolean; tools: string[]; evidence: string[] };

const SOURCE: [RegExp, Verdict, string][] = [
  [/compositeWithTrainedAlgorithmicMedia/, "ai-edited", "IPTC: compositeWithTrainedAlgorithmicMedia"],
  [/(?<!composite(?:With)?)trainedAlgorithmicMedia/i, "ai", "IPTC: trainedAlgorithmicMedia"],
  [/compositeSynthetic/, "ai-edited", "IPTC: compositeSynthetic"],
  [/digitalsourcetype\/algorithmicMedia|\balgorithmicMedia\b/, "ai", "IPTC: algorithmicMedia"],
  [/digitalsourcetype\/digitalCapture|\bdigitalCapture\b/, "camera", "IPTC: digitalCapture"],
];

const TOOLS: [string, RegExp][] = [
  ["OpenAI", /OpenAI|ChatGPT|DALL[·.\- ]?E/],
  ["Adobe Firefly", /Adobe Firefly|Firefly/],
  ["Google", /Google (?:AI|Imagen|Gemini|Generative)|Imagen \d|Gemini|SynthID/],
  ["Microsoft", /Microsoft Designer|Bing Image Creator|Microsoft Responsible AI/],
  ["Midjourney", /Midjourney|Job ID: [0-9a-f-]{36}/],
  ["Meta AI", /Meta AI|Imagine with Meta/],
  ["NovelAI", /NovelAI/],
  ["Stable Diffusion", /Steps: \d+, Sampler: |Stable Diffusion|stable-diffusion/],
  ["ComfyUI", /"class_type"\s*:\s*"(?:KSampler|CheckpointLoaderSimple)"/],
  ["Leonardo", /Leonardo\.Ai/],
  ["Ideogram", /Ideogram/],
];

/** The PNG text chunks (tEXt, iTXt, zTXt keyword), as «keyword=value» for the uncompressed ones. */
function pngText(bytes: Uint8Array): string[] {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!sig.every((b, i) => bytes[i] === b)) return [];
  const out: string[] = [];
  const dec = new TextDecoder("latin1");
  let p = 8;
  while (p + 8 <= bytes.length) {
    const len = (bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3];
    const type = dec.decode(bytes.subarray(p + 4, p + 8));
    if (len < 0 || p + 12 + len > bytes.length) break;
    if (type === "tEXt" || type === "iTXt") {
      const body = bytes.subarray(p + 8, p + 8 + len);
      const zero = body.indexOf(0);
      const key = dec.decode(body.subarray(0, zero < 0 ? body.length : zero));
      out.push(`${key}=${new TextDecoder("utf-8").decode(body.subarray(zero + 1))}`);
    }
    if (type === "IEND") break;
    p += 12 + len;
  }
  return out;
}

export function readProvenance(bytes: Uint8Array): Provenance {
  // The whole file as latin1: XMP is text, and a C2PA manifest's strings (CBOR) are readable in place.
  const text = new TextDecoder("latin1").decode(bytes);
  const chunks = pngText(bytes);
  const all = text + "\n" + chunks.join("\n");
  const evidence: string[] = [];
  const found = new Set<Verdict>();
  for (const [re, v, label] of SOURCE) {
    if (re.test(all)) {
      evidence.push(label);
      found.add(v);
    }
  }
  const credentials = /c2pa\.(?:claim|actions|assertions)|jumb[\s\S]{0,40}c2pa|urn:(?:uuid|c2pa):[\s\S]{0,80}c2pa/.test(text);
  if (credentials) evidence.push("C2PA Content Credentials");
  const tools = TOOLS.filter(([, re]) => re.test(all)).map(([name]) => name);
  // A generator's own settings in a PNG are as clear a label as any: Stable Diffusion, ComfyUI, NovelAI.
  const generatorChunk = chunks.find((c) => /^(parameters|prompt|workflow|Comment)=/.test(c) && /Steps: \d+|class_type|"sampler"|NovelAI/.test(c));
  if (generatorChunk) {
    evidence.push(`PNG: ${generatorChunk.split("=")[0]}`);
    found.add("ai");
  }
  // Made by AI outranks edited with AI, which outranks a camera: a composite names the camera for its base.
  const verdict: Verdict = found.has("ai") ? "ai" : found.has("ai-edited") ? "ai-edited" : found.has("camera") ? "camera" : "unknown";
  const creatorTool = /<xmp:CreatorTool>([^<]{1,80})<\/xmp:CreatorTool>|xmp:CreatorTool="([^"]{1,80})"/.exec(text);
  if (creatorTool) evidence.push(`XMP CreatorTool: ${(creatorTool[1] ?? creatorTool[2]).trim()}`);
  return { verdict, credentials, tools, evidence };
}
