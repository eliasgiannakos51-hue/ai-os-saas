// MEETINGS AS LINES: who said what and when, the names that were given
// (src/lib/meetings/stage.ts), how a recording is made to fit (meeting-audio.ts), that
// nobody is recorded before the person says that everybody knows, and what of it is kept
// where (the routes).
//
// Run: node scripts/tests/meeting-stage.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const S = await loadTs("src/lib/meetings/stage.ts");
const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");
const say = (speaker, from, text, step = 0.4) => text.split(" ").map((t, i) => ({ speaker, from: from + i * step, to: from + i * step + step * 0.8, text: t }));
const el = S.UNNAMED("el");

console.log("\nwho said what, and when");
{
  const lines = S.linesOf([...say("speaker_3", 12, "Καλημέρα Γιώργο. Ήθελα να δούμε τις τιμές."), ...say("speaker_0", 15, "Από τον Νοέμβριο αλλάζει ο τιμοκατάλογος."), ...say("speaker_3", 31, "Εντάξει.")]);
  ok("a new line when somebody else speaks, with the second it begins at", lines.map((l) => [l.who, l.start, l.text].join("|")).join("\n") === "0|12|Καλημέρα Γιώργο. Ήθελα να δούμε τις τιμές.\n1|15|Από τον Νοέμβριο αλλάζει ο τιμοκατάλογος.\n0|31|Εντάξει.", lines);
  ok("whoever speaks first is the first, whatever the provider calls them", lines[0].who === 0 && lines[1].who === 1);
  ok("the same one after a long silence begins again", S.linesOf([...say("a", 0, "Ένα."), ...say("a", 9, "Δύο.")]).length === 2);
  const long = S.linesOf(say("a", 0, "Αυτή είναι μια πρόταση που λέει κάτι χρήσιμο. ".repeat(20).trim(), 0.1));
  ok("somebody who goes on and on is broken at the end of a sentence", long.length > 2 && long.every((l) => l.text.endsWith(".") && l.text.length < 320), long.map((l) => l.text.length));
  ok("Arabic and its own question mark", S.linesOf(say("a", 0, `${"هل نبدأ الآن مع الأسعار الجديدة للطحين ".repeat(7).trim()}؟ نعم نبدأ.`, 0.1)).length === 2);
  const ja = S.linesOf([..."今日は価格の話をします"].map((text, i) => ({ speaker: "a", from: i * 0.1, to: i * 0.1 + 0.09, text })));
  ok("Japanese words are not pulled apart", ja[0].text === "今日は価格の話をします", ja);
  ok("a comma stands by its word", S.linesOf([{ speaker: "a", from: 0, to: 1, text: "Ναι" }, { speaker: "a", from: 1, to: 1.1, text: "," }, { speaker: "a", from: 1.2, to: 2, text: "πάντα" }])[0].text === "Ναι, πάντα");
}

console.log("\nnames");
{
  const lines = S.readLines([{ who: 0, start: 1, end: 2, text: " Γεια " }, { who: 1, start: 3, end: 2, text: "Έλα" }, { who: 99, start: -4, end: 1, text: "x" }, { text: "" }, null]);
  ok("what is kept reads back clean, and what is not one is left out", lines.length === 3 && lines[0].text === "Γεια" && lines[1].end === 3 && lines[2].who === 0 && lines[2].start === 0, lines);
  ok("a letter until there is a name, in the meeting's own language", S.nameOf([], 1, el) === "Ομιλητής B" && S.nameOf(["", "Μαρία"], 1, el) === "Μαρία" && S.nameOf([""], 0, S.UNNAMED("en")) === "A");
  ok("a name is in every line it is of, and in the text that the questions read", S.transcriptOf(lines.slice(0, 2), ["Γιώργος"], el) === "Γιώργος: Γεια\nΟμιλητής B: Έλα");
  ok("the times as a clock", S.clockOf(0.4) === "00:00" && S.clockOf(760) === "12:40" && S.clockOf(3725) === "1:02:05");
}

