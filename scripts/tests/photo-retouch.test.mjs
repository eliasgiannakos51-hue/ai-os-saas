// PHOTO RETOUCHING ON THE DEVICE (2026-12-19, the owner's list of 510:
// 106-115, «δρόμος χωρίς κλειδί»). lib/images/retouch.ts is pure pixel
// arithmetic and runs here on small made-up pictures; the Image shell's
// wiring is read from the source with comments stripped.
//
// Run: node scripts/tests/photo-retouch.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
};
const R = await loadTs("src/lib/images/retouch.ts");

/** A w×h picture from a function (x, y) → [r, g, b]. */
const make = (w, h, f) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = f(x, y);
    const i = (y * w + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
};
const px = (p, x, y) => Array.from(p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4));

console.log("== 1. light, colour and styles ==");
{
  const grey = make(4, 4, () => [100, 100, 100]);
  ok("brighter is lighter", px(R.adjust(grey, { brightness: 50 }), 0, 0)[0] > 100);
  ok("the original is never changed in place", px(grey, 0, 0)[0] === 100);
  const red = make(2, 2, () => [200, 50, 50]);
  ok("less colour moves towards grey", (() => { const [r, g] = px(R.adjust(red, { saturation: -100 }), 0, 0); return Math.abs(r - g) < 2; })());
  ok("warm adds red and takes blue", (() => { const [r, , b] = px(R.adjust(grey, { warmth: 100 }), 0, 0); return r > 100 && b < 100; })());
  const [r, g, b] = px(R.applyStyle(red, "bw"), 0, 0);
  ok("black and white has no colour", r === g && g === b);
  const sep = px(R.applyStyle(grey, "sepia"), 0, 0);
  ok("sepia is warm brown", sep[0] > sep[1] && sep[1] > sep[2]);
  const vin = R.applyStyle(make(20, 20, () => [200, 200, 200]), "vintage");
  ok("vintage darkens the corners more than the centre", px(vin, 0, 0)[0] < px(vin, 10, 10)[0]);
  const pop = px(R.applyStyle(make(1, 1, () => [120, 30, 220]), "pop"), 0, 0);
  ok("pop art keeps four levels a channel", pop.slice(0, 3).every((v) => v % 85 === 0));
  ok("every style the screen offers exists", R.STYLES.length === 8 && R.STYLES.every((s) => R.applyStyle(grey, s).data.length === grey.data.length));
}

console.log("== 2. edges, sharpness, levels, grain ==");
{
  const edge = make(10, 10, (x) => (x < 5 ? [0, 0, 0] : [255, 255, 255]));
  const sk = R.sketch(edge);
  ok("a sketch draws the edge dark and the flat parts white", px(sk, 4, 5)[0] < 100 && px(sk, 1, 5)[0] === 255 && px(sk, 8, 5)[0] === 255);
  const soft = make(10, 10, (x) => (x < 5 ? [100, 100, 100] : [150, 150, 150]));
  const sh = R.sharpen(soft, 1);
  ok("sharpening pushes the two sides of an edge apart", px(sh, 4, 5)[0] < 100 && px(sh, 5, 5)[0] > 150);
  const dull = make(10, 10, (x) => [100 + x * 5, 100 + x * 5, 100 + x * 5]);
  const lv = R.autoLevels(dull);
  ok("levels stretch a dull picture to full range", px(lv, 0, 0)[0] < 10 && px(lv, 9, 0)[0] > 245);
  const speck = make(5, 5, (x, y) => (x === 2 && y === 2 ? [255, 255, 255] : [50, 50, 50]));
  ok("a single speck is taken out", px(R.denoise(speck), 2, 2)[0] === 50);
  ok("restore runs the three in order and keeps the size", (() => { const out = R.restore(dull); return out.width === 10 && out.height === 10; })());
}

console.log("== 3. a larger copy ==");
{
  const small = make(8, 6, (x, y) => [x * 30, y * 40, 100]);
  const big = R.upscale2x(small);
  ok("twice the width and height", big.width === 16 && big.height === 12 && big.data.length === 16 * 12 * 4);
  ok("a flat picture stays flat (no ringing)", px(R.upscale2x(make(4, 4, () => [80, 80, 80])), 3, 3)[0] === 80);
  ok(`never past ${R.MAX_RETOUCH_SIDE} pixels`, R.upscale2x({ data: new Uint8ClampedArray(4), width: R.MAX_RETOUCH_SIDE, height: 1 }).width === R.MAX_RETOUCH_SIDE);
}

