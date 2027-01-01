#!/usr/bin/env node
/*
 * CAN THE GATE OF MEETINGS' LINES SEE SOMEBODY RECORDED WHO WAS NOT TOLD, OR A NAME GIVEN TO THE WRONG VOICE?
 *
 * Run: node scripts/tests/meeting-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const LINES = "src/lib/meetings/stage.ts";
const SCREEN = "src/components/meetings/meeting-stage.tsx";
const ROUTE = "src/app/api/meetings/transcribe/route.ts";
const EDIT = "src/app/api/meetings/[id]/route.ts";

const MUTANTS = [
  { name: "two voices are one", file: LINES, from: "now.raw !== w.speaker || ", to: "", expect: "a new line when somebody else speaks" },
  { name: "the first to speak is not the first", file: LINES, from: "order.set(w.speaker, Math.min(order.size, MAX_SPEAKERS - 1))", to: "order.set(w.speaker, Math.min(order.size + 1, MAX_SPEAKERS - 1))", expect: "whoever speaks first is the first" },
  { name: "a monologue is one endless line", file: LINES, from: "(now.text.length > 220 && /[.!?;…。！？؟]$/.test(now.text)) || now.text.length > 600", to: "false", expect: "broken at the end of a sentence" },
  { name: "Japanese words are pulled apart", file: LINES, from: "(dense || ", to: "(", expect: "Japanese words are not pulled apart" },
  { name: "the name that was given is not used", file: LINES, from: "names[who] || unnamed(", to: "unnamed(", expect: "a letter until there is a name" },
  { name: "an hour does not fit", file: LINES, from: "Math.floor(ROOM / Math.max(1, seconds)) - WRAPPING", to: "THICKEST", expect: "fit in one request" },
  { name: "a reminder rings at the hour it was asked", file: LINES, from: "d.setHours(9, 0, 0, 0);", to: "", expect: "at nine in the morning" },
  { name: "it records without being told", file: SCREEN, from: "disabled={!told || busy !== null} onClick={() => { if (recorder.recording)", to: "disabled={busy !== null} onClick={() => { if (recorder.recording)", expect: "neither way in works before the box is ticked" },
  { name: "told once is told for ever", file: SCREEN, from: "      setTold(false);\n", to: "", expect: "it has to be ticked again" },
  { name: "the sound of a deleted meeting stays", file: SCREEN, from: "    await forgetSound(id);\n", to: "", expect: "a deleted meeting takes its sound with it" },
  { name: "without the migration a paid meeting is lost", file: ROUTE, from: "    if (error && heard) ({ data: row, error } = await save({}));\n", to: "", expect: "is kept without them" },
  { name: "the questions do not know the names", file: EDIT, from: "    if (change.title === undefined) change.transcript = transcriptOf(lines, speakers, UNNAMED(row.language));\n", to: "", expect: "a name changes the text" },
];

runMutations({ name: "meeting-stage", gate: "scripts/tests/meeting-stage.test.mjs", targets: [LINES, SCREEN, ROUTE, EDIT], mutants: MUTANTS });
