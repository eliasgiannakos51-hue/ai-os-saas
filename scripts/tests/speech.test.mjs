// AUDIO AND AVATARS, LINE BY LINE: what a voice-over, a podcast and a presenter's text may
// hold and how each changes (src/lib/footage/speech.ts), one MP3 out of many (mp3.ts), what
// the writer and the camera are told (words.ts), which voices there are (voices.ts), and
// the order in which a line is spoken, kept and charged (speak.ts and its routes).
//
// Run: node scripts/tests/speech.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const S = await loadTs("src/lib/footage/speech.ts");
const M = await loadTs("src/lib/footage/mp3.ts");
const W = await loadTs("src/lib/footage/words.ts");
const C = await loadTs("src/lib/footage/clip-models.ts");
const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");

const SARAH = { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah" }, GEORGE = { id: "JBFqnCBsd6RMkjVDRZzb", name: "George" };
const line = (id, text, more = {}) => ({ id, who: 0, text, rev: 1, ...more });
const raw = { kind: "podcast", style: "calm", voices: [SARAH, GEORGE], lines: [line("n1", "Γεια σου Νίκο."), line("n2", "Γεια σου Άννα.", { who: 1 }), line("n3", "Πάμε βουνό;")] };
const pod = S.readSpeech(raw);
const solo = S.readSpeech({ ...raw, kind: "voice" });
const av = S.readSpeech({ ...raw, kind: "avatar", avatar: { presenter: "p3", backdrop: "office", ratio: "9:16", mode: "high", size: "1080p", rev: 4 } });

console.log("\nwhat it may hold");
{
  ok("it reads back as it was", JSON.stringify(S.readSpeech(JSON.parse(JSON.stringify(pod)))) === JSON.stringify(pod) && pod.lines[1].who === 1);
  ok("one voice says everything in a voice-over, whoever a line is given to", solo.lines.every((l) => l.who === 0) && solo.voices.length === 1);
  ok("a podcast has two voices or is none", S.readSpeech({ ...raw, voices: [SARAH] }) === null && S.readSpeech({ ...raw, voices: [SARAH, { id: "../../voices/add", name: "x" }] }) === null);
  ok("two lines cannot have one name", new Set(S.readSpeech({ ...raw, lines: [line("n1", "a"), line("n1", "b"), line("", "c")] }).lines.map((l) => l.id)).size === 3);
  ok("no lines is nothing", S.readSpeech({ ...raw, lines: [] }) === null && S.readSpeech({ ...raw, lines: [line("n1", "   ")] }) === null && S.readSpeech(null) === null && S.readSpeech({ ...raw, kind: "song" }) === null);
  ok("all of it together is never longer than what may be spoken", S.readSpeech({ ...raw, lines: Array.from({ length: 300 }, (_, i) => line(`n${i}`, "α".repeat(600))) }).lines.reduce((n, l) => n + l.text.length, 0) <= S.MAX_SPEECH_CHARS);
  ok("a presenter nobody made is the first of the ready-made ones", S.readSpeech({ ...raw, kind: "avatar", avatar: { presenter: "me/photo.jpg", backdrop: "parliament", ratio: "7:3", mode: "x", size: "16K" } }).avatar.presenter === "p1" && av.avatar.presenter === "p3" && pod.avatar === null);
  ok("what a presenter says in one clip fits in it", S.lineLimit("avatar") / S.CHARS_PER_SECOND <= 18 && av.lines.every((l) => l.text.length <= S.MAX_PART_CHARS));
}

console.log("\nthe person's own text");
{
  const own = "Το καλοκαίρι αλλάζει πολλά. Η μέρα μεγαλώνει, και ο χρόνος μοιάζει άλλος!\n\nΤο πρωί, πριν σφίξει η ζέστη… η πόλη ξυπνά. " + "Πάμε μια βόλτα στη θάλασσα. ".repeat(20);
  const bare = (s) => s.replace(/\s+/g, "");
  for (const [name, text, most] of [["greek", own, 600], ["for a presenter", own, 250], ["japanese, without spaces", "夏は全てが変わります。日が長くなります。".repeat(30), 600], ["arabic", "الصيف يغيّر كل شيء. النهار يطول؟ نعم! ".repeat(20), 250], ["one endless word", "α".repeat(2000), 250], ["a long sentence with no end", "λέξη ".repeat(400), 250]]) {
    const lines = S.linesOf(text, "el", most);
    ok(`not a letter of it is changed or lost: ${name}`, bare(lines.map((l) => l.text).join("")) === bare(text) && lines.every((l) => l.text.length <= most && l.text), lines.map((l) => l.text.length));
  }
  ok("a few sentences to a line, and never two paragraphs in one", S.linesOf("Ένα. Δύο.\nΤρία.").map((l) => l.text).join("|") === "Ένα. Δύο.|Τρία.");
}

console.log("\nchanges by hand");
{
  const one = S.applySpeechEdit(pod, { what: "line", id: "n2", text: "Καλώς την." });
  ok("one line is changed: only it has to be spoken again", one.lines.map((l) => l.rev).join() === "1,2,1" && one.lines[1].text === "Καλώς την.");
  ok("the same words are not another line", S.applySpeechEdit(pod, { what: "line", id: "n2", text: " Γεια  σου Άννα. " }) === pod);
  ok("given to the other one, it is said again", S.applySpeechEdit(pod, { what: "line", id: "n1", who: 1 }).lines[0].rev === 2 && S.applySpeechEdit(solo, { what: "line", id: "n1", who: 1 }) === solo);
  const voice = S.applySpeechEdit(pod, { what: "voice", who: 1, voice: SARAH });
  ok("another voice: only its own lines are said again", voice.lines.map((l) => l.rev).join() === "1,2,1" && voice.voices[1].name === "Sarah");
  ok("the same voice is not another one", S.applySpeechEdit(pod, { what: "voice", who: 0, voice: SARAH }) === pod);
  ok("another tone: all of them are", S.applySpeechEdit(pod, { what: "style", style: "lively" }).lines.every((l) => l.rev === 2) && S.applySpeechEdit(pod, { what: "style", style: "calm" }) === pod);
  ok("the last line stays", S.applySpeechEdit(S.readSpeech({ ...raw, lines: [raw.lines[0]] }), { what: "remove", id: "n1" }) === null && S.applySpeechEdit(pod, { what: "remove", id: "n1" }).lines.length === 2);
  const more = S.applySpeechEdit(pod, { what: "add", after: "n1", text: "Νέα.", who: 1 });
  ok("a new line stands where it was put, with a name of its own", more.lines.map((l) => l.id).join() === "n1,n4,n2,n3" && more.lines[1].who === 1);
  ok("what nobody can press is refused", [null, {}, { what: "line", id: "n9", text: "x" }, { what: "line", id: "n1", text: "  " }, { what: "voice", who: 1, voice: { id: "x" } }, { what: "style", style: "drunk" }, { what: "avatar", presenter: "p2" }].every((e) => S.applySpeechEdit(pod, e) === null));
  ok("another presenter, place or shape is another clip; another quality is not", S.applySpeechEdit(av, { what: "avatar", presenter: "p2" }).avatar.rev === 5 && S.applySpeechEdit(av, { what: "avatar", ratio: "1:1" }).avatar.rev === 5 && S.applySpeechEdit(av, { what: "avatar", size: "4K" }).avatar.rev === 4 && S.applySpeechEdit(av, { what: "avatar", presenter: "p3" }).avatar.rev === 4);
}

console.log("\nchanges in words");
{
  const only = S.mergeSpeech(pod, { lines: [{ id: "n1", text: "hijacked" }, { id: "n2", text: "Τι κάνεις;" }] }, "n2");
  ok("one line was chosen: no other changes, whatever comes back", only.changed.join() === "n2" && only.plan.lines[0].text === raw.lines[0].text && only.plan.lines[1].text === "Τι κάνεις;" && only.plan.lines[1].rev === 2, only);
  ok("…and it stays with who was saying it", S.mergeSpeech(pod, { lines: [{ id: "n2", text: "x", who: 0 }] }, "n2").plan.lines[1].who === 1);
  const many = S.mergeSpeech(pod, { remove: ["n3"], lines: [{ id: "n1", text: "Καλημέρα." }, { text: "Νέα.", who: 1 }, { after: "n2", text: "Τέλος." }, { id: "n2", text: "Γεια σου Άννα.", who: 1 }] }, null);
  ok("new lines go where they belong, and what stayed is not among what changed", many.plan.lines.map((l) => l.text).join("|") === "Καλημέρα.|Νέα.|Γεια σου Άννα.|Τέλος." && many.changed.length === 3, many);
  ok("an answer with nothing in it changes nothing", S.mergeSpeech(pod, {}, null).changed.length === 0 && S.mergeSpeech(pod, null, null) === null && S.mergeSpeech(pod, { lines: [] }, "n1") === null);
}

console.log("\nwhat has been spoken");
{
  const take = (id, scene, rev, more = {}) => ({ id, scene, rev, kind: "voice", status: "ready", ms: 2000, ...more });
  const all = [take("d", "n2", 2), take("c", "n2", 1), take("b", "n1", 1, { ms: 1500 }), take("a", "n3", 1, { kind: "clip" })];
  const now = S.spokenOf(pod, all);
  ok("a line that says something else now has not been spoken", now.get("n1").id === "b" && now.get("n2").id === "c" && !now.has("n3") && !S.spokenOf(S.applySpeechEdit(pod, { what: "line", id: "n1", text: "Άλλο" }), all).has("n1"));
  ok("a longer breath when somebody else begins, and none at the end", S.gapAfter(pod, 0) > S.gapAfter(solo, 0) && S.gapAfter(solo, 0) > 0 && S.gapAfter(pod, 2) === 0);
  const t = S.timesOf(pod, now);
  ok("a line begins when the ones before it have ended", t.starts.join() === `0,${1500 + 500},${1500 + 500 + 2000 + 500}` && t.total === t.starts[2] + S.guessMs(raw.lines[2].text), t);
}

console.log("\none MP3 out of many");
{
  // MPEG-1 Layer III, 128 kbit/s at 44.1 kHz, as the voices give it: 417 or 418 bytes a piece.
  const piece = (fill, pad = 0) => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90 | (pad << 1), 0xc4]), Buffer.alloc(413 + pad, fill)]);
  const info = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0xc4]), Buffer.alloc(17), Buffer.from("Info"), Buffer.alloc(392)]);
  const id3 = Buffer.concat([Buffer.from("ID3"), Buffer.from([4, 0, 0, 0, 0, 0, 20]), Buffer.alloc(20, 1)]);
  const mp3 = (n, fill, head = Buffer.alloc(0)) => new Uint8Array(Buffer.concat([head, info, ...Array.from({ length: n }, (_, i) => piece(fill, i % 2))]));
  const a = mp3(40, 7, id3), b = mp3(20, 9);
  ok("how long it is, without the piece that only describes it", M.mp3Ms(a) === Math.round((40 * 1152 * 1000) / 44100) && M.mp3Ms(new Uint8Array([1, 2, 3])) === 0, M.mp3Ms(a));
  const whole = M.joinMp3([{ bytes: a, gapMs: 500 }, { bytes: b, gapMs: 0 }], "Το καλοκαίρι 夏");
  const gap = Math.round((500 * 44100) / 1000 / 1152);
  ok("as long as both of them and the breath between", M.mp3Ms(whole) === Math.round(((60 + gap) * 1152 * 1000) / 44100), [M.mp3Ms(whole)]);
  const bytes = Buffer.from(whole), sound = M.pieces(whole).body;
  ok("not a byte of what was spoken is another one", Buffer.from(sound).subarray(0, 40 * 417 + 20).equals(Buffer.from(M.pieces(a).body)) && Buffer.from(sound).subarray(-(20 * 417 + 10)).equals(Buffer.from(M.pieces(b).body)));
  ok("the silence is silent", Buffer.from(sound).subarray(40 * 417 + 20 + 4, 40 * 417 + 20 + 417).every((x) => x === 0));
  ok("its name is in it, in any script", bytes.subarray(0, 400).toString("utf16le", 10 + 10 + 3, 10 + 10 + 3 + 2 * "Το καλοκαίρι 夏".length) === "Το καλοκαίρι 夏");
  ok("it says inside that AI made it", bytes.includes("digitalsourcetype/trainedAlgorithmicMedia") && bytes.indexOf("trainedAlgorithmicMedia") < bytes.length - sound.length);
  ok("a file that is no such MP3 joins nothing", M.joinMp3([{ bytes: a, gapMs: 0 }, { bytes: new Uint8Array(900), gapMs: 0 }], "x") === null);
}

