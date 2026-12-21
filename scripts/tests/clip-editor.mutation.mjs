#!/usr/bin/env node
/*
 * CAN clip-editor.test.mjs SEE A CLIP OUTSIDE ITS VIDEO, A 9:16 CUT OFF
 * CENTRE, A RECORDING THAT NEVER STOPS, OR A PREVIEW THAT LOSES ITS SOUND?
 *
 * Run: node scripts/tests/clip-editor.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/clip-editor.test.mjs";
const CLIPS = "src/lib/editing/clips.ts";
const REC = "src/lib/editing/record.ts";

const MUTANTS = [
  { name: "a clip runs past the end of the video", file: CLIPS, from: "  const end = Math.min(duration, Math.max(c.start, c.end));", to: "  const end = Math.max(c.start, c.end);", expect: "a clip is kept inside the video" },
  { name: "a split-second clip is kept", file: CLIPS, from: "  return end - start >= MIN_CLIP ? { start, end } : null;", to: "  return end > start ? { start, end } : null;", expect: "a part under a second is no clip" },
  { name: "the clip cap is gone", file: CLIPS, from: "  const k = Math.max(2, Math.min(MAX_CLIPS, Math.floor(n)));", to: "  const k = Math.max(2, Math.floor(n));", expect: "at most" },
  { name: "the 9:16 cut starts at the left edge", file: CLIPS, from: "  return { sx: (videoW - sw) / 2, sy: (videoH - sh) / 2, sw, sh, outW: upscale ? 2160 : 1080, outH: upscale ? 3840 : 1920 };", to: "  return { sx: 0, sy: 0, sw, sh, outW: upscale ? 2160 : 1080, outH: upscale ? 3840 : 1920 };", expect: "cut to its centre" },
  { name: "the recording ignores the clip's end", file: REC, from: "video.currentTime >= clip.end) return resolve();", to: "false) return resolve();", expect: "the clip stops at its end" },
  { name: "the visible element's sound is taken", file: REC, from: '  const video = document.createElement("video");\n  video.src = src;', to: '  const video = document.querySelector("video") as HTMLVideoElement;', expect: "recorded from its own element" },
];

runMutations({ name: "clip-editor", gate: GATE, targets: [CLIPS, REC], mutants: MUTANTS });
