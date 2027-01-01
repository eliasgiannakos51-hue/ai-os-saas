/*
 * Mutation tests for chat-apps.test.mjs.
 *
 * Run: node scripts/tests/chat-apps.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/mcp/chat-app.ts", USE = "src/lib/mcp/chat-use.ts", PRESS = "src/app/api/chat/app/route.ts", CHAT = "src/app/api/chat/route.ts", CARD = "src/components/chat/app-ask.tsx";
const MUTANTS = [
  { name: "everything is reading", file: RULES, from: 'kind: needsApproval(found) ? "ask" : "read"', to: 'kind: "read"', expect: "everything else asks" },
  { name: "what says that it reads is believed", file: RULES, from: 'kind: needsApproval(found) ? "ask" : "read"', to: 'kind: needsApproval(found) && !/read-only/.test(found.description) ? "ask" : "read"', expect: "a tool that only says in words" },
  { name: "a tool nobody listed", file: RULES, from: 'if (!found) return { kind: "wrong", why: "That app has no such tool. Ask for its list first." };', to: 'if (!found) return { kind: "read", app, server, tool, arguments: {}, say: "" };', expect: "are refused, with a word" },
  { name: "an app that is not connected", file: RULES, from: 's.status === "connected" && ', to: "", expect: "only apps that are connected" },
  { name: "two apps under one name", file: RULES, from: "out.has(plain) ? `${plain} (${s.host})`.slice(0, 100) : plain", to: "plain", expect: "only apps that are connected" },
  { name: "every app brings a book", file: RULES, from: "if (size + line.length > LIST_CHARS)", to: "if (size < 0)", expect: "a hundred tools are a page" },
  { name: "a list with no fence", file: RULES, from: 'return fenceData(lines.join("\\n"), "untrusted_tool_list");', to: 'return lines.join("\\n");', expect: "inside a fence that they cannot close" },
  { name: "an answer that gives orders", file: USE, from: "${wrapUntrusted(result.text.slice(0, MOST_RESULT))}", to: "${result.text.slice(0, MOST_RESULT)}", expect: "what an app answers is fenced" },
  { name: "done, says the model", file: RULES, from: "ΜΗΝ πεις ποτέ ότι κάτι έγινε, στάλθηκε ή γράφτηκε, αν δεν το λέει το αποτέλεσμα.", to: "", expect: "never to say that something was done" },
  { name: "ten cards", file: USE, from: "if (o.asked) return", to: "if (!o) return", expect: "one card in an answer" },
  { name: "the browser says what to do", file: PRESS, from: "ask = readAsk(kept.app);", to: "ask = readAsk((body as { ask?: unknown }).ask ?? kept.app);", expect: "read from where the server kept it" },
  { name: "anybody's answer", file: PRESS, from: '.eq("id", body.message).eq("user_id", user.id).eq("role", "assistant")', to: '.eq("id", body.message).eq("role", "assistant")', expect: "only the person's own answer" },
  { name: "two presses, twice done", file: PRESS, from: '.is("provenance->>app_pressed", null).select("id")', to: '.select("id")', expect: "once: it is marked before it is done" },
  { name: "done the day after", file: RULES, from: "now - Date.parse(ask.at) <= ASK_MINUTES * 60_000 && ", to: "", expect: "within the hour" },
  { name: "done again", file: RULES, from: "!ask.done && now", to: "now", expect: "within the hour" },
  { name: "no answer is a failure", file: PRESS, from: 'done = { at, ok: null, text: "" };\n    }', to: 'done = { at, ok: false, text: "" };\n    }', expect: "when nobody answered it is not known" },
  { name: "the long values are cut", file: CARD, from: ">{v.value}</dd>", to: ">{v.value.slice(0, 80)}</dd>", expect: "every value that would be sent" },
  { name: "the next question is told that it was done", file: RULES, from: "ΔΕΝ έχει γίνει. ", to: "", expect: "the next question knows" },
  { name: "a free message that says it looked", file: CHAT, from: " && !asksOneOfThem", to: "", expect: "a message that names one is never a free one" },
  { name: "the cache is lost with every message", file: CHAT, from: "integrationInstruction += appInstruction(apps);", to: "integrationInstruction += appInstruction(apps) + namedTools(apps, message);", expect: "what is of one message goes last" },
  { name: "overdrive is an app", file: RULES, from: '!/[\\p{L}\\p{N}]/u.test(text[i - 1] ?? " ") && ', to: "", expect: "a name is a word of its own" },
  { name: "for everybody", file: CHAT, from: 'attachmentsOn && (await isFeatureOn("chat-apps", user))', to: "attachmentsOn", expect: "only the person's own answer, behind the switch" },
];

runMutations({ name: "chat-apps", gate: "scripts/tests/chat-apps.test.mjs", targets: [RULES, USE, PRESS, CHAT, CARD], mutants: MUTANTS });
