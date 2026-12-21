#!/usr/bin/env node
/*
 * WHAT A VIDEO SHOWS, FROM ITS FRAMES (2026-12-21, the owner's list of
 * 510, number 366, which waited for a video model's key). The frames are
 * taken on the device; a model that can see reads them through the key
 * the app already runs on. These checks run the pure half on real inputs
 * and hold the route to the pipeline every paid maker keeps.
 *
 * Run: node scripts/tests/video-watch.test.mjs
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
const W = await loadTs("src/lib/editing/watch.ts");

console.log("== 1. which frames ==");
const t8 = W.frameTimes(8);
check(`an 8-second video gives a frame a second, in the middle of each (${t8.join(",")})`, t8.join(",") === "0.5,1.5,2.5,3.5,4.5,5.5,6.5,7.5");
const t600 = W.frameTimes(600);
check("a long video gives twelve, spread over all of it", t600.length === 12 && t600[0] > 0 && t600[11] < 600 && t600[11] > 550);
check("no frame from a video with no length", W.frameTimes(0).length === 0 && W.frameTimes(NaN).length === 0);

console.log("\n== 2. what the route accepts as a frame ==");
const jpeg = "/9j/4AAQSkZJRgABAQ";
check("a JPEG at a time inside the video is a frame", W.readFrames([{ at: 1, data: jpeg }], 8)?.length === 1);
check("a PNG is not", W.readFrames([{ at: 1, data: "iVBORw0KGgo" }], 8) === null);
check("a frame past the end of the video is not", W.readFrames([{ at: 30, data: jpeg }], 8) === null);
check("more than twelve frames is not", W.readFrames(Array.from({ length: 13 }, (_, i) => ({ at: i / 2, data: jpeg })), 8) === null);
check("a frame too large to be one is not", W.readFrames([{ at: 1, data: "/9j/" + "A".repeat(W.MAX_FRAME_BASE64) }], 8) === null);
check("anything but base64 is not", W.readFrames([{ at: 1, data: "/9j/<script>" }], 8) === null);

console.log("\n== 3. what comes back ==");
const w = W.readWatch({ summary: "A test card.", moments: [{ at: 4.5, what: "counter at 4" }, { at: 40, what: "made up" }, { at: 0.5, what: "bars" }], onScreen: ["0:04"] }, 8);
check("a moment outside the video is dropped as made up", w.moments.length === 2 && !w.moments.some((m) => m.what === "made up"));
check("moments are in order", w.moments[0].at === 0.5);
check("no summary, no answer", W.readWatch({ moments: [] }, 8) === null);
const text = W.watchText(w, { moments: "M:", onScreen: "S:", noSound: "NO SOUND" });
check("the turn gives each moment its time", text.includes("0:01 — bars") && text.includes("0:05 — counter at 4"));
check("the turn always says the sound was not heard", text.endsWith("NO SOUND"));

console.log("\n== 4. a question, not an edit ==");
check("«τι δείχνει το βίντεο;» is a question", W.isWatchAsk("τι δείχνει το βίντεο;"));
check("«ανάλυσέ το» is a question", W.isWatchAsk("ανάλυσέ το"));
check("«describe it» is a question", W.isWatchAsk("describe it"));
check("«4 κομμάτια» is an edit", !W.isWatchAsk("4 κομμάτια"));
check("«κάθετο για Shorts» is an edit", !W.isWatchAsk("κάθετο για Shorts"));

console.log("\n== 5. the route and the page ==");
const route = code(read("src/app/api/editing/watch/route.ts"));
const at = (s) => route.indexOf(s);
check("behind editing-tool, before the model", at('isFeatureOn("editing-tool", user)') > 0 && at('isFeatureOn("editing-tool", user)') < at("runCompletion("));
check("the frames are checked before anything else", /const frames = duration \? readFrames\(body\.frames, duration\) : null;\s*if \(!frames\) return/.test(route));
check("the request says it needs a model that can see", /requires: \["tool_calling", "vision"\]/.test(route));
check("each frame goes with its second", /text: `Frame at \$\{f\.at\.toFixed\(1\)\} s/.test(route));
check("held before the model, charged after", at('reserveCredits(user.id, estimate.reserveCredits, "video_watch"') > 0 && at("reserveCredits(") < at("runCompletion(") && at("runCompletion(") < at("settleReservation("));
check("the answer is read before it is sent", route.lastIndexOf("readWatch(") > at("runCompletion(") && route.lastIndexOf("readWatch(") < at("settleReservation("));
const frames = code(read("src/lib/editing/frames.ts"));
check("only JPEG frames leave the device, at most 768 pixels", /toDataURL\("image\/jpeg", 0\.7\)/.test(frames) && /WATCH_FRAME_EDGE \/ Math\.max\(video\.videoWidth, video\.videoHeight\)/.test(frames) && W.WATCH_FRAME_EDGE === 768);
const shell = code(read("src/components/editing/editing-shell.tsx"));
check("a question goes to watch() before the edit words", shell.indexOf("if (isWatchAsk(text)) return void watch(text);") > 0 && shell.indexOf("if (isWatchAsk(text))") < shell.indexOf("clipsRef.current?.applyWords(text)"));

console.log(`\n${failed ? "FAILURES" : "ALL PASS"}: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
