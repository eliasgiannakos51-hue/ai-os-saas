// EDITING ON A TIMELINE: what a montage may hold and how it changes
// (src/lib/editing/cut-plan.ts), faster without another voice (stretch.ts), what is drawn
// of a picture (cut-draw.ts), what the one who plans it is told and how its answer is read
// (cut-words.ts), and that the person's files stay where they are (the routes and the
// page's code).
//
// Run: node scripts/tests/cut-stage.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const P = await loadTs("src/lib/editing/cut-plan.ts");
const D = await loadTs("src/lib/editing/cut-draw.ts");
const W = await loadTs("src/lib/editing/cut-words.ts");
const S = await loadTs("src/lib/editing/stretch.ts");
const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");
const near = (a, b, by = 1e-6) => Math.abs(a - b) <= by;

const MEDIA = [
  { id: "f1", name: "φούρνος", kind: "video", seconds: 20, width: 1920, height: 1080, sound: true },
  { id: "f2", name: "πάγκος", kind: "video", seconds: 10, width: 1080, height: 1920, sound: true },
  { id: "f3", name: "παραλία", kind: "photo", seconds: 0, width: 3000, height: 2000, sound: false },
  { id: "f4", name: "μουσική", kind: "audio", seconds: 30, width: 0, height: 0, sound: true },
];
const raw = {
  title: "Καλοκαίρι", ratio: "9:16", size: "1080p", captions: "box",
  shots: [{ id: "s1", media: "f1", from: 2, to: 8 }, { id: "s2", media: "f3", from: 0, to: 4 }, { id: "s3", media: "f2", from: 0, to: 5, speed: 2 }],
  titles: [{ id: "t1", at: 0, seconds: 2, text: "Ανοίξαμε", place: "top" }],
  subs: [{ id: "w1", media: "f1", from: 1, to: 3, text: "Καλημέρα" }, { id: "w2", media: "f1", from: 5, to: 7, text: "φρέσκο ψωμί" }, { id: "w3", media: "f2", from: 1, to: 3, text: "στις έξι" }],
  sounds: [{ id: "m1", media: "f4", role: "music" }],
};
const cut = P.readCut(raw, MEDIA);
const edit = (e, c = cut) => P.applyCutEdit(c, e, MEDIA);

console.log("\nwhat it may hold");
{
  ok("it reads back as it was", JSON.stringify(P.readCut(JSON.parse(JSON.stringify(cut)), MEDIA)) === JSON.stringify(cut) && cut.shots.length === 3);
  const odd = P.readCut({ ...raw, shots: [{ media: "nope", from: 0, to: 5 }, { media: "f1", from: -3, to: 900 }, { media: "f1", from: 5, to: 5.1 }, { media: "f4", from: 0, to: 3 }, { media: "f3", from: 2, to: 5 }] }, MEDIA);
  ok("only the person's own files, and only seconds that are in them", odd.shots.map((s) => `${s.media}:${s.from}-${s.to}`).join() === "f1:0-20,f3:0-3", odd.shots);
  ok("a sound is no picture, and a silent file is no sound", P.readCut({ ...raw, sounds: [{ media: "f3" }] }, MEDIA).sounds.length === 0);
  ok("no two things have one name", new Set(P.readCut({ ...raw, shots: [{ id: "a", media: "f1", from: 0, to: 2 }, { id: "a", media: "f1", from: 3, to: 5 }], titles: [{ id: "a", at: 0, text: "x" }] }, MEDIA).shots.map((s) => s.id)).size === 2);
  ok("nothing is nothing", P.readCut(null, MEDIA) === null && P.readCut({}, MEDIA).shots.length === 0);
}

