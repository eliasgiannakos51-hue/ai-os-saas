/*
 * Mutation tests for own-helpers.test.mjs.
 *
 * Run: node scripts/tests/own-helpers.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/helpers/helper.ts", LOAD = "src/lib/helpers/load.ts", ROUTE = "src/app/api/helpers/route.ts", CHAT = "src/app/api/chat/route.ts", SPACE = "src/components/chat/chat-workspace.tsx", DESK = "src/components/helpers/helpers-desk.tsx";
const MUTANTS = [
  { name: "a password is kept", file: RULES, from: "if (!text || !carriesSecret(text)) return text;", to: "return text;", expect: "a line with a password is taken out" },
  { name: "a helper with no job", file: RULES, from: "return name && does ?", to: "return name ?", expect: "nothing without a name or without a job" },
  { name: "ten documents", file: RULES, from: "))].slice(0, MAX_HELPER_DOCS);", to: "))];", expect: "everything has an end" },
  { name: "every document whole", file: RULES, from: "Math.min(MAX_DOC_CHARS, left)", to: "Infinity", expect: "five long documents fit" },
  { name: "a cut one looks whole", file: RULES, from: '${d.cut ? " (only its beginning is here; say so if the answer may be further on)" : ""}', to: "", expect: "five long documents fit" },
  { name: "a document gives orders", file: RULES, from: "wrapUntrusted(d.text)", to: "d.text", expect: "its documents are information" },
  { name: "it is an accountant", file: RULES, from: "never claim to be a human or a licensed accountant, lawyer, doctor or other professional", to: "may say what you like about yourself", expect: "it stands under every rule" },
  { name: "it may make up a figure", file: RULES, from: " Never make up a figure, a date, a name or a rule.", to: "", expect: "what it was not given" },
  { name: "the browser changes who it is in the middle", file: LOAD, from: 'id = typeof data?.helper_id === "string" ? data.helper_id : null;', to: 'id = typeof data?.helper_id === "string" ? data.helper_id : asked;', expect: "a talk keeps the helper" },
  { name: "forgotten at the second message", file: CHAT, from: "...(helper ? { helper_id: helper.id } : {})", to: "...{}", expect: "a talk keeps the helper" },
  { name: "anybody's helper", file: LOAD, from: '.eq("id", id).eq("user_id", userId)', to: '.eq("id", id)', expect: "only their own helper" },
  { name: "with the switch closed too", file: CHAT, from: '!mentorMode && (await isFeatureOn("own-helpers", user)) ?', to: "!mentorMode ?", expect: "behind its switch" },
  { name: "our prices for theirs", file: CHAT, from: "if (cannedMatch && !helper) {", to: "if (cannedMatch) {", expect: "no article of ours" },
  { name: "paid in full at every message", file: CHAT, from: "      helperWords +\n", to: "", expect: "its words are cached" },
  { name: "the next talk is with it too", file: SPACE, from: "    setHelperId(null);\n", to: "", expect: "a new talk is a plain one" },
  { name: "half a question is sent", file: SPACE, from: "if (!/[:：]\\s*$/.test(ask)) return void handleSend(ask);", to: "return void handleSend(ask);", expect: "a question that ends with" },
  { name: "somebody else's document", file: ROUTE, from: "knows = read.body.knows.filter((k) => theirs.has(k));", to: "knows = read.body.knows;", expect: "somebody else's document is dropped" },
  { name: "over somebody else's helper", file: ROUTE, from: '.update(row).eq("id", id).eq("user_id", a.userId)', to: '.update(row).eq("id", id)', expect: "only the server writes" },
  { name: "deleted at the first press", file: DESK, from: "    if (sure !== id) return setSure(id);\n", to: "", expect: "a helper that is deleted" },
  { name: "nobody says that documents cost", file: DESK, from: 't("knowsWhy", { count: MAX_HELPER_DOCS })', to: 't("untitled")', expect: "that its documents cost" },
];

runMutations({ name: "own-helpers", gate: "scripts/tests/own-helpers.test.mjs", targets: [RULES, LOAD, ROUTE, CHAT, SPACE, DESK], mutants: MUTANTS });
