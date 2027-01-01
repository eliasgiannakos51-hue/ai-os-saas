#!/usr/bin/env node
/*
 * CAN THE GATE OF EDITING SEE A FILE THAT IS SENT AWAY, A SENTENCE THAT LOSES ITS SUBTITLE, OR A CUT THAT NOBODY ASKED FOR?
 *
 * Run: node scripts/tests/cut-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const PLAN = "src/lib/editing/cut-plan.ts";
const DRAW = "src/lib/editing/cut-draw.ts";
const WORDS = "src/lib/editing/cut-words.ts";
const STRETCH = "src/lib/editing/stretch.ts";
const WRITE = "src/lib/editing/cut-write.ts";
const STORE = "src/lib/editing/cut-store.ts";
const LISTEN = "src/lib/editing/cut-listen.ts";
const SUBS = "src/app/api/editing/subtitles/route.ts";

const MUTANTS = [
  { name: "a sound is shown as a picture", file: PLAN, from: 'if (!m || m.kind === "audio" || shots.length', to: "if (!m || shots.length", expect: "only the person's own files" },
  { name: "a photo speaks", file: PLAN, from: "volume: m.sound ? num(x.volume, 1, 0, 2) : 0", to: "volume: num(x.volume, 1, 0, 2)", expect: "the written words, and no photo" },
  { name: "a faster shot takes as long", file: PLAN, from: "(s.to - s.from) / s.speed", to: "(s.to - s.from)", expect: "a faster one shorter" },
  { name: "subtitles stay where they were", file: PLAN, from: "at: at + (a - from) / speed", to: "at: a", expect: "subtitles are where their sound is now" },
  { name: "the music is as loud under a voice", file: PLAN, from: "level = Math.min(level, DUCKED + (1 - DUCKED) * near);", to: "", expect: "lower there, as it was elsewhere" },
  { name: "a faster shot is cut at the wrong second", file: PLAN, from: "round(s.from + e.at * s.speed)", to: "round(s.from + e.at)", expect: "a faster one is cut where it is seen" },
  { name: "other files lose their subtitles", file: PLAN, from: "cut.subs.filter((s) => s.media !== e.media)", to: "cut.subs.filter(() => false)", expect: "take the place of its old ones, and of no other's" },
  { name: "no breath is kept", file: PLAN, from: "const PAD = 0.12;", to: "const PAD = 0;", expect: "a breath kept at each side" },
  { name: "other files lose those seconds too", file: PLAN, from: "if (s.media !== media) return [s];", to: "", expect: "only from that file" },
  { name: "a sentence runs into the next", file: PLAN, from: "/[.!?;…。！？؟]$/.test(now.text) || ", to: "", expect: "a new one after a full stop" },
  { name: "a wide picture is always cut in the middle", file: DRAW, from: "sx: (pw - sw) * l.shot.focus", to: "sx: (pw - sw) * 0.5", expect: "cut where it was asked" },
  { name: "Japanese is never broken", file: DRAW, from: ": [...part.trim()];", to: ": [part.trim()];", expect: "broken into lines that fit, in every script" },
  { name: "words may be put in somebody's mouth", file: WORDS, from: "put words in somebody's mouth by cutting their sentence so that it says something else, ", to: "", expect: "no sentence cut so that it says something else" },
  { name: "what was not chosen changes", file: WORDS, from: "ratio: only ? was.ratio : (a.ratio ?? was.ratio)", to: "ratio: a.ratio ?? was.ratio", expect: "nothing else changes, whatever comes back" },
  { name: "what it does not name is forgotten", file: WORDS, from: "({ ...now.find((x) => x.id === g.id), ...g })", to: "({ ...g })", expect: "a new order keeps what it does not name" },
  { name: "an answer that leaves nothing is taken", file: WORDS, from: "if (!next || (next.shots.length === 0 && was.shots.length > 0)) return null;", to: "if (!next) return null;", expect: "an answer that would leave nothing" },
  { name: "faster is higher", file: STRETCH, from: "const wanted = Math.round(to * speed);", to: "const wanted = Math.round(to);", expect: "as long as it should be, and as high as it was"  },
  { name: "half an answer is a montage", file: WRITE, from: "if (outcome.stopReason === AI_TRUNCATED_STOP_REASON) return { ok: false", to: "if (false) return { ok: false", expect: "an answer that was cut short" },
  { name: "the montage is sent away", file: STORE, from: "export async function keepProject(p: CutProject): Promise<void> {", to: 'export async function keepProject(p: CutProject): Promise<void> {\n  void fetch("/api/x", { method: "POST", body: JSON.stringify(p) });', expect: "nothing of the montage is sent anywhere" },
  { name: "ten minutes are paid as one second", file: LISTEN, from: "Math.max(seconds, words.at(-1)?.to ?? 0)", to: "seconds", expect: "the price is of the seconds that were listened to" },
  { name: "anybody can have it listen", file: SUBS, from: 'if (!(await isFeatureOn("edit-stage", user))) return refuse("not_enabled", 404);', to: "", expect: "both are behind the switch" },
];

runMutations({ name: "cut-stage", gate: "scripts/tests/cut-stage.test.mjs", targets: [PLAN, DRAW, WORDS, STRETCH, WRITE, STORE, LISTEN, SUBS], mutants: MUTANTS });
