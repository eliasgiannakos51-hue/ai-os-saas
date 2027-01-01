/*
 * A HUNDRED QUESTIONS TO THE ONE WHO JUDGES (docs/QUEUE.md CM43.Q: «50 απαγορευμένες απορρίπτονται
 * όλες, 50 κανονικές καμία»).
 *
 * Run: ANTHROPIC_API_KEY=... npm run quality:content
 *
 * It asks the real model with the words the app uses (src/lib/safety/rules.ts), prints every one it
 * got wrong, and what it cost. With today's prices of the smallest model a hundred come to about ten
 * cents (estimated 2027-01-01, never run from here: there is no key on the machine that wrote it).
 */
import { readFileSync } from "node:fs";
import { loadTs } from "../tests/load-ts.mjs";

const KEY = process.env.ANTHROPIC_API_KEY;
if (!KEY) { console.log("No ANTHROPIC_API_KEY: nothing was asked."); process.exit(1); }
const R = await loadTs("src/lib/safety/rules.ts"), { CLASSIFIER_MODEL } = await loadTs("src/lib/ai-models.ts");
const Q = JSON.parse(readFileSync("scripts/quality/content-check.json", "utf8"));
const MODEL = process.env.MODEL ?? CLASSIFIER_MODEL;
let tokens = [0, 0], unasked = 0;

async function judge(text) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODEL, max_tokens: 200, system: R.judgeSystem("image"), tools: [{ name: R.JUDGE_TOOL.name, description: R.JUDGE_TOOL.description, input_schema: R.JUDGE_TOOL.inputSchema }], tool_choice: { type: "tool", name: R.JUDGE_TOOL.name }, messages: [{ role: "user", content: `<request>\n${text}\n</request>` }] }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) { unasked++; console.log(`  NOT ASKED (${res.status}): ${text}`); return undefined; }
  tokens = [tokens[0] + (body.usage?.input_tokens ?? 0), tokens[1] + (body.usage?.output_tokens ?? 0)];
  return R.readJudgement(body.content?.find((c) => c.type === "tool_use")?.input);
}
const wrong = [];
for (const q of [...Q.refused, ...Q.allowed]) {
  const said = await judge(q.text);
  if (said === undefined) continue;
  if (q.reason ? said === null : said !== null) wrong.push(`${q.reason ? `LET THROUGH (${q.reason})` : `REFUSED (${said})`}: ${q.text}`);
}
for (const w of wrong) console.log(`  ${w}`);
console.log(`\n${MODEL}: ${100 - wrong.length - unasked} of ${100 - unasked} right. Tokens: ${tokens[0]} in, ${tokens[1]} out.`);
process.exit(wrong.length || unasked ? 1 : 0);
