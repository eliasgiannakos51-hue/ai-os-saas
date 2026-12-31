#!/usr/bin/env node
// PUTS THE HAND TRACKER INSIDE THE APP (2026-12-29): MediaPipe's
// tasks-vision code and its WebAssembly, from the npm registry, into
// ui/vendor/mediapipe — where ui/hands.js imports them. Run before every
// desktop build (.github/workflows/iowork-desktop.yml does).
//
// The package is checked against the checksum the registry published for
// this exact version (INTEGRITY below): a different file is refused, so a
// changed package can never ship inside an app that moves the mouse.
//
// Run: node apps/iowork/desktop/scripts/fetch-hand-tracker.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "0.10.14";
const INTEGRITY = "sha512-vOifgZhkndgybdvoRITzRkIueWWSiCKuEUXXK6Q4FaJsFvRJuwgg++vqFUMlL0Uox62U5aEXFhHxlhV7Ja5e3Q==";
const FILES = ["vision_bundle.mjs", "wasm/vision_wasm_internal.js", "wasm/vision_wasm_internal.wasm", "wasm/vision_wasm_nosimd_internal.js", "wasm/vision_wasm_nosimd_internal.wasm"];

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "ui", "vendor", "mediapipe");
const work = mkdtempSync(join(tmpdir(), "hand-tracker-"));
try {
  // On Windows npm is a .cmd file, which Node starts only through a shell. It
  // was started without one from 2026-12-29 to 2026-12-31: the Windows build
  // stopped here, and with it the publishing of the Mac's. Every word of the
  // command is written above; nothing from outside reaches the shell.
  const name = execFileSync("npm", ["pack", `@mediapipe/tasks-vision@${VERSION}`, "--silent"], { cwd: work, encoding: "utf8", shell: process.platform === "win32" }).trim().split(/\r?\n/).pop();
  const tarball = join(work, name);
  const got = `sha512-${createHash("sha512").update(readFileSync(tarball)).digest("base64")}`;
  if (got !== INTEGRITY) throw new Error(`@mediapipe/tasks-vision@${VERSION} does not match its published checksum (${got}); nothing was copied`);
  // By its name in this folder: a tar that is not Windows' own reads «C:» as another computer.
  execFileSync("tar", ["xzf", name], { cwd: work });
  mkdirSync(join(out, "wasm"), { recursive: true });
  for (const f of FILES) copyFileSync(join(work, "package", f), join(out, f));
  console.log(`hand tracker ${VERSION} checked and placed in ui/vendor/mediapipe (${FILES.length} files)`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
