/*
 * Mutation tests for voice-sight.test.mjs.
 *
 * Run: node scripts/tests/voice-sight.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/voice/sight.ts", HOOK = "src/components/voice/use-sight.ts", UI = "src/components/voice/voice-sight.tsx", TALK = "src/components/voice/voice-conversation.tsx", CHAT = "src/components/chat/chat-workspace.tsx";
const MUTANTS = [
  { name: "a small picture is blown up", file: RULES, from: "Math.min(1, SIGHT_SIDE[kind] / Math.max(width, height))", to: "SIGHT_SIDE[kind] / Math.max(width, height)", expect: "the whole frame, made smaller" },
  { name: "a screen as small as a photograph", file: RULES, from: "screen: 1568", to: "screen: 640", expect: "a screen keeps more" },
  { name: "a black picture before anything is drawn", file: RULES, from: "if (!(width > 0) || !(height > 0)) return null;", to: "", expect: "nothing before something is drawn" },
  { name: "every refusal is a failure", file: RULES, from: 'name === "NotAllowedError" || name === "SecurityError" ? "denied" : ', to: "", expect: "the device's own reason" },
  { name: "the picture of a moment later", file: TALK, from: "    const shown = sees ? await sight.frame() : null;\n    try {", to: "    let shown: File | null = null;\n    try {", expect: "taken when the person stops talking" },
  { name: "a question is lost with its picture", file: TALK, from: '      if (shown && !picture?.ok) addToast(t("sight.notSent"), "error");\n', to: "      if (shown && !picture?.ok) return;\n", expect: "when it cannot go up the question goes without it" },
  { name: "the sound of the screen is taken too", file: HOOK, from: "getDisplayMedia({ video: true, audio: false })", to: "getDisplayMedia({ video: true, audio: true })", expect: "no sound is taken with it" },
  { name: "it does not say what goes", file: UI, from: '{t("what")}', to: "", expect: "and it says so" },
  { name: "the camera stays open after the conversation", file: TALK, from: "    sight.close();\n", to: "", expect: "it is let go when it is closed" },
  { name: "the browser's own button leaves it drawn", file: HOOK, from: 'got.getVideoTracks()[0]?.addEventListener("ended", close);', to: "", expect: "it is let go when it is closed" },
  { name: "a camera that nobody can close", file: HOOK, from: "if (gone.current) { got.getTracks().forEach((track) => track.stop()); return; }", to: "", expect: "one that opens after the page is gone" },
  { name: "without its switch", file: CHAT, from: "sees={attachments && sees}", to: "sees={attachments}", expect: "only with its switch" },
];

runMutations({ name: "voice-sight", gate: "scripts/tests/voice-sight.test.mjs", targets: [...new Set(MUTANTS.map((m) => m.file))], mutants: MUTANTS });
