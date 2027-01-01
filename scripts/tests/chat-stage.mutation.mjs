#!/usr/bin/env node
/*
 * CAN THE GATE OF THE CHAT SEE A DRAWING THAT LIES, A PHOTO THAT LEAVES WITH ITS PLACE, OR A MINUTE OF TALKING CHARGED A DOZEN TIMES?
 *
 * Run: node scripts/tests/chat-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const BLOCKS = "src/lib/chat/answer-blocks.ts";
const LAYOUT = "src/lib/chat/flow-layout.ts";
const KEEP = "src/lib/chat/keep-block.ts";
const DOOR = "src/app/api/chat/keep/route.ts";
const PHOTO = "src/lib/chat/prepare-photo.ts";
const ADMIT = "src/lib/chat/attach-admit.ts";
const TRAY = "src/components/chat/chat-attachments.tsx";
const SPEECH = "src/lib/voice/dictation.ts";
const HOOK = "src/components/voice/use-dictation.ts";
const CALL = "src/lib/voice/voice-providers.ts";
const PRICES = "src/lib/voice/voice-pricing.ts";
const HEAR = "src/app/api/voice/transcribe/route.ts";
const PARTS = "src/lib/voice/reading.ts";
const ALOUD = "src/components/voice/read-aloud.tsx";
const CHAT = "src/app/api/chat/route.ts";

const MUTANTS = [
  { name: "a line is drawn to a box that is not there", file: BLOCKS, from: "seen.has(e.from) && seen.has(e.to) && ", to: "", expect: "a line to a box that is not there is left out" },
  { name: "a question is asked that has no right answer", file: BLOCKS, from: "q.options.length >= 2 && q.answer >= 0", to: "q.options.length >= 2", expect: "a question whose answer is not one of its options is not asked" },
  { name: "the amounts are not worked out for the people", file: BLOCKS, from: "const n = (amount * to) / from;", to: "const n = amount;", expect: "another number of people is worked out here" },
  { name: "a copy is given the JSON", file: BLOCKS, from: "return b ? `${blockAsText(b)}\\n` : \"\";", to: "return b ? `${inside}\\n` : \"\";", expect: "a copy and the voice get words, never the JSON" },
  { name: "a tree has no end", file: BLOCKS, from: "if (!text || left.n <= 0) return null;", to: "if (!text) return null;", expect: "a tree stops at five levels and thirty people, whatever comes" },
  { name: "a way back is followed", file: LAYOUT, from: "if (state.get(to) === 1) continue;", to: "", expect: "two people who only answer each other still start at the top" },
  { name: "children stand where they were written, not under their parent", file: LAYOUT, from: "r.sort((a, b) => pull(a) - pull(b) || was.get(a)! - was.get(b)!);", to: "", expect: "children stand under their own parent, so lines do not cross" },
  { name: "the sheet of a recipe does not follow its servings", file: KEEP, from: "`=ROUND(${i.amount}*$B$2/${b.servings},2)`", to: "String(i.amount)", expect: "a recipe kept as a sheet follows its servings" },
  { name: "a word of the model becomes a sum", file: KEEP, from: '(v.startsWith("=") ? `\'${v}` : v)', to: "v", expect: "words that begin like a sum are written as words" },
  { name: "whatever is sent is kept", file: DOOR, from: "parseAnswerBlock(body?.block)", to: "(body?.block as Kept extends { block: infer B } ? B : never)", expect: "what is kept is read again on the server as the screen read it" },
  { name: "a photo is made bigger than it was", file: PHOTO, from: "Math.min(1, side / Math.max(width, height, 1))", to: "side / Math.max(width, height, 1)", expect: "it is never made bigger, and a large one fits whole" },
  { name: "the phone's own file goes up, with its place in it", file: TRAY, from: "file: made.file, clean: true", to: "file, clean: true", expect: "what goes up is the one written again here" },
  { name: "a program is taken for a document", file: ADMIT, from: "/\\.(?:docx|txt|md)$/i", to: "/\\.(?:docx|txt|md|exe)$/i", expect: "a program never is" },
  { name: "without the switch the limits are the new ones", file: ADMIT, from: "(all ? MAX_PHOTO_BYTES : MAX_ATTACHMENT_IMAGE_BYTES)", to: "MAX_PHOTO_BYTES", expect: "without it nothing changed" },
  { name: "a full stop is left at every breath", file: SPEECH, from: 'goesOn ? had.replace(/(?<![.…])[.。]$/, "") : had', to: "had", expect: "a breath in the middle of a sentence leaves no full stop behind it" },
  { name: "the three dots somebody typed lose one", file: SPEECH, from: "(?<![.…])", to: "", expect: "what was typed is never changed" },
  { name: "silence is sent", file: SPEECH, from: "if (spokeMs < PIECE.minSpeechMs) return false;", to: "", expect: "a piece ends at a breath, never before somebody spoke" },
  { name: "every piece is a credit", file: SPEECH, from: "Math.max(0, Math.floor(Math.max(0, after) / perCredit) - Math.floor(Math.max(0, before) / perCredit))", to: "Math.max(1, Math.floor(Math.max(0, after) / perCredit) - Math.floor(Math.max(0, before) / perCredit))", expect: "a minute of talking costs what a minute costs, however small it is cut" },
  { name: "the microphone stays open when nobody speaks", file: HOOK, from: " || now - heardAt >= PIECE.nobodyMs", to: "", expect: "the microphone closes when the page goes, when nobody speaks" },
  { name: "anybody's recording is a piece", file: HEAR, from: ' && (await isFeatureOn("chat-stage", user))', to: "", expect: "a piece is charged by the month's own count, and only where the switch is on" },
  { name: "the old model is never asked", file: CALL, from: "!params.diarize && (response.status === 400 || response.status === 404)", to: "false", expect: "is only asked when the new one is refused" },
  { name: "the new model is asked in the old one's way", file: CALL, from: 'form.append("response_format", "json");', to: 'form.append("response_format", "verbose_json");', expect: "each is asked in its own way" },
  { name: "a long recording said to be a second long costs a second", file: PRICES, from: "Math.floor(audio.size / BYTES_PER_SECOND) : 0", to: "0 : 0", expect: "a large recording said to be a second long is charged by its size" },
  { name: "the voice waits for the whole answer", file: PARTS, from: "parts.length === 0 ? FIRST_PART : PART", to: "PART", expect: "the first part is short so the voice starts soon" },
  { name: "two voices at once", file: ALOUD, from: "    hush?.();\n", to: "", expect: "one voice at a time, and a second press stops it" },
  { name: "a spoken answer is given drawings", file: CHAT, from: "chatStageOn && !assistantVoice ?", to: "chatStageOn ?", expect: "never to an answer that is spoken" },
];

runMutations({ name: "chat-stage", gate: "scripts/tests/chat-stage.test.mjs", targets: [BLOCKS, LAYOUT, KEEP, DOOR, PHOTO, ADMIT, TRAY, SPEECH, HOOK, CALL, PRICES, HEAR, PARTS, ALOUD, CHAT], mutants: MUTANTS });
