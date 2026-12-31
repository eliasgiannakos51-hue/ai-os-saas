#!/usr/bin/env node
/*
 * A VIDEO'S BACKGROUND, AND ITS SIZE (2026-12-21, the owner's list of
 * 510: 135 background replacement and 137 resolution, which waited for a
 * server with ffmpeg and a video provider). The person is found in each
 * frame on the device (src/lib/editing/background.ts), the clip recorder
 * draws them over the new background (src/lib/editing/record.ts), and the
 * runtime and the model come from our own domain. These checks run the
 * pure half and hold the files the page loads to the ones that exist.
 *
 * Run: node scripts/tests/video-background.test.mjs
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); }
};
const read = (p) => readFileSync(p, "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const B = await loadTs("src/lib/editing/background.ts");
const C = await loadTs("src/lib/editing/clips.ts");

console.log("== 1. the mask ==");
const a = B.maskAlpha(new Float32Array([0, 0.2, 0.3, 0.5, 0.7, 0.9, 1]));
check(`background is clear, the person solid (${Array.from(a)})`, a[0] === 0 && a[1] === 0 && a[2] === 0 && a[5] === 255 && a[6] === 255);
check("the edge between is graded, not cut", a[3] > 100 && a[3] < 155 && a[4] === 255);
const prev = new Uint8ClampedArray([0, 255]), next = new Uint8ClampedArray([255, 0]);
const s = B.steadyAlpha(prev, next);
check(`a frame eases toward the last one, so the edge does not flicker (${Array.from(s)})`, s[0] > 128 && s[0] < 255 && s[1] > 0 && s[1] < 128);
check("the first frame is taken as it is", B.steadyAlpha(null, next) === next);
check("a person filling half the frame is half", B.personShare(new Uint8ClampedArray([255, 255, 0, 0])) === 0.5);
check("an empty frame is no one", B.personShare(new Uint8ClampedArray([0, 10, 127])) === 0);

console.log("\n== 2. a background picture covers the frame without stretching ==");
const wide = B.coverRect(2000, 1000, 1080, 1920);
check(`a wide picture behind a tall clip is cut at its sides (${JSON.stringify(wide)})`, Math.abs(wide.sw / wide.sh - 1080 / 1920) < 1e-9 && wide.sh === 1000 && wide.sx > 0);
const tall = B.coverRect(1000, 3000, 1920, 1080);
check("a tall picture behind a wide clip is cut top and bottom", Math.abs(tall.sw / tall.sh - 1920 / 1080) < 1e-9 && tall.sw === 1000 && tall.sy > 0);

console.log("\n== 3. words ==");
check("«θόλωσε το φόντο» blurs it", B.backgroundFromWords("θόλωσε το φόντο")?.kind === "blur");
check("«φόντο λευκό» is white", B.backgroundFromWords("βάλε φόντο λευκό")?.colour === "#ffffff");
check("«green background» is green", B.backgroundFromWords("green background")?.colour === "#00b140");
check("«κράτα το φόντο όπως ήταν» undoes it", B.backgroundFromWords("κράτα το φόντο όπως ήταν")?.kind === "none");
check("words without «φόντο» are not about it («ασπρόμαυρο» stays a look)", B.backgroundFromWords("ασπρόμαυρο") === null && C.editFromWords("ασπρόμαυρο", 60)?.kind === "filter");
check("«μεγέθυνση 2x» upscales", C.editFromWords("μεγέθυνση 2x", 60)?.kind === "upscale" && C.editFromWords("μεγέθυνση 2x", 60).on === true);

console.log("\n== 4. the size ==");
const hd = C.cropFor(1920, 1080, false, true);
check(`1080p upscaled is 4K (${hd.outW}×${hd.outH})`, hd.outW === 3840 && hd.outH === 2160);
const k4 = C.cropFor(3840, 2160, false, true);
check(`4K is not made bigger than 4K (${k4.outW}×${k4.outH})`, k4.outW === 3840 && k4.outH === 2160);
const sd = C.cropFor(640, 360, false, true);
check(`a small video is doubled (${sd.outW}×${sd.outH})`, sd.outW === 1280 && sd.outH === 720);
check("without it, a clip is as it was", C.cropFor(1920, 1080, false).outW === 1920 && C.cropFor(1920, 1080, true).outW === 1080);
check("vertical and upscaled is 2160×3840", C.cropFor(1920, 1080, true, true).outW === 2160 && C.cropFor(1920, 1080, true, true).outH === 3840);
const clipsCode = code(read("src/lib/editing/clips.ts"));
check("the page says the 2× adds no detail", /upscaleNote/.test(read("src/components/editing/clip-editor.tsx")) && /δεν προσθέτει λεπτομέρειες/.test(JSON.parse(read("messages/el.json")).dashboard.editing.clips.upscaleNote) && /MAX_UPSCALED_SIDE/.test(clipsCode));

console.log("\n== 5. what the page loads, from our own domain ==");
const lib = code(read("src/lib/editing/background.ts"));
const runtime = /SEGMENTER_RUNTIME = "([^"]+)"/.exec(read("src/lib/editing/background.ts"))[1];
const model = /SEGMENTER_MODEL = "([^"]+)"/.exec(read("src/lib/editing/background.ts"))[1];
check(`the model is in public at ${model}, a real model (${existsSync("public" + model) ? statSync("public" + model).size : 0} bytes)`, existsSync("public" + model) && statSync("public" + model).size > 200_000);
check("and its licence notice beside it", existsSync("public/models/NOTICE-selfie-segmenter.txt") && /Apache License, Version 2\.0/.test(read("public/models/NOTICE-selfie-segmenter.txt")));
const copier = read("scripts/copy-vision-wasm.mjs");
const copied = /VISION_FILES = \[([^\]]+)\]/.exec(copier)[1].match(/"([^"]+)"/g).map((x) => x.slice(1, -1));
check(`the runtime is copied into public${runtime} on every install`, /join\("public", "vendor", "mediapipe"\)/.test(copier) && runtime === "/vendor/mediapipe" && JSON.parse(read("package.json")).scripts.postinstall === "node scripts/copy-vision-wasm.mjs");
check(`the files copied are the ones the package ships (${copied.join(", ")})`, copied.every((f) => existsSync(`node_modules/@mediapipe/tasks-vision/wasm/${f}`)) && copied.includes("vision_wasm_internal.wasm"));
check("and git does not carry them", /^\/public\/vendor\/mediapipe\/$/m.test(read(".gitignore")));
check("the segmenter loads from those two paths, nowhere else", /FilesetResolver\.forVisionTasks\(SEGMENTER_RUNTIME\)/.test(lib) && /modelAssetPath: SEGMENTER_MODEL/.test(lib) && !/https?:\/\//.test(lib));
// 2026-12-31: from 1.3.0 the library posts usage figures to odml.pa.googleapis.com
// each time a camera or a clip is read, whatever the page asks. Held at the last
// release without it, and read for the address on every build.
const visionPkg = JSON.parse(read("package.json")).dependencies["@mediapipe/tasks-vision"];
check(`the vision library is held at one version (${visionPkg})`, /^\d+\.\d+\.\d+$/.test(visionPkg) && JSON.parse(read("node_modules/@mediapipe/tasks-vision/package.json")).version === visionPkg);
const bundle = read("node_modules/@mediapipe/tasks-vision/vision_bundle.mjs");
check(`and nothing in it reports to Google (${bundle.length} characters read)`, bundle.length > 50_000 && !/odml\.pa\.googleapis|googleapis\.com\/v1\/log|play\.googleapis\.com\/log/.test(bundle));
const hands = code(read("src/components/assistant/use-hands.ts"));
const handModel = /MODEL = "([^"]+)"/.exec(hands)[1];
check(`the hands load from our own domain too (${handModel})`, /RUNTIME = "\/vendor\/mediapipe"/.test(hands) && !/https?:\/\//.test(hands) && statSync("public" + handModel).size > 5_000_000);
check("and that model has its licence notice beside it", /Apache License, Version 2\.0/.test(read("public/models/NOTICE-hand-landmarker.txt")) && read("public/models/NOTICE-hand-landmarker.txt").includes(createHash("sha256").update(readFileSync("public" + handModel)).digest("hex")));
check("a GPU that fails falls back to the CPU", /return \(await make\("GPU"\)\)[\s\S]{0,80}catch \{\s*return \(await make\("CPU"\)\)/.test(lib));
check("the runtime loads only when a background is asked for", /await import\("@mediapipe\/tasks-vision"\)/.test(lib) && !/^import .*tasks-vision/m.test(read("src/lib/editing/background.ts")));

console.log("\n== 6. the recorder ==");
const rec = code(read("src/lib/editing/record.ts"));
check("a replaced background draws each frame through composeFrame", /if \(replacing && segmenter\) \{\s*const out = composeFrame\(ctx, video, crop, replacing, segmenter, FILTER_CSS\[opts\.filter\], last, scratch\);/.test(rec) && /const replacing = opts\.background && opts\.background\.kind !== "none" \? opts\.background : null;/.test(rec));
check("each frame steadies itself against the last", /last = \{ alpha: out\.alpha, ms: out\.ms \};/.test(rec));
check("the segmenter is closed after", /segmenter\?\.close\(\);/.test(rec));
check("a clip with no one in it says so", /noPerson = replacing !== null && framesSeen > 0 && framesWithPerson \/ framesSeen < 0\.2/.test(rec) && /if \(out\.noPerson\) onSay\(t\("background\.noPerson"\)\)/.test(read("src/components/editing/clip-editor.tsx")));
check("the size is asked of cropFor", /cropFor\(video\.videoWidth, video\.videoHeight, opts\.vertical, opts\.upscale\)/.test(rec));
check("VIDEO mode's time only goes up", /const ms = Math\.max\(last\.ms \+ 1, Math\.round\(video\.currentTime \* 1000\)\);/.test(lib));

console.log(`\nALL ${failed ? "DONE" : "PASS"}: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
