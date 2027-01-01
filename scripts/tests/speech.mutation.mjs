#!/usr/bin/env node
/*
 * CAN THE GATE OF AUDIO AND AVATARS SEE A LINE CHANGED THAT NOBODY CHOSE, A COPIED VOICE, OR A LINE PAID FOR AND LOST?
 *
 * Run: node scripts/tests/speech.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const SPEECH = "src/lib/footage/speech.ts";
const MP3 = "src/lib/footage/mp3.ts";
const VOICES = "src/lib/footage/voices.ts";
const SPEAK = "src/lib/footage/speak.ts";
const WORDS = "src/lib/footage/words.ts";
const PRESS = "src/app/api/speech/[id]/speak/route.ts";
const FILM = "src/app/api/speech/[id]/film/route.ts";

const MUTANTS = [
  { name: "a podcast for one", file: SPEECH, from: 'if (voices.length < (kind === "podcast" ? 2 : 1)) return null;', to: "if (voices.length < 1) return null;", expect: "a podcast has two voices or is none" },
  { name: "more is taken than may be spoken", file: SPEECH, from: "|| chars + text.length > MAX_SPEECH_CHARS) continue;", to: ") continue;", expect: "never longer than what may be spoken" },
  { name: "the end of a long sentence is lost", file: SPEECH, from: "if (line.trim()) out.push(line);", to: "if (line.trim() && line.length > 40) out.push(line);", expect: "not a letter of it is changed or lost" },
  { name: "another voice makes everybody speak again", file: SPEECH, from: "(l.who === who ? again(l) : l)", to: "again(l)", expect: "only its own lines are said again" },
  { name: "another tone is not heard", file: SPEECH, from: "style: e.style as SpeechStyle, lines: plan.lines.map(again) }", to: "style: e.style as SpeechStyle }", expect: "another tone: all of them are" },
  { name: "the same words are paid again", file: SPEECH, from: "if (text === was.text && who === was.who) return plan;", to: "", expect: "the same words are not another line" },
  { name: "a change to one line changes another", file: SPEECH, from: 'const mine = given.find((l) => l.id === only) ?? given[0];\n    const now = mine ? applySpeechEdit(plan, { what: "line", id: only, text: mine.text }) : null;', to: 'const mine = given[0];\n    const now = mine ? applySpeechEdit(plan, { what: "line", id: String(mine.id), text: mine.text }) : null;', expect: "no other changes, whatever comes back" },
  { name: "an old voice is heard for new words", file: SPEECH, from: "x.scene === l.id && x.rev === l.rev", to: "x.scene === l.id", expect: "a line that says something else now has not been spoken" },
  { name: "a clip of another presenter is shown", file: SPEECH, from: "(line.rev % 1_000_000) * 1000 + avatar.rev", to: "(line.rev % 1_000_000) * 1000", expect: "of this presenter, and never of another" },
  { name: "the clip ends before the words do", file: SPEECH, from: "Math.ceil(ms / 1000 + 0.3)", to: "Math.floor(ms / 1000)", expect: "as long as what is said in it" },
  { name: "the words of a real person may be written", file: SPEECH, from: "the words of a real person as if they had said them, ", to: "", expect: "no words of a real person" },
  { name: "the piece that describes the file is heard", file: MP3, from: 'word(x) === "Xing" || word(x) === "Info"', to: "false", expect: "without the piece that only describes it" },
  { name: "no breath between two lines", file: MP3, from: "if (l.gapMs > 0) parts.push(", to: "if (l.gapMs > 9000) parts.push(", expect: "the breath between" },
  { name: "the file does not say that AI made it", file: MP3, from: 'aiLabel("made")', to: '""', expect: "it says inside that AI made it" },
  { name: "a copied voice is listed", file: VOICES, from: 'v.category === "premade" && ', to: "", expect: "only ready-made voices are listed" },
  { name: "a line that was not kept is paid", file: SPEAK, from: 'if (!(await storePicture(path, out.data, "audio/mpeg")))', to: 'costs.recordExternal("early", { provider: "elevenlabs", usdCost: out.usd, units: 1, unit: "character" });\n          if (!(await storePicture(path, out.data, "audio/mpeg")))', expect: "a line is charged once it is kept" },
  { name: "half an answer is taken for a whole one", file: SPEAK, from: 'if (outcome.stopReason === AI_TRUNCATED_STOP_REASON) return { ok: false', to: 'if (false) return { ok: false', expect: "a writer that was cut short" },
  { name: "a presenter may look like somebody", file: WORDS, from: '"They must not resemble any real or famous person.", NO_LETTERS, `It is', to: 'NO_LETTERS, `It is', expect: "a presenter is nobody real" },
  { name: "a price that grew is taken anyway", file: PRESS, from: 'if (typeof body?.credits === "number" && price > body.credits) return', to: "if (false) return", expect: "a price that grew since the press" },
  { name: "filmed before it was heard", file: FILM, from: 'if (spoken.size < speech.lines.length) return', to: "if (false) return", expect: "no clip before the voice has been heard" },
];

runMutations({ name: "speech", gate: "scripts/tests/speech.test.mjs", targets: [SPEECH, MP3, VOICES, SPEAK, WORDS, PRESS, FILM], mutants: MUTANTS });