console.log("\na recording that fits");
{
  ok("half an hour, and an hour, fit in one request", [1934, 3600].every((s) => ((S.bitsFor(s) + S.WRAPPING) * s) / 8 <= S.PACKED_BYTES) && S.bitsFor(60) === S.THICKEST, [S.bitsFor(1934), S.bitsFor(3600)]);
  ok("never thinner than speech is heard in, and no longer than that allows", S.bitsFor(99_999) === S.THINNEST && (S.longestSeconds(1e9) * S.THINNEST) / 8 <= S.PACKED_BYTES && S.longestSeconds(600) === 600 && S.longestSeconds(1e9) >= 60 * 60, S.longestSeconds(1e9));
  const bars = S.peaksFrom([0, 0.1, 0.2, 0.1, 0.05, 0.2], 3);
  ok("its shape, beside its own loudest moment", bars.length === 3 && Math.max(...bars) === 1 && S.peaksFrom([], 10).length === 0 && S.peaksFrom([0.5], 10).join() === "1", bars);
}

console.log("\nthe minutes, and a reminder");
{
  const t = { summary: "Περίληψη", actions: "Ενέργειες", transcript: "Απομαγνητοφώνηση", unnamed: el };
  const blocks = S.minutesOf({ summary: "Αλλάζουν οι τιμές.", actions: [{ what: "στέλνει τις τιμές", who: "Γιώργος", when: "Παρασκευή" }, { what: "παραγγελία", done: true }], lines: [{ who: 0, start: 12, end: 14, text: "Καλημέρα" }], names: ["Μαρία"], facts: "22 Οκτ" }, t);
  const text = blocks.map((b) => (b.runs ?? []).map((r) => r.text).join("")).join("\n");
  ok("everything of it, with the names", text === "22 Οκτ\nΠερίληψη\nΑλλάζουν οι τιμές.\nΕνέργειες\nΓιώργος: στέλνει τις τιμές (Παρασκευή)\nπαραγγελία\nΑπομαγνητοφώνηση\n00:12  Μαρία: Καλημέρα" && blocks[5].marker === "✓", text);
  ok("with no summary and no actions there is no empty heading", S.minutesOf({ summary: null, actions: [], lines: [], names: [], facts: "x" }, t).length === 1);
  const at = S.remindAt(3, new Date(2027, 0, 30, 22, 15));
  ok("at nine in the morning, so many days from now, over the end of a month", at.getDate() === 2 && at.getMonth() === 1 && at.getHours() === 9 && at.getMinutes() === 0, String(at));
}

console.log("\nnobody is recorded who does not know, and nothing is kept that was not promised");
{
  const stage = code("src/components/meetings/meeting-stage.tsx"), audio = code("src/lib/meetings/meeting-audio.ts"), hear = code("src/lib/meetings/hear.ts"), route = code("src/app/api/meetings/transcribe/route.ts");
  ok("neither way in works before the box is ticked", /disabled=\{!told \|\| busy !== null\} onClick=\{\(\) => \{ if \(recorder\.recording\)/.test(stage) && /disabled=\{!told \|\| recorder\.recording \|\| busy !== null\} onClick=\{\(\) => picker/.test(stage) && /if \(!waiting \|\| busy \|\| !told \|\| tooLong\) return;/.test(stage));
  ok("and it has to be ticked again for the next one", /setTold\(false\);/.test(stage));
  ok("the sound goes to be listened to, and is stored by no server", !/storage|\.upload\(|storePicture|from\("files"\)/.test(route + hear) && !/fetch\(/.test(audio));
  ok("a deleted meeting takes its sound with it", /async function remove\(id: string\)[\s\S]{0,200}await forgetSound\(id\)/.test(stage));
  ok("a meeting that could not be kept with its seconds is kept without them", /if \(error && heard\) \(\{ data: row, error \} = await save\(\{\}\)\)/.test(route));
  const edit = code("src/app/api/meetings/[id]/route.ts");
  ok("a name changes the text that the summary and the questions are answered from", /change\.transcript = transcriptOf\(lines, speakers, UNNAMED\(row\.language\)\)/.test(edit));
  const files = ["src/app/api/meetings/[id]/route.ts", "src/app/api/meetings/[id]/actions/[actionId]/route.ts", "src/app/api/meetings/[id]/document/route.ts"];
  ok("each new way in is behind the switch and for the owner's row only", files.every((f) => { const c = code(f); return /isFeatureOn\("meeting-stage", user\)/.test(c) && /\.eq\("user_id", user\.id\)/.test(c); }));
}
process.exit(end() > 0 ? 1 : 0);