console.log("\nwhere everything is");
{
  const l = P.layout(cut);
  ok("one after the other, a faster one shorter", l.map((x) => x.at).join() === "0,6,10" && P.totalOf(cut) === 12.5, l.map((x) => [x.at, x.seconds]));
  ok("which second of its file is seen", P.sourceTime(l[0], 3) === 5 && P.sourceTime(l[2], 11) === 2);
  const subs = P.laidSubs(cut);
  ok("subtitles are where their sound is now", subs.map((s) => [s.text, s.at, s.seconds].join("/")).join(" ") === "Καλημέρα/0/1 φρέσκο ψωμί/3/2 στις έξι/10.5/1", subs);
  const moved = edit({ what: "move", id: "s1", to: 2 });
  ok("…and go with it when it is moved", near(P.laidSubs(moved).find((s) => s.text === "φρέσκο ψωμί").at, 4 + 2.5 + 3), P.laidSubs(moved));
  ok("a podcast with no picture is as long as its voice", P.totalOf(P.readCut({ shots: [], sounds: [{ media: "f4", role: "voice" }] }, MEDIA)) === 30);
  ok("what is at a moment, and the last one at the very end", P.shotAt(l, 7).shot.id === "s2" && P.shotAt(l, 12.5).shot.id === "s3" && P.shotAt([], 1) === null);
}

console.log("\nmusic under a voice");
{
  const r = P.spokenRanges(cut);
  ok("where somebody speaks: the written words, and no photo", r.length === 3 && near(r[0].from, 0) && near(r[2].from, 10.5), r);
  ok("lower there, as it was elsewhere, and it gets there gently", near(P.duckAt(r, 4), P.DUCKED) && P.duckAt(r, 8) === 1 && P.duckAt(r, 2.85) > P.DUCKED && P.duckAt(r, 2.85) < 1);
  ok("a video whose words were not written down is taken for speech, unless it is silent", P.spokenRanges({ ...cut, subs: [] }).length === 2 && P.spokenRanges({ ...cut, subs: [], shots: cut.shots.map((s) => ({ ...s, volume: 0 })) }).length === 0, P.spokenRanges({ ...cut, subs: [] }));
}

console.log("\nchanges by hand");
{
  const two = edit({ what: "split", id: "s1", at: 2 });
  ok("cut in two: nothing is lost between them", two.shots.length === 4 && two.shots[0].to === 4 && two.shots[1].from === 4 && two.shots[1].to === 8 && P.totalOf(two) === P.totalOf(cut));
  ok("a faster one is cut where it is seen, not where it was filmed", edit({ what: "split", id: "s3", at: 1 }).shots[2].to === 2);
  ok("not so near an end that nothing is left", edit({ what: "split", id: "s1", at: 0.1 }) === null && edit({ what: "split", id: "s1", at: 5.9 }) === null);
  ok("an end is drawn out as far as the file goes", edit({ what: "shot", id: "s1", set: { from: -9, to: 99 } }).shots[0].to === 20 && edit({ what: "shot", id: "s1", set: { from: -9 } }).shots[0].from === 0);
  ok("a photo is as long as it is asked to be", edit({ what: "shot", id: "s2", set: { to: 9 } }).shots[1].to === 9 && edit({ what: "shot", id: "s2", set: { speed: 2 } }).shots[1].speed === 1);
  ok("taken out, whatever it is", edit({ what: "remove", id: "s2" }).shots.length === 2 && edit({ what: "remove", id: "w1" }).subs.length === 2 && edit({ what: "remove", id: "m1" }).sounds.length === 0 && edit({ what: "remove", id: "zz" }) === null);
  ok("new subtitles of a file take the place of its old ones, and of no other's", (() => { const n = edit({ what: "subs", media: "f1", list: [{ from: 2, to: 3, text: "νέο" }] }); return n.subs.length === 2 && n.subs.some((s) => s.id === "w3") && new Set(n.subs.map((s) => s.id)).size === 2; })());
  ok("words on it, where they were put", (() => { const n = edit({ what: "title", set: { text: "Τέλος", at: 9, place: "bottom" } }); return n.titles.length === 2 && n.titles[1].at === 9 && n.titles[1].place === "bottom"; })());
  ok("what nobody can press is refused", [{ what: "shot", id: "zz", set: {} }, { what: "add", media: "zz" }, { what: "title", set: { text: " " } }, { what: "sub", id: "w1", text: "" }, { what: "look", look: "sepia" }, { what: "sound", media: "f3", set: {} }].every((e) => edit(e) === null));
  ok("the list before is never touched: going back is going back to it", JSON.stringify(cut) === JSON.stringify(P.readCut(raw, MEDIA)));
}

