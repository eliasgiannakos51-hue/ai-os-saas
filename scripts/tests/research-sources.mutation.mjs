/*
 * Mutation tests for research-sources.test.mjs.
 *
 * Run: node scripts/tests/research-sources.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/research/unsourced.ts", ARTICLE = "src/components/research/report-article.tsx", ASK = "src/lib/research/research.ts", PAGE = "src/app/dashboard/deep-research/page.tsx";
const MUTANTS = [
  { name: "a cited figure is marked", file: RULES, from: "!CITED.test(sentence) && ", to: "", expect: "cited before the stop or after it" },
  { name: "a source after the stop is the next one's", file: RULES, from: "    if (after) to += after[0].length;\n", to: "", expect: "cited before the stop or after it" },
  { name: "every sentence is marked", file: RULES, from: " && FIGURE.test(", to: " && /./.test(", expect: "a sentence with no figure" },
  { name: "«3 λόγοι» is a figure", file: RULES, from: "|\\d[\\d.,]*\\d/iu", to: "|\\d/iu", expect: "a sentence with no figure" },
  { name: "a list's number is a figure", file: RULES, from: '.replace(/^\\s*(?:[-*+]|\\d{1,2}[.)])\\s+/, "")', to: "", expect: "the number of a list" },
  { name: "a heading is a sentence", file: RULES, from: "Boolean(line.trim()) && !/^\\s*(?:#|\\||```|>?\\s*---)/.test(line)", to: "Boolean(line.trim())", expect: "the number of a list" },
  { name: "«δισ.» ends a sentence", file: RULES, from: "    if (NO_END.test(line.slice(0, m.index))) continue;\n", to: "", expect: "a stop inside a number or an abbreviation" },
  { name: "only where a stop is a dot", file: RULES, from: "|[。！？]/gu", to: "/gu", expect: "in scripts that end a sentence otherwise" },
  { name: "the estimate is marked too", file: ARTICLE, from: 'marks && label !== "estimate" ? markUnsourced', to: "marks ? markUnsourced", expect: "a section that is an estimate" },
  { name: "with the switch closed", file: PAGE, from: 'marks={await isFeatureOn("research-sources", user)}', to: "marks", expect: "a section that is an estimate" },
  { name: "only in Greek", file: RULES, from: " || GREECE.test(topic)", to: "", expect: "in Greek, or about Greece" },
  { name: "a rule without its date", file: RULES, from: " Say what date a rule or a figure is from.", to: "", expect: "the state's own pages first" },
  { name: "the searcher is not told", file: ASK, from: "questionSystemPrompt(params.language, params.topic)", to: "questionSystemPrompt(params.language)", expect: "the searcher is told" },
];

runMutations({ name: "research-sources", gate: "scripts/tests/research-sources.test.mjs", targets: [RULES, ARTICLE, ASK, PAGE], mutants: MUTANTS });
