/*
 * Mutation tests for research-together.test.mjs.
 *
 * Run: node scripts/tests/research-together.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const T = "src/lib/research/together.ts", RUN = "src/lib/research/run-research.ts";
const MUTANTS = [
  { name: "all of them at once", file: T, from: "left.slice(0, Math.max(1, p.atOnce))", to: "left", expect: "three at once and no more" },
  { name: "what is left is counted and not read", file: T, from: "    return n === 0;\n  });", to: "    return n === 0;\n  }).slice(0).reverse().slice(findings.length ? 1 : 0).reverse();", expect: "three at once and no more" },
  { name: "a question asked twice is answered once", file: T, from: "if (n > 0) had.set(q.question, n - 1);", to: "", expect: "a question that the plan has twice" },
  { name: "Stop is not asked", file: T, from: "    if (stop !== null) return stop;\n", to: "", expect: "Stop is asked before each round" },
  { name: "one that falls is not said", file: T, from: "    if (failed) throw failed.reason;\n", to: "", expect: "when one falls, the others" },
  { name: "asked for ever", file: T, from: 'if (next.length >= left.length) throw new Error("research: a round of questions left no answer");', to: "if (next.length >= left.length) return null;", expect: "a question that leaves no answer" },
  { name: "the report is written in the order they came", file: T, from: "[...findings].sort((a, b) => questions.findIndex((q) => q.question === a.question) - questions.findIndex((q) => q.question === b.question))", to: "[...findings]", expect: "whichever is ready first is kept first" },
  { name: "without its switch", file: RUN, from: "reportOwner?.user && (await isFeatureOn(\"research-parallel\", reportOwner.user)) ? QUESTIONS_AT_ONCE : 1", to: "QUESTIONS_AT_ONCE", expect: "only with its switch" },
  { name: "the costs of two are mixed", file: RUN, from: "        costs: own,\n", to: "        costs,\n", expect: "each question keeps its own account" },
  { name: "two writes at the same moment", file: RUN, from: "      writing = writing.then(() => persist());\n      await writing;", to: "      await persist();", expect: "two that finish together" },
];

runMutations({ name: "research-together", gate: "scripts/tests/research-together.test.mjs", targets: [T, RUN], mutants: MUTANTS });
