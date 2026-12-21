#!/usr/bin/env node
/*
 * CAN video-background.test.mjs SEE A HARD-CUT EDGE, A FLICKERING ONE, A
 * PICTURE STRETCHED BEHIND THE PERSON, A 4K VIDEO MADE 8K, A SEGMENTER
 * FETCHED FROM ANOTHER DOMAIN, OR A RECORDER THAT NEVER CUTS ANYONE OUT?
 * Each mutant brings one back.
 *
 * Run: node scripts/tests/video-background.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/video-background.test.mjs";
const LIB = "src/lib/editing/background.ts";
const CLIPS = "src/lib/editing/clips.ts";
const REC = "src/lib/editing/record.ts";
const COPY = "scripts/copy-vision-wasm.mjs";

const MUTANTS = [
  { name: "the edge is a hard cut", file: LIB, from: "    out[i] = Math.round(x * x * (3 - 2 * x) * 255);", to: "    out[i] = x >= 0.5 ? 255 : 0;", expect: "the edge between is graded" },
  { name: "each frame ignores the last", file: LIB, from: "  if (!previous || previous.length !== next.length) return next;", to: "  return next;", expect: "a frame eases toward the last one" },
  { name: "a background picture is stretched to fit", file: LIB, from: "  const scale = Math.max(outW / imgW, outH / imgH);\n  const sw = outW / scale, sh = outH / scale;\n  return { sx: (imgW - sw) / 2, sy: (imgH - sh) / 2, sw, sh };", to: "  return { sx: 0, sy: 0, sw: imgW, sh: imgH };", expect: "a wide picture behind a tall clip is cut at its sides" },
  { name: "a 4K video is doubled past 4K", file: CLIPS, from: "Math.min(2, MAX_UPSCALED_SIDE / Math.max(videoW, videoH))", to: "2", expect: "4K is not made bigger than 4K" },
  { name: "the model comes from a CDN", file: LIB, from: 'export const SEGMENTER_MODEL = "/models/selfie-segmenter.tflite";', to: 'export const SEGMENTER_MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";', expect: "the model is in public" },
  { name: "the runtime file the package ships is not copied", file: COPY, from: 'export const VISION_FILES = ["vision_wasm_internal.js", "vision_wasm_internal.wasm"];', to: 'export const VISION_FILES = ["vision_wasm_internal.js"];', expect: "the files copied are the ones the package ships" },
  { name: "the recorder never replaces the background", file: REC, from: "    if (replacing && segmenter) {", to: "    if (false) {", expect: "a replaced background draws each frame through composeFrame" },
  { name: "«φόντο» words are not read", file: LIB, from: '  if (/θόλω|θολ|blur/.test(t)) return { kind: "blur" };', to: "", expect: "«θόλωσε το φόντο» blurs it" },
];

await runMutations({ name: "video-background", gate: GATE, targets: [LIB, CLIPS, REC, COPY], mutants: MUTANTS });
