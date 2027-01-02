#!/usr/bin/env node
/*
 * CAN audio-tool.test.mjs SEE A SCORE TRUSTED, A WAV WRITTEN WRONG, A
 * GATE THAT DOES NOTHING, A CHARGE BEFORE THE HOLD, OR A RECORDING SENT
 * AWAY?
 *
 * Run: node scripts/tests/audio-tool.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/audio-tool.test.mjs";
const SCORE = "src/lib/audio/score.ts";
const RENDER = "src/lib/audio/render.ts";
const ROUTE = "src/app/api/audio/compose/route.ts";
const SHELL = "src/components/audio/audio-shell.tsx";
const PAGE = "src/app/dashboard/audio/page.tsx";

const MUTANTS = [
  { name: "a song in the manner of a real artist", file: SCORE, from: " and never imitate a named artist, band or composer.", to: ".", expect: "no real artist is imitated" },
  { name: "an unknown instrument is kept", file: SCORE, from: "    if (!(MELODIC as readonly string[]).includes(String(x.instrument)) && !(DRUMS as readonly string[]).includes(String(x.instrument))) continue;\n", to: "", expect: "an unknown instrument and an empty track are dropped" },
  { name: "a note before the start is moved, not dropped", file: SCORE, from: "      if (!Number.isFinite(at) || at < 0 || at >= maxBeats) continue;", to: "      if (!Number.isFinite(at)) continue;", expect: "a note before the start is dropped" },
  { name: "the note cap is gone", file: SCORE, from: "notes >= MAX_NOTES) continue;", to: "false) continue;", expect: "at most" },
  { name: "beats are read as seconds", file: SCORE, from: "  const spb = 60 / score.bpm;", to: "  const spb = 1;", expect: "beats become seconds at the tempo" },
  { name: "the WAV says one channel whatever it holds", file: RENDER, from: "  v.setUint16(22, ch, true);", to: "  v.setUint16(22, 1, true);", expect: "PCM, two channels" },
  { name: "a loud sample wraps instead of clipping", file: RENDER, from: "      const s = Math.max(-1, Math.min(1, channels[c][i]));", to: "      const s = channels[c][i] % 1;", expect: "samples are interleaved and clipped" },
  { name: "the gate lets everything through", file: RENDER, from: "  const target = rms.map((r) => (r < threshold ? 0.1 : 1));", to: "  const target = rms.map(() => 1);", expect: "the quiet room is turned down" },
  { name: "the gate changes the input it was given", file: RENDER, from: "  const out = channels.map((c) => new Float32Array(c));", to: "  const out = channels;", expect: "the input is not changed in place" },
  { name: "the route runs without its switch", file: ROUTE, from: '  if (!(await isFeatureOn("audio-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });\n', to: "", expect: "the switch is asked" },
  { name: "a failed call keeps the hold", file: ROUTE, from: "    if (!outcome.ok) {\n      await releaseReservation(user.id, reservationId);", to: "    if (!outcome.ok) {", expect: "a failed call releases the hold" },
  { name: "the page draws the tool for everyone", file: PAGE, from: '  if (await isFeatureOn("audio-tool", user)) {', to: "  if (true) {", expect: "the page draws the tool only for whoever the switch is open to" },
  { name: "a change starts a new score", file: SHELL, from: "    const revising = score && score.kind === mode ? score : null;", to: "    const revising = null;", expect: "the next message changes the same score" },
  { name: "the gate's ceiling is gone", file: RENDER, from: "  const threshold = Math.min(floor * 2, 0.01) + 1e-5;", to: "  const threshold = floor * 2 + 1e-5;", expect: "music that never stops is not gated" },
];

runMutations({ name: "audio-tool", gate: GATE, targets: [SCORE, RENDER, ROUTE, SHELL, PAGE], mutants: MUTANTS });