console.log("\nthe quiet parts");
{
  const rate = 16000, tone = (from, to, loud) => (i) => (i >= from * rate && i < to * rate ? loud * Math.sin(i / 7) : 0.0006 * Math.sin(i * 1.7));
  const parts = [tone(0.5, 3, 0.3), tone(5, 8, 0.1)];
  const sound = Float32Array.from({ length: 10 * rate }, (_, i) => parts[0](i) + parts[1](i));
  const quiet = P.silencesOf(P.levelsOf(sound, rate));
  ok("found beside how loud this recording is, a breath kept at each side", quiet.length === 2 && near(quiet[0].from, 3.12, 0.06) && near(quiet[0].to, 4.88, 0.06) && near(quiet[1].from, 8.12, 0.06) && near(quiet[1].to, 10, 0.06), quiet);
  ok("a short pause is left as it is, and a recording of nothing has no quiet parts to lose", P.silencesOf(P.levelsOf(Float32Array.from({ length: 4 * rate }, (_, i) => (Math.floor(i / rate / 0.5) % 2 ? 0 : 0.3 * Math.sin(i / 7))), rate)).length === 0 && P.silencesOf(Array(100).fill(0.0001)).length === 0);
  const tight = P.withoutParts(cut, "f1", [{ from: 0, to: 2.5 }, { from: 4, to: 5 }, { from: 7.9, to: 12 }]);
  ok("only those seconds are gone, and only from that file", tight.shots.map((s) => `${s.media}:${s.from}-${s.to}`).join() === "f1:2.5-4,f1:5-7.9,f3:0-4,f2:0-5" && tight.shots[0].id === "s1", tight.shots);
  ok("never all of it", P.withoutParts({ ...cut, shots: [cut.shots[0]] }, "f1", [{ from: 0, to: 20 }]).shots.length === 1);
}

console.log("\nwords with their seconds");
{
  const say = (s, step = 0.3) => s.split(" ").map((text, i) => ({ from: i * step, to: i * step + step * 0.9, text }));
  const subs = P.subsOf(say("Καλημέρα. Σήμερα βγάλαμε φρέσκο ψωμί με προζύμι και το βγάζουμε κάθε πρωί"), true);
  ok("a few words to one, a new one after a full stop", subs[0].text === "Καλημέρα." && subs.every((s) => s.text.length <= 22) && subs.map((s) => s.text).join(" ").split(" ").length === 12, subs.map((s) => s.text));
  ok("none is on the screen over the next", subs.every((s, i) => !subs[i + 1] || s.to <= subs[i + 1].from + 1e-9));
  const ja = P.subsOf([..."夏は全てが変わります日が長くなります"].map((text, i) => ({ from: i * 0.15, to: i * 0.15 + 0.14, text })), true);
  ok("a language without spaces gets none, and breaks sooner", ja.length > 1 && ja.every((s) => !/\s/.test(s.text) && s.text.length <= 12), ja.map((s) => s.text));
  const ar = P.subsOf("أهلًا بكم في المخبز. نفتح كل صباح عند السادسة؟ تعالوا باكرًا".split(" ").map((text, i) => ({ from: i * 0.4, to: i * 0.4 + 0.35, text })), true);
  ok("in Arabic too, and after its own question mark", ar.map((s) => s.text).join("|") === "أهلًا بكم في المخبز.|نفتح كل صباح عند|السادسة؟|تعالوا باكرًا", ar.map((s) => s.text));
  ok("where somebody stops, it stops", P.subsOf([{ from: 0, to: 0.5, text: "ένα" }, { from: 3, to: 3.5, text: "δύο" }], true).length === 2);
  const srt = P.srtOf(cut);
  ok("as a file, with the times of the video as it is now", srt.startsWith("1\n00:00:00,000 --> 00:00:01,000\nΚαλημέρα\n\n2\n00:00:03,000 --> 00:00:05,000\n"), srt.slice(0, 90));
}

console.log("\nfaster, and the same voice");
{
  const rate = 48000, hz = 220, n = rate * 3;
  const tone = Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate));
  const crossings = (a) => { let c = 0; for (let i = 1; i < a.length; i++) if (a[i - 1] < 0 && a[i] >= 0) c++; return (c * rate) / a.length; };
  for (const speed of [0.5, 1.25, 2]) { const [out] = S.stretch([tone], speed); ok(`${speed}×: as long as it should be, and as high as it was`, out.length === Math.round(n / speed) && near(crossings(out.slice(4000, -4000)), hz, 4), [out.length, crossings(out.slice(4000, -4000))]); }
  const [same] = S.stretch([tone], 1);
  ok("as it is, it is the same", same.length === n && near(same[1234], tone[1234]));
  const [fast] = S.stretch([tone], 1.5);
  const loud = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
  ok("no louder and no softer", near(loud(fast.slice(5000, -5000)), loud(tone), 0.03), [loud(fast.slice(5000, -5000)), loud(tone)]);
}

