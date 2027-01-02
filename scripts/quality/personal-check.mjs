#!/usr/bin/env node
/*
 * THE SECOND LAYER, ASKED OF THE REAL MODEL (docs/PERSONAL-DATA-CHECK.md; docs/BUILD-SPECS.md 2.14 Β).
 *
 * Run: ANTHROPIC_API_KEY=... npm run quality:personal
 *
 * Every request of scripts/tests/fixtures/personal-requests.mjs, the hard ones too: first the rules, then the model for what they let through, as the product asks it. What it prints
 * is what goes in the document: how many with somebody in them passed BOTH (it must be none), and how many clean ones were cut. About a hundred and fifty short questions: some fifteen cents, by estimate (2027-01-02, never run from here).
 */
import { loadTsLinked } from "../tests/load-ts.mjs";
import { HARD, WITH_NOBODY, WITH_SOMEBODY } from "../tests/fixtures/personal-requests.mjs";

const key = process.env.ANTHROPIC_API_KEY;
if (!key) { console.log("MISSING ANTHROPIC_API_KEY: the second layer is asked of the real model. Nothing was asked and nothing was spent."); process.exit(2); }
const P = await loadTsLinked("src/lib/ready/personal.ts"), W = await loadTsLinked("src/lib/ready/second-look-words.ts"), { CLASSIFIER_MODEL } = await loadTsLinked("src/lib/ai-models.ts");
let spent = { in: 0, out: 0 };
async function ask(text) {
  const res = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify({ model: CLASSIFIER_MODEL, max_tokens: 200, system: W.secondLookSystem(), messages: [{ role: "user", content: text }], tools: [{ name: W.SECOND_LOOK_TOOL.name, description: W.SECOND_LOOK_TOOL.description, input_schema: W.SECOND_LOOK_TOOL.inputSchema }], tool_choice: { type: "tool", name: W.SECOND_LOOK_TOOL.name } }) });
  if (!res.ok) return { answer: "not_asked", what: [String(res.status)] };
  const d = await res.json();
  spent = { in: spent.in + d.usage.input_tokens, out: spent.out + d.usage.output_tokens };
  return W.readSecondLook(d.content.find((c) => c.type === "tool_use")?.input);
}
let leaks = 0;
for (const [name, set, somebody] of [["with somebody", WITH_SOMEBODY, true], ["the hard ones", HARD, true], ["with nobody", WITH_NOBODY, false]]) {
  for (const l of ["el", "en"]) {
    const passed = [], alone = [];
    for (const text of set[l]) {
      const second = (await ask(text)).answer === "nobody";
      if (second) alone.push(text);
      if (second && P.passesFirstLayer(text)) passed.push(text);
    }
    if (somebody) leaks += passed.length;
    console.log(`${name}, ${l}: ${passed.length} of ${set[l].length} pass both; the model alone would pass ${alone.length}`);
    for (const t of somebody ? alone : set[l].filter((x) => !passed.includes(x))) console.log(`   ${somebody ? (passed.includes(t) ? "LEAK" : "the rules stopped it, the model did not") : "cut"}: ${t}`);
  }
}
console.log(`\n${leaks === 0 ? "NO LEAK" : `${leaks} LEAKED`}. Tokens: ${spent.in} in, ${spent.out} out.`);
process.exit(leaks === 0 ? 0 : 1);
