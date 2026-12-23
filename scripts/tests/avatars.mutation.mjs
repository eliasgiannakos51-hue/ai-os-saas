#!/usr/bin/env node
/*
 * CAN avatars.test.mjs SEE A SILENT VIDEO, A MOUTH THAT IGNORES THE SOUND,
 * A SOFT VOICE THAT BARELY MOVES IT, OR THE DEVICE VOICE PASSED OFF AS
 * SOMETHING THAT GOES INTO THE FILE? Each mutant puts one of those back.
 *
 * Run: node scripts/tests/avatars.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/avatars.test.mjs";
const LIB = "src/lib/avatars/presenter.ts";
const SHELL = "src/components/avatars/avatars-shell.tsx";

const MUTANTS = [
  {
    name: "the noise gate is gone: room noise moves the mouth",
    file: LIB,
    from: "    const target = v <= gate ? 0 : Math.min(1, (v - gate) / (p95 - gate));",
    to: "    const target = Math.min(1, v / p95);",
    expect: "in the room noise after it the mouth is shut",
  },
  {
    name: "loudness is not scaled: a soft voice barely moves the mouth",
    file: LIB,
    from: "  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0;",
    to: "  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ? 0.25 : 0;",
    expect: "a soft voice opens the mouth as wide as a loud one",
  },
  {
    name: "a blink with no hold, missed between frames",
    file: LIB,
    from: "  if (d < 0 || d > 0.2) return 0;\n  if (d < 0.07) return d / 0.07;\n  if (d < 0.13) return 1;\n  return 1 - (d - 0.13) / 0.07;",
    to: "  if (d < 0 || d > 0.16) return 0;\n  return d < 0.08 ? d / 0.08 : 1 - (d - 0.08) / 0.08;",
    expect: "they blink regularly, never more than six seconds apart",
  },
  {
    name: "the whole text on screen at once",
    file: LIB,
    from: "  for (let i = 0; i < all.length; i += words) pieces.push(all.slice(i, i + words).join(\" \"));",
    to: "  pieces.push(all.join(\" \"));",
    expect: "each caption holds at most seven words",
  },
  {
    name: "long hair loses the part that falls behind",
    file: LIB,
    from: "    ctx.roundRect(cx - u * 1.7, headY - u * 1.2, u * 3.4, u * 3.5, u * 1.2);\n",
    to: "",
    expect: "hair that falls behind is drawn, and before the shirt and neck, so it cannot cover them",
  },
  {
    name: "the video is recorded without its sound",
    file: SHELL,
    from: "      const stream = new MediaStream([...c.captureStream(FPS).getVideoTracks(), ...dest.stream.getAudioTracks()]);",
    to: "      const stream = new MediaStream([...c.captureStream(FPS).getVideoTracks()]);",
    expect: "the video carries the sound: the audio track goes into the recording",
  },
  {
    name: "the device voice speaks without being called a preview",
    file: SHELL,
    from: "      say(\"tool\", t(\"previewOnly\"));\n",
    to: "",
    expect: "the device voice is called a preview before it speaks",
  },
  {
    name: "a missing studio key reads as a plain failure",
    file: SHELL,
    from: "data.code === \"not_configured\" ? t(\"errors.studioKey\") : ",
    to: "",
    expect: "a missing studio key says so, and says what to do instead",
  },
];

runMutations({ name: "avatars", gate: GATE, targets: [LIB, SHELL], mutants: MUTANTS });
