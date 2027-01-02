// AUDIO WITHOUT AN AUDIO PROVIDER (2026-12-19, the owner's list of 510:
// music, effects, reading aloud, cleaning a recording). The score checker,
// the timing, the WAV writer, the gate and the normaliser run here; the
// Web Audio half needs a browser and is held by reading the source with
// comments stripped (audio-tool.mutation.mjs requires each clause to go red).
//
// NOT RUN HERE: a score from a real model (no ANTHROPIC_API_KEY) and the
// synthesiser itself (no Web Audio in Node). Stated, not glossed.
//
// Run: node scripts/tests/audio-tool.test.mjs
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

const S = await loadTs("src/lib/audio/score.ts");
const R = await loadTs("src/lib/audio/render.ts");

console.log("== 1. a score is re-read, never trusted ==");
{
  const music = S.readScore({
    kind: "music", title: "Calm <b>", bpm: 999, reply: "ok",
    tracks: [
      { instrument: "piano", volume: 3, notes: [{ at: 0, len: 1, midi: 200, vel: 2 }, { at: -1, len: 1, midi: 60 }, { at: 4, len: 2, midi: 64 }] },
      { instrument: "kazoo", notes: [{ at: 0, len: 1, midi: 60 }] },
      { instrument: "kick", notes: [] },
    ],
  });
  ok("tempo, volume, pitch and velocity are clamped", music.bpm === 220 && music.tracks[0].volume === 1 && music.tracks[0].notes[0].midi === 108 && music.tracks[0].notes[0].vel === 1);
  ok("a note before the start is dropped", music.tracks[0].notes.length === 2);
  ok("an unknown instrument and an empty track are dropped", music.tracks.length === 1 && music.tracks[0].instrument === "piano");
  ok("markup is taken out of the title", !/[<>]/.test(music.title));
  ok("nothing playable is no score", S.readScore({ kind: "music", tracks: [] }) === null && S.readScore(null) === null && S.readScore({ kind: "effect", layers: [] }) === null);
  const long = S.readScore({ kind: "music", bpm: 60, tracks: [{ instrument: "bass", notes: [{ at: 500, len: 1, midi: 40 }, { at: 1, len: 1, midi: 40 }] }] });
  ok(`nothing plays after ${S.MAX_SECONDS} seconds`, long.tracks[0].notes.length === 1 && S.scoreSeconds(long) <= S.MAX_SECONDS);
  const many = S.readScore({ kind: "music", tracks: [{ instrument: "pluck", notes: Array.from({ length: S.MAX_NOTES + 50 }, (_, i) => ({ at: i * 0.01, len: 0.1, midi: 60 })) }] });
  ok(`at most ${S.MAX_NOTES} notes`, many.tracks[0].notes.length === S.MAX_NOTES);
  const fx = S.readScore({ kind: "effect", title: "Knock", layers: [{ kind: "noise", at: 0, len: 0.1, filter: "lowpass", cutoff: 400, gain: 5, wave: "laser" }] });
  ok("an effect's layers are clamped and defaulted", fx.layers[0].gain === 1 && fx.layers[0].wave === "sine" && fx.layers[0].kind === "noise");
}

console.log("== 2. the timing, worked out before any sound ==");
{
  const score = S.readScore({ kind: "music", bpm: 120, tracks: [{ instrument: "piano", volume: 0.5, notes: [{ at: 2, len: 1, midi: 69, vel: 1 }, { at: 0, len: 4, midi: 57, vel: 0.5 }] }] });
  const ev = S.scoreEvents(score);
  ok("events are in time order", ev[0].time === 0 && ev[1].time === 1);
  ok("beats become seconds at the tempo (120 BPM: a beat is half a second)", ev[1].dur === 0.5 && ev[0].dur === 2);
  ok("A4 is 440 Hz and A3 220", ev[1].hz === 440 && ev[0].hz === 220);
  ok("loudness is the note times the track", ev[1].gain === 0.5 && ev[0].gain === 0.25);
  ok("the length is the last note's end", S.scoreSeconds(score) === 2);
}

console.log("== 3. the WAV file ==");
{
  const bytes = R.wavBytes([new Float32Array([0, 1, -1, 2]), new Float32Array([0, 0.5, -0.5, -2])], 44100);
  const v = new DataView(bytes.buffer);
  const tag = (o) => String.fromCharCode(...bytes.slice(o, o + 4));
  ok("RIFF / WAVE / fmt / data", tag(0) === "RIFF" && tag(8) === "WAVE" && tag(12) === "fmt " && tag(36) === "data");
  ok("PCM, two channels, 44.1 kHz, 16 bits", v.getUint16(20, true) === 1 && v.getUint16(22, true) === 2 && v.getUint32(24, true) === 44100 && v.getUint16(34, true) === 16);
  ok("the sizes add up", v.getUint32(40, true) === 16 && v.getUint32(4, true) === 36 + 16 && bytes.length === 44 + 16);
  ok("samples are interleaved and clipped, never wrapped", v.getInt16(44 + 4 * 1, true) === 32767 && v.getInt16(44 + 4 * 3, true) === 32767 && v.getInt16(44 + 4 * 3 + 2, true) === -32768);
  const quiet = R.normalise([new Float32Array([0.1, -0.2])]);
  ok("normalising lifts the peak to -1 dBFS", Math.abs(Math.abs(quiet[0][1]) - 0.891) < 1e-6);
  ok("silence stays silence", R.normalise([new Float32Array(4)])[0].every((x) => x === 0));
}

