/*
 * Mutation tests for team-comments.test.mjs.
 *
 * Run: node scripts/tests/team-comments.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/team/comments.ts", STORE = "src/lib/team/comments-store.ts", ROUTE = "src/app/api/team/comments/route.ts", SPACE = "src/lib/team/space.ts", UI = "src/components/team/team-comments.tsx";
const MUTANTS = [
  { name: "on a part that is not there", file: RULES, from: 'return part === "" || known ?', to: "return part !== undefined ?", expect: "on a part that is there" },
  { name: "an answer to an answer goes one step in", file: RULES, from: "replyTo: on.replyTo ?? on.id", to: "replyTo: on.id", expect: "an answer stands where the first word stands" },
  { name: "nothing is a comment", file: RULES, from: "  if (!body) return null;\n", to: "", expect: "no empty words" },
  { name: "what is settled stays on top", file: RULES, from: "Number(Boolean(a.doneAt)) - Number(Boolean(b.doneAt)) || by(a, b)", to: "by(a, b)", expect: "what is settled last" },
  { name: "what was said of a part that is gone is lost", file: RULES, from: '(c.partName && same.length === 1 ? same[0].key : "")', to: "c.part", expect: "a part that is gone is with the whole" },
  { name: "what was said of one section stands beside another", file: RULES, from: "parts.filter((p) => p.name.trim().slice(0, 120) === c.partName)", to: "parts.filter((p) => p.key === c.part || p.name.trim().slice(0, 120) === c.partName)", expect: "a section that moved takes its comments along" },
  { name: "Άννα hears what is for Άννα Μαρία", file: RULES, from: ".sort((a, b) => b.name.length - a.name.length)", to: "", expect: "the longest name that fits" },
  { name: "Άννα hears what is for Ανναμπέλα", file: RULES, from: "/[\\p{L}\\p{N}]/u.test(next) || ", to: "", expect: "the longest name that fits" },
  { name: "an address is somebody", file: RULES, from: ' || /[\\p{L}\\p{N}._-]/u.test(rest[i - 1] ?? " ")', to: "", expect: "the longest name that fits" },
  { name: "one hears oneself", file: RULES, from: "id !== o.author && ", to: "", expect: "never oneself" },
  { name: "somebody who left still hears", file: RULES, from: " && o.people.includes(id)", to: "", expect: "somebody who has left the team" },
  { name: "a bell for every word", file: STORE, from: 'if (!to.named && !(await checkRateLimit({ scope: "team_comment_bell", identifier: `${item.id}:${to.id}`, maxAttempts: 1, windowMinutes: 10 })).allowed) continue;', to: "", expect: "ten comments in a row ring once" },
  { name: "whoever only looks writes", file: SPACE, from: 'viewer: ["see"]', to: 'viewer: ["see", "comment"]', expect: "everybody but the one who only looks" },
  { name: "the route does not ask", file: ROUTE, from: '  if (!may(team.standing, "comment")) return no("not_allowed", 403);\n', to: "", expect: "everybody but the one who only looks" },
  { name: "anybody takes back anything", file: ROUTE, from: 'may(a.team.standing, "take_back_any"))', to: "true)", expect: "one's own words are taken back by oneself" },
  { name: "another team's words", file: STORE, from: 'looked = admin.from("team_comments").select("id").eq("id", id).eq("owner_id", ownerId)', to: 'looked = admin.from("team_comments").select("id").eq("id", id)', expect: "nothing is read or written without the number" },
  { name: "signed by whoever the browser says", file: STORE, from: "user_id: user.id, author, body: said.body", to: "user_id: user.id, author: String((raw as { author?: string }).author ?? author), body: said.body", expect: "who wrote it is the server's word" },
  { name: "settled, whatever is answered", file: STORE, from: "if (said.replyTo) await admin", to: "if (!said) await admin", expect: "an answer opens again" },
  { name: "nobody knows what it was about", file: UI, from: 't("wasOn", { part: c.partName })', to: "c.author", expect: "says what it was about" },
];

runMutations({ name: "team-comments", gate: "scripts/tests/team-comments.test.mjs", targets: [RULES, STORE, ROUTE, SPACE, UI], mutants: MUTANTS });