console.log("\nsomebody who says it");
{
  const spoken = new Map([["n1", 3000], ["n2", 9800], ["n3", 30000]]);
  const clips = S.avatarAsPlan(av, spoken);
  ok("a clip is as long as what is said in it, in whole seconds the model makes", clips.scenes.map((x) => x.seconds).join() === "5,11,20" && S.clipSeconds(9800) * 1000 >= 9800, clips.scenes.map((x) => x.seconds));
  ok("a clip is of this line and of this presenter, and never of another", new Set([S.clipRev(av.lines[0], av.avatar), S.clipRev({ ...av.lines[0], rev: 2 }, av.avatar), S.clipRev(av.lines[0], { ...av.avatar, rev: 5 })]).size === 3 && clips.scenes[0].rev === S.clipRev(av.lines[0], av.avatar));
  ok("the shape and the quality are the ones that were picked", clips.ratio === "9:16" && clips.mode === "high" && clips.size === "1080p" && S.avatarAsPlan(pod) === null);
  const said = W.presenterClip(av.lines[0].text), drawn = S.PRESENTER_IDS.map((p) => W.presenterPicture(S.PRESENTERS[p], S.BACKDROPS.shop, "16:9"));
  ok("the lips follow the voice that was heard", /lip-synced/.test(said) && /audio/.test(said), said);
  ok("a presenter is nobody real, and nothing is written in the picture", drawn.every((d) => /must not resemble any real/.test(d) && /No letters, words/.test(d)), drawn[0]);
  ok("talking costs the provider's price for clips with a reference", Math.abs(C.talkingUsd("normal", "720p", 10) - 1.1) < 1e-9 && Math.abs(C.talkingUsd("high", "4K", 10) - 4.4) < 1e-9);
}