console.log("== 4. the background ==");
{
  // A red square on a white backdrop with a little noise in it.
  const photo = make(40, 40, (x, y) => (x >= 12 && x < 28 && y >= 12 && y < 28 ? [200, 30, 30] : [250 - ((x * y) % 5), 250, 248]));
  const { pixels, cleared } = R.removeBackground(photo, 30);
  ok("the backdrop is cleared", px(pixels, 2, 2)[3] === 0 && px(pixels, 38, 20)[3] === 0);
  ok("the subject is kept whole", px(pixels, 20, 20)[3] === 255 && px(pixels, 13, 13)[3] === 255);
  ok("its edge is soft, not cut", px(pixels, 12, 20)[3] === 160);
  ok("how much was cleared is said", Math.abs(cleared - (1600 - 256) / 1600) < 0.01, String(cleared));
  // The same colour INSIDE the subject, not joined to the border, is kept.
  const ring = make(30, 30, (x, y) => (x >= 5 && x < 25 && y >= 5 && y < 25 ? (x >= 12 && x < 18 && y >= 12 && y < 18 ? [250, 250, 248] : [20, 20, 200]) : [250, 250, 248]));
  ok("backdrop colour inside the subject is not cleared", px(R.removeBackground(ring, 30).pixels, 15, 15)[3] === 255);
  const busy = make(30, 30, (x, y) => [(x * 37 + y * 91) % 256, (x * 53) % 256, (y * 71) % 256]);
  ok("a busy background is mostly left alone (the screen then says so)", R.removeBackground(busy, 30).cleared < 0.03);
  // Two flat colours meeting behind the subject: no one backdrop, so nothing is taken.
  const split = make(30, 30, (x, y) => (x >= 10 && x < 20 && y >= 10 && y < 20 ? [20, 200, 20] : x + y < 30 ? [230, 30, 30] : [30, 30, 230]));
  ok("a background of two different colours is not taken for one backdrop", R.removeBackground(split, 30).cleared === 0);
  const white = R.replaceBackground(pixels, photo, { colour: [255, 255, 255] });
  ok("a new colour fills what was cleared, the subject untouched", px(white, 2, 2).join() === "255,255,255,255" && px(white, 20, 20).slice(0, 3).join() === "200,30,30");
  const blurred = R.replaceBackground(pixels, photo, { blur: true });
  ok("a blurred backdrop is the photo itself, softened, fully opaque", px(blurred, 2, 2)[3] === 255 && px(blurred, 2, 2)[0] > 200);
}

console.log("== 5. words in the field, free ==");
{
  const w = (s) => R.editFromWords(s);
  ok("«ασπρόμαυρο» and «black and white»", w("κάν' τη ασπρόμαυρη")?.style === "bw" && w("black and white")?.style === "bw");
  ok("«σέπια», «vintage», «σκίτσο»", w("σέπια")?.style === "sepia" && w("vintage look")?.style === "vintage" && w("σαν σκίτσο")?.style === "sketch");
  ok("«βγάλε το φόντο»", w("βγάλε το φόντο")?.kind === "removeBackground");
  ok("«παλιά φωτογραφία», «μεγάλωσέ τη»", w("φτιάξε την παλιά φωτογραφία")?.kind === "restore" && w("μεγάλωσέ τη")?.kind === "upscale");
  ok("«πιο φωτεινό» lighter, «πιο σκοτεινό» darker", w("πιο φωτεινό")?.adjust.brightness > 0 && w("πιο σκοτεινό")?.adjust.brightness < 0);
  ok("something it does not know is said to be unknown", w("βάλε μια γάτα δίπλα") === null);
}

console.log("== 6. the Image tile ==");
{
  const shell = stripComments(readFileSync("src/components/images/image-shell.tsx", "utf8"));
  const panel = stripComments(readFileSync("src/components/images/photo-retouch.tsx", "utf8"));
  // A fourth, «qr», joined on 2026-12-22 (components/images/qr-maker.tsx, scripts/tests/image-qr.test.mjs).
  ok("«retouch» and «qr» offered beside photo and design, on the landing and in the panel", (shell.match(/\["photo", "design", "retouch", "qr"\] as const/g) ?? []).length === 2);
  ok("the two pills that changed nothing are gone", !/setQuality|setImgStyle/.test(shell));
  ok("a retouch needs no key and no credit: words go to the panel, not a route", /retouchRef\.current\?\.applyWords\(text\) === "done" \? t\("retouch\.done"\) : t\("retouch\.unknown"\)\);\s*return;\s*\}/.test(shell) && (() => { const send = shell.slice(shell.indexOf("function send(")); return send.indexOf('if (kind === "retouch")') < send.indexOf('t("notConfigured")'); })());
  ok("a photo is attached only in that kind", /attach=\{\s*kind === "retouch"/.test(shell));
  ok("the photo is read on the device, never sent", /createImageBitmap\(file\)/.test(panel) && !/fetch\(/.test(panel));
  ok("every step can be undone", /setSteps\(\(s\) => s\.slice\(0, -1\)\)/.test(panel) && /setSteps\(\(s\) => \[\.\.\.s, next\]\)/.test(panel));
  ok("a busy background is said, not silently left", /if \(cleared < 0\.03\) \{\s*onSay\(t\("background\.notFound"\)\);/.test(panel));
}

console.log(failures.length ? `\nFAILURES: ${pass} passed, ${failures.length} failed` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length === 0 ? 0 : 1);
