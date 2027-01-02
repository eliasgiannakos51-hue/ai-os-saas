/*
 * THREE QUESTIONS OF A RESEARCH AT THE SAME MOMENT (docs/QUEUE.md 3.4; the switch "research-parallel").
 *
 * Run: node scripts/tests/research-together.test.mjs
 *
 * lib/research/together.ts runs here with questions that take their time: how many are out at once, what is left when a server stops
 * in the middle of a round, and that with the switch closed it is one after the other, as it was.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const R = await loadTs("src/lib/research/together.ts"), { CostAccumulator } = await loadTs("src/lib/billing/cost-accumulator.ts"), run = stripComments(readFileSync("src/lib/research/run-research.ts", "utf8")), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plan = ["α", "β", "γ", "δ", "ε"].map((question) => ({ question, why: "" })), names = (l) => l.map((x) => x.question).join("");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** One research: each question takes the time it is given, and what happened is written down in order. */
async function go({ atOnce, took = {}, findings = [], stopAfter = Infinity, throws = null, empty = false, questions = plan }) {
  const seen = { out: 0, most: 0, rounds: 0, asked: [] }, began = performance.now();
  const result = await R.askTogether({
    questions, findings, atOnce,
    before: async () => (seen.rounds++ >= stopAfter ? "stopped" : null),
    ask: async (q) => {
      seen.asked.push(q.question); seen.most = Math.max(seen.most, ++seen.out);
      await wait(took[q.question] ?? 30);
      seen.out--;
      if (throws === q.question) throw new Error("the line fell");
      if (!empty) findings.push({ question: q.question });
    },
  }).catch((e) => e);
  return { ...seen, result, findings, ms: performance.now() - began };
}

console.log("\n== 1. together ==");
const three = await go({ atOnce: R.QUESTIONS_AT_ONCE, took: { α: 90, β: 60, γ: 30, δ: 30, ε: 30 } });
check("three at once and no more, and every question once", three.most === 3 && three.asked.slice().sort().join("") === "αβγδε" && three.findings.length === 5 && three.result === null, three);
check("whichever is ready first is kept first, and the report is written in the order of the plan", names(three.findings) !== "αβγδε" && names(R.inPlanOrder(plan, three.findings)) === "αβγδε", names(three.findings));
const one = await go({ atOnce: 1, took: { α: 90, β: 60, γ: 30, δ: 30, ε: 30 } });
check("with the switch closed, one after the other in the plan's order", one.most === 1 && names(one.findings) === "αβγδε" && one.rounds === 5);
check("and together it takes much less than one after the other", three.ms < one.ms * 0.85, [Math.round(three.ms), Math.round(one.ms)]);

console.log("\n== 2. what is left ==");
check("a server that stopped with the second missing goes on with the second, and asks nobody again", names(R.leftOf(plan, [{ question: "α" }, { question: "γ" }])) === "βδε" && same((await go({ atOnce: 3, findings: [{ question: "α" }, { question: "γ" }] })).asked.sort(), ["β", "δ", "ε"]));
check("a question that the plan has twice is answered twice", names(R.leftOf([...plan, { question: "α" }], [{ question: "α" }])) === "βγδεα".split("").sort((a, b) => "βγδεα".indexOf(a) - "βγδεα".indexOf(b)).join(""));
const stopped = await go({ atOnce: 3, stopAfter: 1 });
check("Stop is asked before each round, and what was answered stays", stopped.result === "stopped" && stopped.findings.length === 3 && stopped.asked.length === 3);
const fell = await go({ atOnce: 3, throws: "α", took: { α: 10, β: 60, γ: 60 } });
check("when one falls, the others of its round are waited for and kept, and then it is said", fell.result instanceof Error && fell.findings.length === 2 && fell.asked.length === 3, fell.findings);
check("a question that leaves no answer is not asked for ever", (await go({ atOnce: 3, empty: true })).result instanceof Error);

console.log("\n== 3. in the run ==");
check("only with its switch, asked of whoever the report is for", /reportOwner\?\.user && \(await isFeatureOn\("research-parallel", reportOwner\.user\)\) \? QUESTIONS_AT_ONCE : 1/.test(run));
const costs = new CostAccumulator(), put = (usd) => { const own = new CostAccumulator(); own.recordExternal("generation", { provider: "x", usdCost: usd, units: 1, unit: "call" }); own.recordExternal("web_search", { provider: "x", usdCost: usd, units: 1, unit: "call" }); return own; };
for (const own of [put(1), put(2)]) for (const e of own.snapshot()) costs.addBreakdown(e.stage, e.model, e.usage);
check("each question keeps its own account until it is done, so that no step is priced with another's", same(costs.snapshot().map((e) => e.usage.usdCost), [1, 1, 2, 2]) && /const own = new CostAccumulator\(\);[\s\S]{0,260}costs: own,/.test(run) && /for \(const e of own\.snapshot\(\)\) costs\.addBreakdown\(e\.stage, e\.model, e\.usage\);/.test(run));
check("two that finish together are written one after the other", /writing = writing\.then\(\(\) => persist\(\)\);\s*await writing;/.test(run));
check("the writer reads the answers as the plan had them", /findings: inPlanOrder\(questions, findings\),/.test(run));
check("what has no answer at the last chunk is the ones that are left, and not the last ones", /for \(const remaining of leftOf\(questions, findings\)\)/.test(run) && !/questions\.slice\(answered\)|questions\[answered\]/.test(run));
process.exit(end() > 0 ? 1 : 0);
