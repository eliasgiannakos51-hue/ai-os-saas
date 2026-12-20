// VIDEO WITHOUT A VIDEO PROVIDER (2026-12-19, the owner's list of 510).
// The storyboard checker and the motion (where every element is, when)
// run here; the drawing and recording need a browser and were run in
// headless Chrome on 2026-12-19 (a 3.5 s storyboard with an SVG and music
// recorded to a 920 KB MP4). The wiring is read with comments stripped.
//
// Run: node scripts/tests/video-tool.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
};
const code = (p) => stripComments(readFileSync(p, "utf8"));
const LOCALES = ["en", "el", "es", "fr", "de", "it", "pt", "zh", "ja", "ar"];
const V = await loadTs("src/lib/video/storyboard.ts");

console.log("== 1. a storyboard is re-read, never trusted ==");
{
  const b = V.readStoryboard({
    title: "Ad", reply: "ok",
    scenes: [
      { seconds: 99, background: "red", background2: "#00FF00", elements: [
        { kind: "text", text: "Hello <b>", size: 99, colour: "javascript:", x: 500, enter: "explode" },
        { kind: "svg", svg: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' },
        { kind: "svg", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>', w: 500 },
        { kind: "photo", photo: 3 },
        { kind: "text", text: "   " },
      ] },
    ],
  }, 2);
  const s = b.scenes[0];
  ok("a scene is at most 15 seconds", s.seconds === 15);
  ok("a colour that is not #rrggbb falls back; a good one is kept", s.background === "#111111" && s.background2 === "#00ff00");
  ok("text is clamped and has no markup", s.elements[0].size === 20 && s.elements[0].x === 100 && s.elements[0].colour === "#ffffff" && !/[<>]/.test(s.elements[0].text) && s.elements[0].enter === "fade");
  ok("an SVG with a script is dropped, a plain one kept", s.elements.filter((e) => e.kind === "svg").length === 1 && s.elements.find((e) => e.kind === "svg").w === 100);
  ok("a photo the person did not give is dropped", !s.elements.some((e) => e.kind === "photo"));
  ok("empty text is dropped", s.elements.length === 2);
  ok("nothing drawable is no storyboard", V.readStoryboard({ scenes: [] }) === null && V.readStoryboard(null) === null);
  const long = V.readStoryboard({ scenes: Array.from({ length: 30 }, () => ({ seconds: 15, background: "#000000", elements: [] })) });
  ok(`at most ${V.MAX_SCENES} scenes and ${V.MAX_VIDEO_SECONDS} seconds`, long.scenes.length <= V.MAX_SCENES && V.boardSeconds(long) <= V.MAX_VIDEO_SECONDS);
  const withMusic = V.readStoryboard({ scenes: [{ seconds: 2, background: "#000000", elements: [] }], music: { bpm: 90, tracks: [{ instrument: "piano", notes: [{ at: 0, len: 1, midi: 60 }] }] } });
  ok("music is read by the Audio tool's own checker", withMusic.music?.kind === "music" && withMusic.music.tracks[0].instrument === "piano");
  const photo = V.readStoryboard({ scenes: [{ seconds: 3, background: "#000000", elements: [{ kind: "photo", photo: 1, move: "left" }] }] }, 2);
  ok("a photo the person did give is kept", photo.scenes[0].elements[0].photo === 1);
}

console.log("== 2. the motion ==");
{
  const b = V.readStoryboard({ scenes: [{ seconds: 2, background: "#000000", elements: [] }, { seconds: 3, background: "#ffffff", elements: [] }] });
  ok("the right scene at the right time", V.sceneAt(b, 0.5).index === 0 && V.sceneAt(b, 2.5).index === 1 && Math.abs(V.sceneAt(b, 2.5).local - 0.5) < 1e-9);
  ok("past the end is the last scene", V.sceneAt(b, 99).index === 1);
  const text = { kind: "text", text: "Hello world", size: 6, weight: "bold", colour: "#ffffff", x: 50, y: 50, align: "center", enter: "rise", at: 1 };
  ok("before its moment an element is not seen", V.elementState(text, 0.5, 4).opacity === 0);
  ok("rising: lower and faint at first, in place after", (() => { const a = V.elementState(text, 1.05, 4); const z = V.elementState(text, 2, 4); return a.dy > 0 && a.opacity < 0.5 && z.dy === 0 && z.opacity === 1; })());
  ok("every element fades out at the scene's end", V.elementState(text, 3.95, 4).opacity < 0.2);
  const typed = { ...text, enter: "type", at: 0 };
  ok("typed text appears letter by letter", V.elementState(typed, 0.2, 4).chars > 0 && V.elementState(typed, 0.2, 4).chars < typed.text.length && V.elementState(typed, 3, 4).chars === typed.text.length);
  const ph = { kind: "photo", photo: 0, move: "in", at: 0 };
  ok("a photo's camera moves in over the scene", V.elementState(ph, 3, 4).scale > V.elementState(ph, 0.5, 4).scale);
}

console.log("== 3. the route ==");
{
  const route = code("src/app/api/video/compose/route.ts");
  const at = (s) => route.indexOf(s);
  ok("the switch is asked", /isFeatureOn\("video-tool", user\)/.test(route));
  ok("the hold before the model, the charge after", at('reserveCredits(user.id, estimate.reserveCredits, "video_compose"') > 0 && at("reserveCredits(") < at("runCompletion(") && at("runCompletion(") < at("settleReservation("));
  ok("what comes back is read by readStoryboard against the photos given", /const storyboard = readStoryboard\(outcome\.toolCalls\.find\(\(c\) => c\.name === STORYBOARD_TOOL\.name\)\?\.input, photos\);/.test(route) && /if \(!storyboard\) return NextResponse\.json\(\{ ok: false, code: "unusable"/.test(route));
  ok("only the NUMBER of photos reaches the server", /const photos = Math\.max\(0, Math\.min\(MAX_PHOTOS, Math\.floor\(Number\(body\.photos\) \|\| 0\)\)\);/.test(route));
  ok("a failed call releases the hold", /if \(!outcome\.ok\) \{\s*await releaseReservation\(user\.id, reservationId\);/.test(route));
}

console.log("== 4. the screen ==");
{
  const shell = code("src/components/video/video-shell.tsx");
  const page = code("src/app/dashboard/video-studio/page.tsx");
  const render = code("src/lib/video/render.ts");
  // A hidden tab stops drawing (2026-12-20, measured in Chrome: 6 s of wall
  // time with 2 hidden gave a 4.0 s, 120-frame video): the recorder, the
  // music and the clock pause with the tab instead of recording a freeze.
  ok("a hidden tab pauses the recorder and the music", /if \(recorder\.state === "recording"\) recorder\.pause\(\);\s*void audioCtx\?\.suspend\(\);/.test(render));
  ok("...and the clock skips the hidden time when it comes back", /start \+= performance\.now\(\) - hiddenAt;/.test(render) && /if \(hiddenAt !== null\) return void requestAnimationFrame\(tick\);/.test(render));
  ok("the page draws the tool only for whoever the switch is open to", /if \(await isFeatureOn\("video-tool", user\)\) \{[\s\S]*?<VideoShell \/>/.test(page));
  ok("the tile follows the same switch", /name: "video", group: "make", href: "\/dashboard\/video-studio", ready: true, switch: "video-tool"/.test(readFileSync("src/lib/nav/all-tools.ts", "utf8")));
  ok("the photos stay on the device: only their count is sent", /photos: photos\.length/.test(shell) && /createImageBitmap\(f\)/.test(shell));
  ok("the preview and the file are the same drawing", /drawFrame\(ctx, board, clockRef\.current, assets, w, h\)/.test(shell) && /drawFrame\(ctx, board, t, assets, w, h\)/.test(render));
  ok("the music the file carries is the Audio synthesiser's", /const channels = await renderScore\(board\.music\);/.test(render) && /dest\.stream\.getAudioTracks\(\)\.forEach\(\(track\) => stream\.addTrack\(track\)\)/.test(render));
  ok("MP4 where the browser offers it, else WebM", render.indexOf('"video/mp4') >= 0 && render.indexOf('"video/mp4') < render.indexOf('"video/webm'));
  ok("the next message changes the same storyboard", /storyboard: board/.test(shell));
  ok("the price is shown before a paid press", /<CostEstimateHint credits=\{estimate\.estimatedCredits\} \/>/.test(shell));
  const messages = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8"))]));
  ok("every label in every language", LOCALES.every((l) => { const v = messages[l].dashboard.video; return v && v.record?.make && v.aspect?.tall && /\{percent\}/.test(v.record?.working ?? "") && v.note; }));
}

console.log(failures.length ? `\nFAILURES: ${pass} passed, ${failures.length} failed` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length === 0 ? 0 : 1);
