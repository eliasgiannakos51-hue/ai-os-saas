#!/usr/bin/env node
/*
 * AVATARS WITHOUT AN AVATAR PROVIDER (2026-12-23).
 *
 * The promise: the presenter's mouth follows the real sound, a soft voice
 * and a loud one alike; the video holds that sound, not a silent picture;
 * the device's own voice, which cannot be put in a file, is called a
 * preview on the screen; the studio voice goes through the route that
 * already charges for reading aloud, and a missing key says so plainly.
 * The pure half is run on real samples; the screen is held to the lines
 * that keep those promises.
 *
 * Run: node scripts/tests/avatars.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`);
  }
}
const read = (p) => readFileSync(p, "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const P = await loadTs("src/lib/avatars/presenter.ts");

console.log("== 1. the mouth follows the sound ==");
const SR = 24000;
// Two seconds: speech for the first second, silence for the second.
const speech = new Float32Array(SR * 2);
for (let i = 0; i < SR; i++) speech[i] = 0.5 * Math.sin((2 * Math.PI * 180 * i) / SR) * (0.6 + 0.4 * Math.sin((2 * Math.PI * 4 * i) / SR));
for (let i = SR; i < SR * 2; i++) speech[i] = 0.002 * Math.sin(i); // room noise
const levels = P.levelsFromSamples(speech, SR, 30);
check(`one value per video frame (${levels.length} for 2 s at 30 fps)`, levels.length === 60);
const talking = levels.slice(3, 28), quiet = levels.slice(36);
check("while the voice speaks the mouth opens", talking.filter((v) => v > 0.3).length > 15, talking.map((v) => v.toFixed(2)).join(" "));
check("in the room noise after it the mouth is shut", quiet.every((v) => v === 0), quiet.map((v) => v.toFixed(2)).join(" "));
check("every value is between shut (0) and fully open (1)", levels.every((v) => v >= 0 && v <= 1));
const soft = P.levelsFromSamples(speech.map((v) => v * 0.08), SR, 30);
check("a soft voice opens the mouth as wide as a loud one", soft.every((v, i) => Math.abs(v - levels[i]) < 1e-6));
check("silence keeps the mouth shut", P.levelsFromSamples(new Float32Array(SR), SR, 30).every((v) => v === 0));
const stereo = P.mono([new Float32Array([1, 1, 0]), new Float32Array([0, 1, 0])]);
check("two channels become one, averaged", stereo[0] === 0.5 && stereo[1] === 1 && stereo[2] === 0);

console.log("\n== 2. blinking, captions, the file type ==");
const blinks = Array.from({ length: 300 * 30 }, (_, i) => P.blinkAt(i / 30));
check("the eyes are open most of the time", blinks.filter((b) => b > 0).length / blinks.length < 0.1);
let gaps = 0, last = -1, longest = 0;
blinks.forEach((b, i) => {
  if (b > 0.9) {
    if (last >= 0 && i - last > 10) { gaps++; longest = Math.max(longest, (i - last) / 30); }
    last = i;
  }
});
check(`they blink regularly, never more than six seconds apart (longest ${longest.toFixed(1)} s)`, gaps > 50 && longest <= 6);
check("the same moment blinks the same way every time", P.blinkAt(17.3) === P.blinkAt(17.3));
const text = "Καλώς ήρθατε στο κατάστημά μας σήμερα σας δείχνουμε τη νέα συλλογή μας για το καλοκαίρι";
const seen = [];
for (let s = 0; s < 6; s += 0.05) {
  const c = P.captionAt(text, s, 6);
  if (c && seen.at(-1) !== c) seen.push(c);
}
check("the captions show every word, in order", seen.join(" ") === text, seen.join(" | "));
check("each caption holds at most seven words", seen.every((c) => c.split(" ").length <= 7));
check("after the sound ends no caption is left on screen", P.captionAt(text, 6.5, 6) === "");
check("no words, no caption", P.captionAt("", 1, 6) === "");
check("MP4 where the browser can record it", P.recordingType(() => true).ext === "mp4");
check("WebM where it cannot", P.recordingType((m) => m.startsWith("video/webm")).ext === "webm");
check("nothing where it can record neither", P.recordingType(() => false) === null);

console.log("\n== 3. every presenter draws, in every format ==");
let calls = 0;
const ctx = new Proxy({}, {
  get(target, prop) {
    if (prop === "measureText") return () => ({ width: 200 });
    if (prop === "createLinearGradient") return () => ({ addColorStop() {} });
    if (prop in target) return target[prop];
    return () => { calls++; };
  },
  set(target, prop, value) { target[prop] = value; return true; },
});
let threw = "";
for (const aspect of P.ASPECT_KEYS)
  for (const look of P.LOOKS)
    for (const mouth of [0, 0.5, 1])
      try {
        const s = P.ASPECTS[aspect];
        P.drawPresenter(ctx, s.w, s.h, look, P.BACKDROPS[0], { mouth, blink: 0.5, seconds: 1, caption: mouth ? "Γεια" : "" });
      } catch (e) {
        threw = `${aspect} ${look.hairStyle} ${mouth}: ${e.message}`;
      }
check(`${P.LOOKS.length} presenters × ${P.ASPECT_KEYS.length} formats × shut/half/open, all drawn`, !threw && calls > 1000, threw);
check("four presenters, each with a different hair style", new Set(P.LOOKS.map((l) => l.hairStyle)).size === 4 && P.LOOKS.length === 4);
const lib = code(read("src/lib/avatars/presenter.ts"));
const fall = lib.indexOf("ctx.roundRect(cx - u * 1.7, headY - u * 1.2");
check("hair that falls behind is drawn, and before the shirt and neck, so it cannot cover them", fall > -1 && fall < lib.indexOf("ctx.fillStyle = look.shirt;"));
check("the longest video is three minutes", P.MAX_SECONDS === 180);

console.log("\n== 4. the screen keeps the promises ==");
const shell = code(read("src/components/avatars/avatars-shell.tsx"));
check("the video carries the sound: the audio track goes into the recording", /\.\.\.dest\.stream\.getAudioTracks\(\)/.test(shell) && /src\.connect\(dest\)/.test(shell));
check("...together with the canvas, at the video's frame rate", /c\.captureStream\(FPS\)\.getVideoTracks\(\)/.test(shell));
check("the mouth in the video is read from the sound's own levels", /const mouth = sound\.levels\[/.test(shell));
check("the device voice is called a preview before it speaks", /say\("tool", t\("previewOnly"\)\);[\s\S]{0,200}preview\(said\)/.test(shell));
check("the studio voice goes through the route that charges for reading aloud", /fetch\("\/api\/voice\/speak"/.test(shell));
check("a missing studio key says so, and says what to do instead", /data\.code === "not_configured" \? t\("errors\.studioKey"\)/.test(shell));
check("a sound longer than the limit is refused, not cut silently", /if \(buffer\.duration > MAX_SECONDS\)/.test(shell));
check("the microphone stops by itself at the limit", /setTimeout\(\(\) => rec\.state === "recording" && rec\.stop\(\), MAX_SECONDS \* 1000\)/.test(shell));
check("the screen says it is a drawn presenter, made on the device", /t\("honest"\)/.test(shell));
const el = JSON.parse(read("messages/el.json")).dashboard.avatars;
check("...and the Greek says it in words: not a real face, uploaded nowhere", /όχι αληθινό πρόσωπο/.test(el.honest) && /δεν ανεβαίνει πουθενά/.test(el.honest));

console.log("\n== 5. the tile, the page, the switch ==");
const tiles = read("src/lib/nav/all-tools.ts");
check("Avatars is ready, behind its switch", /\{ name: "avatars", group: "make", href: "\/dashboard\/avatars", ready: true, switch: "avatars-tool" \}/.test(tiles));
const page = code(read("src/app/dashboard/avatars/page.tsx"));
check("the page draws the tool only behind avatars-tool, «soon» otherwise", /isFeatureOn\("avatars-tool", user\)/.test(page) && /<AvatarsShell \/>/.test(page) && /ComingSoonShell/.test(page));
const mig = read("supabase/migrations/20261225000000_user_canvases.sql");
check("the switch is opened by the migration, and its undo takes it back", /\('avatars-tool', 'everyone', now\(\), 'migration 20261225000000'\)/.test(mig) && /delete from public\.feature_flags where key = 'avatars-tool';/.test(mig));
const catalog = read("src/lib/billing/feature-catalog.ts");
check("the catalog no longer calls it Coming Soon", !/Coming Soon \(src\/lib\/nav\/all-tools\.ts, ready: false\): needs an avatar provider/.test(catalog));

console.log(`\n${failed ? "FAILURES" : "ALL PASS"}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
