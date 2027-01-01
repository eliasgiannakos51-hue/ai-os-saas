/*
 * Mutation tests for meeting-contact.test.mjs.
 *
 * Run: node scripts/tests/meeting-contact.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/meetings/meeting-contact.ts", ROUTE = "src/app/api/meetings/[id]/contact/route.ts", PANEL = "src/components/meetings/meeting-contact.tsx", PAGE = "src/app/dashboard/meetings/page.tsx";
const MUTANTS = [
  { name: "only a name as it is on the card", file: RULES, from: "w.slice(0, Math.max(4, w.length - 2))", to: "w", expect: "a name as it is bent" },
  { name: "accents make another name", file: RULES, from: '.normalize("NFD").replace(/\\p{M}/gu, "")', to: "", expect: "in capitals, without accents" },
  { name: "the last one named on top", file: RULES, from: "b.hits - a.hits || a.i - b.i", to: "a.hits - b.hits || a.i - b.i", expect: "the one named with most of its name" },
  { name: "«ΑΕ» is a name", file: RULES, from: "{ length: Math.max(0, w.length - 3) }, (_, i) => w.slice(0, i + 4)", to: "{ length: Math.max(0, w.length - 1) }, (_, i) => w.slice(0, i + 2)", expect: "a short word names nobody" },
  { name: "the whole summary", file: RULES, from: "sentences.slice(0, 3)", to: "sentences", expect: "the day, the title" },
  { name: "a note without an end", file: RULES, from: '.join("\\n").slice(0, MAX_NOTE).trim();', to: '.join("\\n").trim();', expect: "with no summary it is still a note" },
  { name: "what the card said is gone", file: RULES, from: "return was ? `${now}\\n\\n${was}` : now;", to: "return now;", expect: "what the card said stays" },
  { name: "twice the same", file: RULES, from: " || was === now || was.startsWith(`${now}\\n`)", to: "", expect: "pressed twice it is written once" },
  { name: "a won contact goes back", file: RULES, from: 'stage === null || stage === "new" || stage === "contacted" ? "meeting" : null', to: '"meeting"', expect: "somebody new is «met»" },
  { name: "with Sales closed", file: ROUTE, from: ' || !(await isFeatureOn("finance-sales", user))', to: "", expect: "both switches" },
  { name: "anybody's meeting", file: ROUTE, from: '.eq("id", id).eq("user_id", user.id)', to: '.eq("id", id)', expect: "the meeting and the contact are both theirs" },
  { name: "anybody's contact", file: ROUTE, from: '.select("next_steps, stage").eq("id", body!.leadId as string).eq("user_id", a.userId)', to: '.select("next_steps, stage").eq("id", body!.leadId as string)', expect: "the meeting and the contact are both theirs" },
  { name: "the old reminder is wiped", file: ROUTE, from: "reminder.at ? { remind_at: reminder.at, reminded_at: null } : {}", to: "{ remind_at: reminder.at, reminded_at: null }", expect: "no reminder leaves the one there was" },
  { name: "it chooses between two", file: PANEL, from: "all.filter((c) => c.named).length === 1", to: "all.length > 0", expect: "between two that are named" },
  { name: "on the screen with the switch closed", file: PAGE, from: '(await isFeatureOn("meeting-contact", user)) && (await isFeatureOn("finance-sales", user))', to: "true", expect: "both switches" },
];

runMutations({ name: "meeting-contact", gate: "scripts/tests/meeting-contact.test.mjs", targets: [RULES, ROUTE, PANEL, PAGE], mutants: MUTANTS });
