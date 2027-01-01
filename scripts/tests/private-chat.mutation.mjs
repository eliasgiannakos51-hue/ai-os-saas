/*
 * Mutation tests for private-chat.test.mjs.
 *
 * Run: node scripts/tests/private-chat.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/chat/private.ts", ROUTE = "src/app/api/chat/private/route.ts", SCREEN = "src/components/chat/private-chat.tsx", PAGE = "src/app/dashboard/chat/page.tsx", COLUMN = "src/components/chat/conversation-column.tsx";
const MUTANTS = [
  { name: "the question is kept", file: ROUTE, from: "    return step.ok ? NextResponse.json(", to: '    await supabase.from("chat_messages").insert({ content: question });\n    return step.ok ? NextResponse.json(', expect: "the route names no table" },
  { name: "the charge carries the question", file: ROUTE, from: "metadata: { turns: talk.length }", to: "metadata: { turns: talk.length, question }", expect: "the charge carries how many turns" },
  { name: "the log carries the question", file: ROUTE, from: 'logApiError("/api/chat/private", err, { userId: user.id })', to: 'logApiError("/api/chat/private", err, { userId: user.id, request })', expect: "a fault is logged without them" },
  { name: "the browser keeps it", file: SCREEN, from: "    add({ role: \"user\", text }); setSending(true);", to: "    localStorage.setItem(\"talk\", text); add({ role: \"user\", text }); setSending(true);", expect: "not in the browser's storage" },
  { name: "nobody says what stays", file: SCREEN, from: 'why: t("why")', to: 'why: t("heading")', expect: "what stays and who writes" },
  { name: "without the rules", file: ROUTE, from: "languageNameFor(locale), AI_CONDUCT_EL)", to: 'languageNameFor(locale), "")', expect: "the model follows the rules" },
  { name: "another voice is read", file: RULES, from: '(o?.role !== "user" && o?.role !== "assistant") || !text', to: "!text", expect: "nothing else is read" },
  { name: "as long as somebody likes", file: RULES, from: ' || last.text.length > MAX_PRIVATE_WORDS) return null', to: ") return null", expect: "nothing else is read" },
  { name: "all of it, each time", file: RULES, from: " && chars + all[from - 1].text.length <= MAX_PRIVATE_TALK", to: "", expect: "a long talk leaves its oldest behind" },
  { name: "it begins with an answer", file: RULES, from: '  while (all[from].role !== "user") from++;\n', to: "", expect: "begins with the person" },
  { name: "two questions in a row", file: RULES, from: "if (was?.role === t.role) was.text", to: "if (false) was.text", expect: "two questions in a row are one" },
  { name: "what went wrong is sent as said", file: SCREEN, from: "talk.filter((x) => !x.trouble)", to: "talk", expect: "what went wrong is read by the person" },
  { name: "not charged by what it used", file: ROUTE, from: '        costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);\n', to: "", expect: "charged like any answer" },
  { name: "the way in for everybody", file: COLUMN, from: "{privateTalk && (", to: "{(", expect: "behind its switch" },
  { name: "the page for everybody", file: PAGE, from: 'searchParams.private === "1" && (await isFeatureOn("private-chat", user))', to: 'searchParams.private === "1"', expect: "its own screen opens before" },
];

runMutations({ name: "private-chat", gate: "scripts/tests/private-chat.test.mjs", targets: [RULES, ROUTE, SCREEN, PAGE, COLUMN], mutants: MUTANTS });
