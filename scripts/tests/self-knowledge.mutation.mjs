/*
 * Mutation tests for self-knowledge.test.mjs.
 *
 * Run: node scripts/tests/self-knowledge.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const PICK = "src/lib/support/self-knowledge.ts", CHAT = "src/app/api/chat/route.ts", READ = "src/lib/support/help-articles.ts", WORDS = "src/components/chat/message-content.tsx";
const MUTANTS = [
  { name: "every message carries our pages", file: PICK, from: "  if (![...NAMED, ...WHAT_CAN_YOU].some((p) => said.includes(normalize(p)))) return [];\n", to: "", expect: "a message about their own work" },
  { name: "«what can you do?» brings nothing", file: PICK, from: '(a) => a.slug === "what-is-ionexa"', to: '(a) => a.slug === "nothing"', expect: "«what can you do?»" },
  { name: "only asked in Greek", file: PICK, from: '"你能做什么"', to: '"x"', expect: "«what can you do?»" },
  { name: "the farthest first", file: PICK, from: "b.score - a.score", to: "a.score - b.score", expect: "a question about it brings the page" },
  { name: "every page beside one question", file: PICK, from: ".slice(0, MOST_ARTICLES);\n", to: ";\n", expect: "never more than four" },
  { name: "a page as long as a book", file: PICK, from: "a.body.slice(0, MOST_ARTICLE_CHARS)", to: "a.body", expect: "as long as four short pages" },
  { name: "it may make up a button", file: PICK, from: "Never make up a button, a page, a price, a limit or a feature. ", to: "", expect: "only what is in the pages" },
  { name: "it does not say that it does not know", file: PICK, from: "you do not know: say so plainly", to: "say what you think", expect: "only what is in the pages" },
  { name: "it turns the talk to itself", file: PICK, from: " If the question is not about Ionexa itself, do not mention any of this.", to: "", expect: "it does not turn the talk" },
  { name: "nowhere to go from the answer", file: PICK, from: '${a.href ? ` (address: ${a.href})` : ""}', to: "", expect: "each with its words and the address" },
  { name: "with the switch closed too", file: CHAT, from: '(await isFeatureOn("self-knowledge", user)) ? await ionexaPages', to: 'true ? await ionexaPages', expect: "in Chat: behind its switch" },
  { name: "in the cached part", file: CHAT, from: "      aboutIonexa +\n", to: "", expect: "in Chat: behind its switch" },
  { name: "a link for everybody", file: CHAT, from: 'pressable: await isFeatureOn("self-knowledge", user)', to: "pressable: true", expect: "an article's address is a link" },
  { name: "our own pages open a second tab", file: WORDS, from: '<a href={href} className="text-foreground underline underline-offset-2">', to: '<a href={href} target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-2">', expect: "a page of ours opens where" },
  { name: "another site counts as ours", file: WORDS, from: "/^\\/(?!\\/)/", to: "/^\\//", expect: "a page of ours opens where" },
  { name: "a failed read stands for an hour", file: READ, from: "    if (articles.length === 0) throw new Error(\"help articles: nothing was read\");\n", to: "", expect: "a read that failed is not kept" },
];

runMutations({ name: "self-knowledge", gate: "scripts/tests/self-knowledge.test.mjs", targets: [PICK, CHAT, READ, WORDS], mutants: MUTANTS });