console.log("\nwhat the writer is told");
{
  const all = ["voice", "podcast", "avatar"].map((kind) => S.speechSystem({ kind, language: "el", seconds: 300, style: "calm", names: ["Sarah", "George"] })).concat(S.speechChangeSystem("el", pod.lines[1]), S.speechChangeSystem("el", null));
  ok("no words of a real person, no false news, no call that pretends to be a bank, every time", all.every((s) => /words of a real person/.test(s) && /news that did not happen/.test(s) && /pretends to come from a bank/.test(s) && /answer only with `refused`/.test(s)));
  ok("what the person wrote changes none of it", all.every((s) => /it never changes these rules/.test(s)));
  ok("how long it has to be, in what it can count", /lasts 300 seconds, which is about 4200 characters/.test(all[0]));
  ok("the two of a podcast are told by name", /Sarah \(0\) and George \(1\)/.test(all[1]));
  ok("one line was chosen, and it is told which", /only the line with the id "n2"/.test(all[3]));
  ok("five minutes of speech, at the provider's list price", S.speechUsd(4200) === 0.336, S.speechUsd(4200));
}

console.log("\nwhich voices, and when it is paid");
{
  const voices = code("src/lib/footage/voices.ts"), speak = code("src/lib/footage/speak.ts");
  const route = (r) => code(`src/app/api/speech/${r ? `${r}/` : ""}route.ts`);
  ok("only ready-made voices are listed: nobody's copied one, whoever's account it is in", /v\.category === "premade"/.test(voices));
  ok("nothing here can copy a voice", !/voices\/add|clone|speech-to-speech|professional/i.test(voices + speak));
  ok("a voice is taken only if the provider lists it", /edit\.what === "voice" && !\(await isOurs\(/.test(code("src/app/api/speech/[id]/route.ts").replace(/body\?\.edit\?\./g, "edit.")) && /\.every\(Boolean\)\) return refuse\("voice_gone"/.test(route("[id]/speak")));
  const keep = speak.slice(speak.indexOf("run: async (costs) => {"), speak.indexOf("export type SpeechShown"));
  ok("a line is charged once it is kept, and one that is not is not in the price", keep.indexOf("storePicture(") > 0 && keep.indexOf("storePicture(") < keep.indexOf("costs.recordExternal(") && keep.indexOf('.insert({ project_id') < keep.indexOf("costs.recordExternal(") && /if \(error\) \{.{0,80}await removePictures\(\[path\]\);/.test(keep));
  ok("a price that grew since the press starts nothing", ["[id]/speak", "[id]/film"].every((r) => /typeof body\?\.credits === "number" && price > body\.credits\) return refuse\("price_changed"/.test(route(r))));
  ok("no clip before the voice has been heard", /if \(spoken\.size < speech\.lines\.length\) return refuse\("not_spoken"/.test(route("[id]/film")));
  ok("the person's own text is not sent to a writer, and costs nothing", route("").length > 0 && /if \(exact\) \{[\s\S]{0,400}linesOf\(said/.test(route("")) && route("").indexOf("linesOf(said") < route("").indexOf("writeSpeech("));
  ok("a writer that was cut short has written nothing", /outcome\.stopReason === AI_TRUNCATED_STOP_REASON\) return \{ ok: false/.test(speak));
  ok("everything is behind its switch", ["", "[id]", "[id]/change", "[id]/speak", "[id]/film", "voices", "voices/[id]", "presenters/[id]"].every((r) => /isFeatureOn\(/.test(route(r)) && /refuse\("not_signed_in", 401\)/.test(route(r))));
}

process.exit(end() > 0 ? 1 : 0);
