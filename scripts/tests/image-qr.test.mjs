#!/usr/bin/env node
/*
 * QR CODES (2026-12-22, Image → QR; src/lib/images/qr.ts and
 * src/components/images/qr-maker.tsx). These checks MAKE codes with the
 * same library the page uses and DECODE them with another (jsqr), so a
 * code that a phone could not read fails here.
 *
 * Run: node scripts/tests/image-qr.test.mjs
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { loadTs } from "./load-ts.mjs";

const require = createRequire(import.meta.url);
const QRCode = require("qrcode");
const jsQR = require("jsqr");
let passed = 0;
let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); }
};
const read = (p) => readFileSync(p, "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const Q = await loadTs("src/lib/images/qr.ts");

/** Make a code as the page does, draw it to pixels, and read it back the way a camera app would. */
function roundTrip(payload, level = "M", fg = "#111111", bg = "#ffffff") {
  const qr = QRCode.create(payload, { errorCorrectionLevel: level });
  const n = qr.modules.size, scale = 6, margin = 4, size = (n + margin * 2) * scale;
  const px = new Uint8ClampedArray(size * size * 4);
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [f, b] = [rgb(fg), rgb(bg)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const mx = Math.floor(x / scale) - margin, my = Math.floor(y / scale) - margin;
      const dark = mx >= 0 && my >= 0 && mx < n && my < n && qr.modules.get(my, mx);
      px.set([...(dark ? f : b), 255], (y * size + x) * 4);
    }
  return jsQR(px, size, size, { inversionAttempts: "attemptBoth" })?.data ?? null;
}

console.log("== 1. what goes in ==");
check("a link without its scheme gets https://", Q.normaliseLink("ionexa.gr/menu") === "https://ionexa.gr/menu");
check("a link with one keeps it", Q.normaliseLink("http://x.gr") === "http://x.gr" && Q.normaliseLink("mailto:a@b.gr") === "mailto:a@b.gr");
check("a sentence stays a sentence", Q.normaliseLink("Καλημέρα κόσμε") === "Καλημέρα κόσμε");
const wifi = Q.wifiPayload({ ssid: 'Cafe;Nikos:"1"', password: "p,a\\ss", security: "WPA", hidden: true });
check(`Wi-Fi escapes ; , : " and \\ as phones require (${wifi})`, wifi === 'WIFI:T:WPA;S:Cafe\\;Nikos\\:\\"1\\";P:p\\,a\\\\ss;H:true;;');
check("an open network carries no password field", Q.wifiPayload({ ssid: "Free", password: "x", security: "nopass", hidden: false }) === "WIFI:T:nopass;S:Free;;");
const card = Q.contactPayload({ name: "Μαρία Π.", phone: "+30 210-123 4567", email: "m@x.gr", org: "Φούρνος, Α.Ε.", url: "" });
check("a contact is a vCard with the phone in digits, empty fields left out", /^BEGIN:VCARD\r\nVERSION:3\.0\r\nFN:Μαρία Π\.\r\nORG:Φούρνος\\, Α\.Ε\.\r\nTEL;TYPE=CELL:\+302101234567\r\nEMAIL:m@x\.gr\r\nEND:VCARD$/.test(card), card);

console.log("\n== 2. what comes out can be read ==");
for (const [name, payload] of [["a link", Q.normaliseLink("ionexa.gr/menu")], ["Greek text", "Καλή χρονιά από τον φούρνο!"], ["Wi-Fi", wifi], ["a contact", card]]) {
  const back = roundTrip(payload);
  check(`${name} decodes to exactly what went in`, back === payload, String(back));
}
check("at the highest error correction too", roundTrip("https://ionexa.gr", "H") === "https://ionexa.gr");
check("a dark-blue code on cream decodes", roundTrip("https://ionexa.gr", "M", "#1e3a8a", "#fff8e7") === "https://ionexa.gr");

console.log("\n== 3. the warnings ==");
check(`near-black on white is high contrast (${Q.contrastRatio("#111111", "#ffffff").toFixed(1)})`, Q.contrastRatio("#111111", "#ffffff") > 15);
check(`grey on white is flagged (${Q.contrastRatio("#bbbbbb", "#ffffff").toFixed(1)} < 4)`, Q.contrastRatio("#bbbbbb", "#ffffff") < 4);
check("light on dark is called inverted, dark on light is not", Q.isInverted("#ffffff", "#000000") && !Q.isInverted("#111111", "#ffffff"));
const page = code(read("src/components/images/qr-maker.tsx"));
check("the page warns below a ratio of 4", /\{ratio < 4 \? <p[^>]*>\{t\("lowContrast"\)\}/.test(page));
check("the page refuses a payload past the level's capacity, before making anything", /const tooLong = bytes > QR_CAPACITY\[level\];/.test(page) && /if \(!payload \|\| tooLong\) \{\s*setSvg\(""\);/.test(page));
check("the capacities are the standard's, version 40 bytes", Q.QR_CAPACITY.L === 2953 && Q.QR_CAPACITY.M === 2331 && Q.QR_CAPACITY.Q === 1663 && Q.QR_CAPACITY.H === 1273);
check("a QR is made on the device: nothing in the maker calls fetch", !/fetch\(/.test(page) && !/fetch\(/.test(code(read("src/lib/images/qr.ts"))));
const shell = code(read("src/components/images/image-shell.tsx"));
check("in Image, words for a QR open the maker and reach no model", /if \(kind === "qr"\) \{[\s\S]{0,200}setQrText\(text\);\s*setOpen\("qr"\);[\s\S]{0,80}return;\s*\}/.test(shell));

console.log(`\nALL ${failed ? "DONE" : "PASS"}: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
