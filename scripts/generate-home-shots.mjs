#!/usr/bin/env node
/*
 * THE SIX PICTURES OF THE FRONT PAGE (src/components/landing/public-home.tsx), cut from what the
 * browser tests photograph in a real build: the product's own screens with the tests' own data.
 *
 * Run, after the walks that take them (SHOT_DIR=/tmp/shots node scripts/tests/<walk>.prodtest.mjs):
 *      node scripts/generate-home-shots.mjs /tmp/shots
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const from = process.argv[2] || "/tmp/shots", to = "public/marketing/tools", OUT = { width: 1120, height: 700 }, GROUND = "#070a12";
/** Which photograph, by which walk, and the part of it that is the work: [left, top, width, height], without the side bar, the top bar and the field below. */
const SHOTS = {
  site: ["site-desktop.png", "site-stage", [342, 242, 996, 470]], document: ["document-stage-desktop-editor.png", "document-stage", [395, 128, 900, 562]], analyze: ["analyze-stage-desktop-editor.png", "analyze-stage", [320, 146, 1040, 590]],
  slides: ["slides-stage-desktop.png", "slides-stage", [285, 140, 1090, 660]], posts: ["posts-stage-desktop-editor.png", "posts-stage", [258, 128, 690, 431]], meetings: ["meeting-goal-desktop.png", "meeting-stage", [540, 140, 880, 560]],
};
mkdirSync(to, { recursive: true });
for (const [id, [file, walk, [left, top, width, height]]] of Object.entries(SHOTS)) {
  const info = await sharp(join(from, file)).extract({ left, top, width, height }).resize({ ...OUT, fit: "contain", background: GROUND }).webp({ quality: 82 }).toFile(join(to, `${id}.webp`));
  console.log(`${id}.webp  ${Math.round(info.size / 1024)} KB  (${walk}.prodtest.mjs)`);
}
