#!/usr/bin/env node
/*
 * THE SEGMENTER'S RUNTIME, SERVED FROM OUR OWN DOMAIN (2026-12-21). The
 * video background tool (src/lib/editing/background.ts) runs MediaPipe's
 * ImageSegmenter in the person's browser. Its WebAssembly runtime ships
 * inside the npm package @mediapipe/tasks-vision; this copies the two
 * files it loads into public/vendor/mediapipe after every install (the
 * "postinstall" script in package.json), so no page depends on a CDN and
 * 15 MB of binary does not live in git (.gitignore lists the folder).
 *
 * Run: node scripts/copy-vision-wasm.mjs
 */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export const VISION_FILES = ["vision_wasm_internal.js", "vision_wasm_internal.wasm"];
const from = join("node_modules", "@mediapipe", "tasks-vision", "wasm");
const to = join("public", "vendor", "mediapipe");

if (!existsSync(from)) {
  // An install without the package (a pruned production install) has nothing to copy; say so and go on.
  console.log(`copy-vision-wasm: ${from} is not here; the video background tool will not load until it is.`);
} else {
  mkdirSync(to, { recursive: true });
  for (const f of VISION_FILES) copyFileSync(join(from, f), join(to, f));
  console.log(`copy-vision-wasm: ${VISION_FILES.length} files into ${to}`);
}
