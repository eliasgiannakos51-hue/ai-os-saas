// A VIDEO CUT INTO CLIPS ON THE DEVICE (2026-12-19, the owner's list of
// 510: 140, 283, 136, 139). The clip arithmetic and the words in the field
// run here; the recorder ran in headless Chrome on 2026-12-19 (a 1.5 s
// clip of a 4 s test video, made vertical with a caption, came back as a
// 1080×1920 MP4). The wiring is read with comments stripped.
//
// Run: node scripts/tests/clip-editor.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
};
const C = await loadTs("src/lib/editing/clips.ts");

console.log("== 1. times ==");
ok("seconds, m:ss and h:mm:ss", C.parseTime("65") === 65 && C.parseTime("1:05") === 65 && C.parseTime("1:02:03") === 3723 && C.parseTime("2.5s") === 2.5);
ok("not a time is null", C.parseTime("soon") === null && C.parseTime("1:5:5:5") === null);
ok("formatted back", C.formatTime(65) === "1:05" && C.formatTime(3723) === "1:02:03");

console.log("== 2. clips ==");
ok("a clip is kept inside the video", JSON.stringify(C.clampClip({ start: 50, end: 200 }, 120)) === JSON.stringify({ start: 50, end: 120 }));
ok("start and end the wrong way round are put right", C.clampClip({ start: 30, end: 10 }, 60).start === 10);
ok("a part under a second is no clip", C.clampClip({ start: 5, end: 5.5 }, 60) === null);
const four = C.equalParts(100, 4);
ok("equal parts cover the whole video", four.length === 4 && four[0].start === 0 && four[3].end === 100 && four[1].start === four[0].end);
ok(`at most ${C.MAX_CLIPS} clips`, C.equalParts(1000, 99).length === C.MAX_CLIPS && C.partsOf(10000, 10).length === C.MAX_CLIPS);
const sixty = C.partsOf(150, 60);
ok("parts of at most 60 s, the last one shorter", sixty.length === 3 && sixty[2].end === 150 && sixty[2].end - sixty[2].start === 30);

console.log("== 3. words, free ==");
const w = (s) => C.editFromWords(s, 300);
ok("«0:30-1:10» is a cut", JSON.stringify(w("κόψε 0:30-1:10")) === JSON.stringify({ kind: "cut", clip: { start: 30, end: 70 } }));
ok("«4 κομμάτια», «4 parts»", w("χώρισέ το σε 4 κομμάτια").clips.length === 4 && w("4 parts").clips.length === 4);
ok("«ανά 60 δευτερόλεπτα», «every 60 seconds»", w("ανά 60 δευτερόλεπτα").clips.length === 5 && w("every 60 seconds").clips.length === 5);
ok("«κάθετο για Shorts» is vertical; «οριζόντιο» is not", w("κάθετο για Shorts").on === true && w("οριζόντιο").on === false);
ok("looks", w("ασπρόμαυρο").filter === "bw" && w("πιο ζωντανά χρώματα").filter === "vivid");
ok("«λεζάντα: …» keeps the words as written", w("λεζάντα: Καλώς ήρθατε!").text === "Καλώς ήρθατε!");
ok("something it does not know is unknown", w("βάλε έναν δεινόσαυρο") === null);

console.log("== 4. the 9:16 cut ==");
const v = C.cropFor(1920, 1080, true);
ok("a landscape video is cut to its centre for 9:16", Math.abs(v.sw / v.sh - 9 / 16) < 1e-9 && v.sh === 1080 && Math.abs(v.sx - (1920 - v.sw) / 2) < 1e-9 && v.outW === 1080 && v.outH === 1920);
const l = C.cropFor(3840, 2160, false);
ok("a landscape clip keeps the whole picture, at most 1920 wide, even sizes", l.sx === 0 && l.outW === 1920 && l.outH === 1080);

console.log("== 5. the device, not the network ==");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const rec = code("src/lib/editing/record.ts");
const editor = code("src/components/editing/clip-editor.tsx");
const shell = code("src/components/editing/editing-shell.tsx");
ok("recorded from its own element, so the preview keeps its sound", /const video = document\.createElement\("video"\);/.test(rec) && /createMediaElementSource\(video\)/.test(rec));
ok("the clip stops at its end", /video\.currentTime >= clip\.end\) return resolve\(\)/.test(rec));
// Two requests in the shell: «τι δείχνει» (2026-12-21), a few frames to api/editing/watch, asked for in words; and, for a
// video or film sent here from its own tool (2027-01-03), a GET of it, which sends nothing. A clip never leaves.
ok("a clip is never uploaded; the shell sends only the frames for «τι δείχνει»", !/fetch\(/.test(rec) && !/fetch\(/.test(editor) && (shell.match(/fetch\(/g) ?? []).length === 2 && /fetch\("\/api\/editing\/watch"/.test(shell) && /fetch\(`\/api\/footage\/\$\{encodeURIComponent\(id\)\}`\)\.then/.test(shell));
ok("a video is attached with the field's «+»", /attach=\{\{\s*accept: "video\/\*,audio\/\*"/.test(shell));
ok("a change to the look or the clips throws away files made the old way", (editor.match(/setMade\(\{\}\)/g) ?? []).length >= 5);

console.log(failures.length ? `\nFAILURES: ${pass} passed, ${failures.length} failed` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length === 0 ? 0 : 1);