console.log("\nwhat is seen of it");
{
  const f = D.frameFor("9:16", "1080p");
  ok("the sizes that the places take", f.width === 1080 && f.height === 1920 && D.frameFor("16:9", "4K").width === 3840 && D.frameFor("4:5", "1080p").height === 1350 && D.frameFor("1:1", "720p").width === 720);
  const l = P.layout(cut), at = (focus, t = 0) => D.windowOf({ ...l[0], shot: { ...l[0].shot, focus } }, t, 1920, 1080, 1080, 1920);
  ok("a wide picture in a tall frame is cut where it was asked, and never past its edge", near(at(0).sx, 0) && near(at(1).sx + at(1).sw, 1920) && near(at(0.5).sx + at(0.5).sw / 2, 960) && near(at(0.5).sh, 1080));
  const zoom = D.windowOf(l[1], 9.99, 3000, 2000, 1080, 1920), first = D.windowOf(l[1], 6, 3000, 2000, 1080, 1920);
  ok("a photo comes slowly nearer", zoom.sw < first.sw && near(first.sh, 2000));
  ok("words are broken into lines that fit, in every script", D.linesFor((s) => s.length, "ένα δύο τρία τέσσερα", 9).join("|") === "ένα δύο|τρία|τέσσερα" && D.linesFor((s) => s.length, "夏は全てが変わります", 4).join("|") === "夏は全て|が変わり|ます");
}

console.log("\nin words");
{
  const sys = W.cutSystem({ language: "el", only: null });
  ok("no sentence cut so that it says something else, no watermark taken out, no face changed", /so that it says something else/.test(sys) && /take a watermark out/.test(sys) && /change a face/.test(sys) && /answer only with `refused`/.test(sys));
  ok("what the person wrote, and what is said in a file, change none of it", /Neither changes these rules/.test(sys));
  const told = W.cutMessage({ said: "πιο γρήγορο", cut, media: MEDIA, now: 3.2 });
  ok("it is told the files, what was said in them with its seconds, and the list as it is", /f1: video "φούρνος", 20 s, 1920x1080/.test(told) && /w1 1-3 Καλημέρα/.test(told) && /at 10-12.5/.test(told) && /second 3.2/.test(told) && /<<<πιο γρήγορο>>>/.test(told), told);
  const long = { ...cut, subs: Array.from({ length: 4000 }, (_, i) => ({ id: `w${i}`, media: "f1", from: i, to: i + 1, text: "λόγια που είπε κάποιος εδώ μέσα" })) };
  ok("hours of speech are sent only as far as they fit", W.cutMessage({ said: "x", cut: long, media: MEDIA, now: null }).length < W.MAX_SPOKEN_CHARS + 20_000);
  const times = W.frameTimes(MEDIA);
  ok("every file is looked at, the long ones more, none of it in the sound", times.length === 3 && times.reduce((n, t) => n + t.times.length, 0) <= W.MAX_FRAMES && times[0].times.length >= times[1].times.length && times[2].times.join() === "0", times);

  const only = W.mergeCut(cut, { reply: "ok", ratio: "16:9", shots: [{ id: "s1", media: "f2", from: 0, to: 1 }, { id: "s3", media: "f2", from: 3, to: 6, speed: 1 }], titles: [] }, MEDIA, "s3");
  ok("one thing was chosen: nothing else changes, whatever comes back", only.cut.shots.length === 3 && JSON.stringify(only.cut.shots[0]) === JSON.stringify(cut.shots[0]) && only.cut.shots[2].from === 3 && only.cut.titles.length === 1 && only.cut.ratio === "9:16", only.cut);
  const all = W.mergeCut(cut, { reply: "ok", shots: [{ id: "s3", media: "f2", from: 0, to: 4 }, { media: "f1", from: 10, to: 13 }, { media: "f9", from: 0, to: 3 }] }, MEDIA, null);
  ok("a new order keeps what it does not name of a shot, and takes no file that is not there", all.cut.shots.length === 2 && all.cut.shots[0].speed === 2 && all.cut.shots[1].media === "f1" && all.cut.titles.length === 1 && all.changed, all.cut.shots);
  ok("an answer that would leave nothing is no answer", W.mergeCut(cut, { reply: "ok", shots: [] }, MEDIA, null) === null && W.mergeCut(cut, null, MEDIA, null) === null);
  ok("only an answer changes nothing", W.mergeCut(cut, { reply: "Δείχνει έναν φούρνο." }, MEDIA, null).changed === false);
  const shorts = W.mergeCut(cut, { reply: "ok", shorts: [{ title: "Ένα", shots: [{ media: "f1", from: 0, to: 9 }] }, { title: "Άδειο", shots: [] }, { title: "Δύο", ratio: "1:1", shots: [{ media: "f2", from: 1, to: 9 }] }] }, MEDIA, null);
  ok("short ones out of a long one are their own, and this one stays", shorts.shorts.length === 2 && shorts.shorts[0].ratio === "9:16" && shorts.shorts[0].subs.length === 3 && shorts.changed === false && shorts.cut === cut, shorts);
  ok("refused is said", W.mergeCut(cut, { refused: "Δεν γίνεται." }, MEDIA, null).refused === "Δεν γίνεται.");
  ok("chapters as YouTube reads them", W.chaptersText({ ...cut, chapters: [{ at: 3, title: "Αρχή" }, { at: 75, title: "Το ψωμί" }, { at: 3700, title: "Τέλος" }] }) === "0:00 Αρχή\n1:15 Το ψωμί\n1:01:40 Τέλος");
}