console.log("== 4. the noise gate ==");
{
  const sr = 1000;
  const a = new Float32Array(sr * 2);
  for (let i = 0; i < sr; i++) a[i] = 0.002 * Math.sin(i);
  for (let i = sr; i < 2 * sr; i++) a[i] = 0.5 * Math.sin(i / 3);
  const out = R.gateSamples([a], sr);
  const level = (from, to) => Math.max(...Array.from(out.channels[0].slice(from, to), Math.abs));
  ok("the quiet room is turned down", level(100, 900) < 0.002 * 0.5, String(level(100, 900)));
  ok("the loud part passes", level(sr + 100, 2 * sr) > 0.45);
  ok("it says how much it gated", out.gatedFrames > 0 && out.gatedFrames < out.frames);
  // Music that never stops: its quietest stretch is still music, and passes.
  const song = new Float32Array(sr * 2);
  for (let i = 0; i < song.length; i++) song[i] = (i < sr ? 0.15 : 0.4) * Math.sin(i / 5);
  ok("music that never stops is not gated", R.gateSamples([song], sr).gatedFrames === 0);
  ok("the input is not changed in place", a[150] === Math.fround(0.002 * Math.sin(150)));
}

console.log("== 5. the route: switch, breaker, hold, model, charge ==");
{
  const route = code("src/app/api/audio/compose/route.ts");
  const at = (s) => route.indexOf(s);
  ok("the switch is asked", /isFeatureOn\("audio-tool", user\)/.test(route));
  ok("the hold comes before the model, the charge after", at('reserveCredits(user.id, estimate.reserveCredits, "audio_compose"') > 0 && at('reserveCredits(') < at("runCompletion(") && at("runCompletion(") < at("settleReservation("));
  ok("a failed call releases the hold", /if \(!outcome\.ok\) \{\s*await releaseReservation\(user\.id, reservationId\);/.test(route));
  ok("what comes back is read by readScore, and an unreadable one is not returned as music", /const score = readScore\(outcome\.toolCalls\.find\(\(c\) => c\.name === COMPOSE_TOOL\.name\)\?\.input\);/.test(route) && /if \(!score\) return NextResponse\.json\(\{ ok: false, code: "unusable"/.test(route));
  ok("a change is made to the score the page sends, re-read too", /const previous = body\.score === undefined \|\| body\.score === null \? null : readScore\(body\.score\);/.test(route));
  ok("priced on its own estimate", /estimateForAction\(\s*"audioCompose"/.test(route));
}

console.log("== 6. the screen ==");
{
  const shell = code("src/components/audio/audio-shell.tsx");
  const page = code("src/app/dashboard/audio/page.tsx");
  ok("the page draws the tool only for whoever the switch is open to", /if \(await isFeatureOn\("audio-tool", user\)\) \{[\s\S]*?<AudioShell \/>/.test(page) && /ComingSoonShell/.test(page));
  ok("the tile follows the same switch", /name: "audio", group: "make", href: "\/dashboard\/audio", ready: true, switch: "audio-tool"/.test(readFileSync("src/lib/nav/all-tools.ts", "utf8")));
  ok("a score is rendered here and handed over as a WAV", /const channels = await renderScore\(data\.score\);/.test(shell) && /new Blob\(\[wavBytes\(channels, sampleRate\)\], \{ type: "audio\/wav" \}\)/.test(shell) && /download=\{result\.name\}/.test(shell));
  ok("the next message changes the same score", /const revising = score && score\.kind === mode \? score : null;/.test(shell) && /score: revising/.test(shell));
  ok("reading aloud uses the device's voices and says there is no file", /new SpeechSynthesisUtterance\(text\)/.test(shell) && /t\("speech\.noFile"\)/.test(shell));
  ok("a recording is cleaned or split on the device, never sent", /cleanRecording\(file\.bytes\)/.test(shell) && /withoutCentre\(file\.bytes\)/.test(shell) && !/fetch\([^)]*recording/.test(shell));
  ok("the price is shown before a paid press, and the free modes say they are free", /<CostEstimateHint credits=\{estimate\.estimatedCredits\} \/>/.test(shell) && /t\("free"\)/.test(shell));
  const messages = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8"))]));
  ok("every instrument and mode is named in every language", LOCALES.every((l) => {
    const a = messages[l].dashboard.audio;
    return a && [...S.MELODIC, ...S.DRUMS.map((d) => (d === "hat" ? "hat" : d))].every((k) => a.instrument?.[k]) && ["music", "effect", "speech", "clean"].every((m) => a.mode?.[m] && a.placeholder?.[m]);
  }));
}

ok("no real artist is imitated and no piece that exists is written again (the owner's «ΔΕΝ ΚΑΝΕΙ», MU44.X)", /Never write the melody, the riff or the words of a piece that exists/.test(S.composeSystemPrompt("el")) && /never imitate a named artist/.test(S.composeSystemPrompt("el")));

console.log(failures.length ? `\nFAILURES: ${pass} passed, ${failures.length} failed` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length === 0 ? 0 : 1);
