#!/usr/bin/env node
/*
 * TAKING SOMETHING OUT OF A PHOTO, AND PUTTING SOMETHING IN (2026-12-21,
 * the owner's list of 510, numbers 108 and 109, which waited for an image
 * model's key). Both run on the device: the gap is filled from the photo
 * around it (src/lib/images/objects.ts), and the page that drives it is
 * src/components/images/photo-retouch.tsx. These checks run the fill on a
 * made photo whose true background is known, and measure it.
 *
 * Run: node scripts/tests/photo-objects.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); }
};
const read = (p) => readFileSync(p, "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const O = await loadTs("src/lib/images/objects.ts");
const R = await loadTs("src/lib/images/retouch.ts");

// A beach: sky, sea, sand, each with grain, 300×200. The truth is kept; a dark figure is drawn on a copy.
const W = 300, H = 200;
let s = 11;
const noise = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 16;
const truth = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const base = y < 90 ? [120, 170, 220] : y < 120 ? [30, 90, 140] : [200, 180, 130];
    const i = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) truth[i + c] = base[c] + noise();
    truth[i + 3] = 255;
  }
const photo = new Uint8ClampedArray(truth);
const figure = (x, y) => x >= 140 && x < 160 && y >= 70 && y < 170;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (figure(x, y)) photo.set([40, 30, 25, 255], (y * W + x) * 4);

console.log("== 1. the brush ==");
const mask = new Uint8Array(W * H);
for (let y = 70; y < 170; y += 4) for (let x = 140; x < 160; x += 4) O.paint(mask, W, H, x, y, 5);
let covered = 0, total = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (figure(x, y)) { total++; covered += mask[y * W + x]; }
check(`strokes over the figure cover all of it (${covered} of ${total})`, covered === total);
const edge = new Uint8Array(W * H);
O.paint(edge, W, H, 0, 0, 6);
check("a dab at the corner stays inside the photo", edge.length === W * H && edge[0] === 1);

console.log("\n== 2. the fill ==");
const before = Date.now();
let reported = 0;
const out = await O.fillRegion({ data: photo, width: W, height: H }, mask, 7, () => reported++);
const ms = Date.now() - before;
check("something was filled", out !== null && out.filled >= total);
let err = 0, n = 0, dark = 0, changedOutside = 0;
const grown = O.dilate(mask, W, H, 2);
for (let i = 0; i < W * H; i++) {
  if (grown[i]) {
    for (let c = 0; c < 3; c++) err += Math.abs(out.pixels.data[i * 4 + c] - truth[i * 4 + c]);
    n += 3;
    if (out.pixels.data[i * 4] < 80 && out.pixels.data[i * 4 + 1] < 60) dark++;
  } else if (out.pixels.data[i * 4] !== photo[i * 4] || out.pixels.data[i * 4 + 2] !== photo[i * 4 + 2]) changedOutside++;
}
const mae = err / n;
check(`the filled area is close to the true beach (mean error ${mae.toFixed(1)} of 255, at most 14)`, mae <= 14);
check(`no pixel of the figure is left (${dark} dark)`, dark === 0);
check(`nothing outside the stroke changed (${changedOutside})`, changedOutside === 0);
// The sea's band must stay a band: every filled pixel at rows 95..115 is sea-blue, not sky or sand.
let wrongBand = 0;
for (let y = 95; y < 115; y++) for (let x = 140; x < 160; x++) { const i = (y * W + x) * 4; if (out.pixels.data[i + 2] > 180 || out.pixels.data[i] > 120) wrongBand++; }
check(`the sea line carries straight through the gap (${wrongBand} wrong pixels in the band)`, wrongBand === 0);
check(`it is quick enough for a phone (${ms} ms here)`, ms < 8000);
check("an empty stroke fills nothing", (await O.fillRegion({ data: photo, width: W, height: H }, new Uint8Array(W * H))) === null);
const again = await O.fillRegion({ data: photo, width: W, height: H }, mask, 7);
check("the same stroke gives the same picture (a seeded search)", Buffer.compare(Buffer.from(again.pixels.data), Buffer.from(out.pixels.data)) === 0);

console.log("\n== 3. putting something in ==");
const obj = new Uint8ClampedArray(20 * 20 * 4);
for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) { const i = (y * 20 + x) * 4; const inside = (x - 10) ** 2 + (y - 10) ** 2 < 49; obj.set([220, 30, 30, inside ? 255 : 0], i); }
const truthCopy = new Uint8ClampedArray(truth);
const placed = O.placeObject({ data: truth, width: W, height: H }, { data: obj, width: 20, height: 20 }, 50, 150, 40);
const at = (x, y) => Array.from(placed.data.slice((y * W + x) * 4, (y * W + x) * 4 + 3));
check(`its middle is the object (${at(50, 150)})`, at(50, 150)[0] > 200 && at(50, 150)[1] < 60);
check("it is drawn at the width asked: 40 wide, so 12 pixels out is still red", at(62, 150)[0] > 200 && at(62, 150)[1] < 60);
check("and not wider: 17 pixels out is the sand", at(67, 150)[1] > 120);
const corner = (y, x) => (y * W + x) * 4;
check("where the object is see-through, the photo shows", placed.data[corner(132, 32)] === truth[corner(132, 32)]);
check("the photo it was put on is not changed in place", Buffer.compare(Buffer.from(truth), Buffer.from(truthCopy)) === 0);
const offEdge = O.placeObject({ data: truth, width: W, height: H }, { data: obj, width: 20, height: 20 }, 2, 2, 40);
check("an object dragged half off the photo is cut at the edge, not wrapped", offEdge.data.length === truth.length && offEdge.data[corner(0, W - 1)] === truth[corner(0, W - 1)]);

console.log("\n== 4. words, and the page ==");
check("«σβήσε τον άνθρωπο» opens the brush", R.editFromWords("σβήσε τον άνθρωπο")?.kind === "erase");
check("«remove the car» opens the brush", R.editFromWords("remove the car")?.kind === "erase");
check("«σβήσε το φόντο» is still the background", R.editFromWords("σβήσε το φόντο")?.kind === "removeBackground");
const page = code(read("src/components/images/photo-retouch.tsx"));
check("a stroke too large for the device is refused before it starts", /if \(painted > MAX_FILL_PIXELS\) return onSay\(t\("objects\.tooLarge"\)\)/.test(page));
check("the fill reports how far it is", /fillRegion\(current, maskRef\.current, 7, \(share\) => setProgress\(share\)\)/.test(page));
check("a fill goes in as a step, so «Αναίρεση» takes it back", /setSteps\(\(s\) => \[\.\.\.s, out\.pixels\]\)/.test(page));
check("words that ask to erase open the brush", /edit\.kind === "erase"\) \{\s*startErase\(\)/.test(page));
const lib = code(read("src/lib/images/objects.ts"));
check("the long fill gives the page its turn back while it runs", /await new Promise\(\(r\) => setTimeout\(r, 0\)\)/.test(lib));
check(`it says how far it is as it goes (${reported} reports on this stroke; none on a machine that fills it in under 40 ms)`, /onProgress\?\.\(1 - unknown\.length \/ total\)/.test(lib));
const complete = ["el", "en", "de", "fr", "es", "it", "pt", "ar", "ja", "zh"].filter((loc) => {
  const m = JSON.parse(read(`messages/${loc}.json`)).dashboard.images.retouch.objects;
  return Boolean(m?.note && m?.tooLarge && /\{share\}/.test(m.filling));
});
check(`every language says what the fill can and cannot do (${complete.length} of 10)`, complete.length === 10);

console.log(`\nALL ${failed ? "DONE" : "PASS"}: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