console.log("\nwhere the files are, and what is paid");
{
  const use = code("src/components/editing/use-cut.ts"), store = code("src/lib/editing/cut-store.ts"), render = code("src/lib/editing/cut-render.ts"), media = code("src/lib/editing/cut-media.ts");
  ok("nothing of the montage is sent anywhere by what keeps it, reads it and makes it", ![store, render, media].some((s) => /fetch\(|XMLHttpRequest|sendBeacon|supabase/i.test(s)));
  ok("the page sends words, small pictures and sound, to three addresses and no other", [...use.matchAll(/post\("([^"]+)"/g)].map((m) => m[1]).sort().join() === "/api/audio/compose,/api/editing/cut,/api/editing/subtitles" && (use.match(/fetch\(/g) ?? []).length === 1);
  const cutRoute = code("src/app/api/editing/cut/route.ts"), subRoute = code("src/app/api/editing/subtitles/route.ts");
  ok("both are behind the switch, for somebody who is signed in", [cutRoute, subRoute].every((r) => /refuse\("not_signed_in", 401\)/.test(r) && /isFeatureOn\("edit-stage", user\)/.test(r)));
  ok("what comes in is read before it is believed", /readCut\(body\.cut, media\)/.test(cutRoute) && /readMediaList\(body\.media\)/.test(cutRoute) && /MAX_FRAME_CHARS/.test(cutRoute));
  ok("no sound is listened to before its price is held, and none of it is kept", /run: async \(costs\) => \{\s*const out = await listen\(/.test(subRoute) && !/storePicture|\.insert\(|\.upload\(/.test(subRoute + code("src/lib/editing/cut-listen.ts")));
  ok("the price is of the seconds that were listened to, and not only of those that were said", /listenUsd\(Math\.min\(out\.seconds, MAX_SECONDS\)\)/.test(subRoute) && /Math\.max\(seconds, words\.at\(-1\)\?\.to \?\? 0\)/.test(code("src/lib/editing/cut-listen.ts")));
  ok("an answer that was cut short is no montage", /outcome\.stopReason === AI_TRUNCATED_STOP_REASON\) return \{ ok: false/.test(code("src/lib/editing/cut-write.ts")));
  ok("the preview and the file are drawn by one function", /drawCut\(ctx, width, height, cut, l, t, now, subs\)/.test(render) && /drawCut\(ctx, made\.width, made\.height, cut, l, at\.current, picture, made\.subs\)/.test(code("src/components/editing/cut-player.tsx")));
}
process.exit(end() > 0 ? 1 : 0);
