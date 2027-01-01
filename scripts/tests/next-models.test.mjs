/*
 * THE NEWER MODELS, ASKED THE WAY THEY TAKE IT, AND THE ONES OF TODAY WHEN THEY DO NOT ANSWER
 * (src/lib/ai/next/; the switch "next-models"). The exchange itself is scripts/tests/next-models.itest.mjs.
 *
 * Run: node scripts/tests/next-models.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const bare = (p) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const N = await loadTs("src/lib/ai/next/next-models.ts"), M = await loadTs("src/lib/billing/model-pricing.ts"), T = await loadTs("src/lib/ai/model-retirements.ts"), A = await loadTs("src/lib/ai-models.ts");

console.log("== 1. which ones ==");
const named = Object.entries(N.NEXT_MODELS);
check("each model this app asks for has the one that comes after it", [A.CHAT_MODEL, A.WEBSITE_BUILDER_MODEL, A.CLASSIFIER_MODEL].every((m) => N.nextOf(m)) && N.nextOf("claude-opus-4-6") && N.nextOf("openai/gpt-6-sol") === null, named);
check("the later one has a price of its own, and is not one that is turned off", named.every(([, n]) => M.isKnownModel(n.id) && !T.MODEL_RETIREMENTS.some((r) => r.gone && r.model === n.id)));
check("the price of a long prompt is the price of a long prompt", Math.abs(M.priceUsage({ input_tokens: 100_001, output_tokens: 1_000_000 }, "claude-haiku-5-5").usdCost - (0.1 * 0.100001 + 0.5) * 5) < 1e-9 && Math.abs(M.priceUsage({ input_tokens: 90_000, cache_read_input_tokens: 9_000, output_tokens: 0 }, "claude-haiku-5-5").usdCost - (0.009 + 0.00009)) < 1e-9 && Math.abs(M.priceUsage({ input_tokens: 90_000, cache_read_input_tokens: 20_000, output_tokens: 0 }, "claude-haiku-5-5").usdCost - (0.009 + 0.0002) * 5) < 1e-9);

console.log("\n== 2. the same request, as they take it ==");
const tool = { name: "make_plan", input_schema: { type: "object" } }, asked = { model: "claude-sonnet-4-6", max_tokens: 4_000, temperature: 0, system: [{ type: "text", text: "Είσαι…", cache_control: { type: "ephemeral" } }], tools: [tool], tool_choice: { type: "tool", name: "make_plan" }, messages: [{ role: "user", content: "x" }] }, before = JSON.stringify(asked);
const sonnet = N.asNext(asked, N.nextOf("claude-sonnet-4-6"));
check("no temperature, no thinking field, and a tool is asked for and not forced", !("temperature" in sonnet) && !("thinking" in sonnet) && sonnet.tool_choice.type === "auto" && sonnet.model === "claude-sonnet-5-6", sonnet);
check("the tool is named in words, after what is cached", sonnet.system.length === 2 && JSON.stringify(sonnet.system[0]) === JSON.stringify(asked.system[0]) && sonnet.system[1].text.includes("make_plan") && !sonnet.system[1].cache_control);
check("there is room to think on top of the answer, and it is told how much to", sonnet.max_tokens === 5_400 + 4_000 && sonnet.output_config.effort === "medium");
const small = N.asNext({ ...asked, max_tokens: 500 }, N.nextOf("claude-sonnet-4-6")), big = N.asNext({ ...asked, max_tokens: 120_000 }, N.nextOf("claude-sonnet-4-6"));
check("a short answer thinks little, and none asks for more than there is", small.output_config.effort === "low" && small.max_tokens === 675 + 2_000 && big.max_tokens === N.MOST_OUTPUT);
const haiku = N.asNext({ ...asked, model: "claude-haiku-4-5" }, N.nextOf("claude-haiku-4-5"));
check("the small one does as it is told: the tool, and no thinking", haiku.tool_choice.name === "make_plan" && haiku.thinking.type === "disabled" && !("temperature" in haiku) && !("output_config" in haiku) && haiku.max_tokens === 5_400 && haiku.system.length === 1);
const words = N.asNext({ model: "claude-sonnet-4-6", max_tokens: 900, system: "Σύντομα.", messages: asked.messages }, N.nextOf("claude-sonnet-4-6"));
check("a request without tools says nothing of them", !("tool_choice" in words) && words.system.length === 1 && words.system[0].text === "Σύντομα.");
check("«any» names them all", N.insisted({ tool_choice: { type: "any" }, tools: [tool, { name: "stop" }] }) === "make_plan ή stop" && N.insisted({ tool_choice: { type: "auto" }, tools: [tool] }) === null);
check("the request that came in is as it was", JSON.stringify(asked) === before);

console.log("\n== 3. when the older one is asked ==");
const use = (name) => ({ type: "tool_use", name });
check("without the tool it was asked for, or with half of it", N.cameWithout(asked, { content: [{ type: "text" }], stop_reason: "end_turn" }) && N.cameWithout(asked, { content: [use("other")], stop_reason: "tool_use" }) && N.cameWithout(asked, { content: [use("make_plan")], stop_reason: "max_tokens" }) && !N.cameWithout(asked, { content: [{ type: "thinking" }, use("make_plan")], stop_reason: "tool_use" }));
check("a refusal is an answer, and is not asked of an older one in its place", !N.cameWithout(asked, { content: [], stop_reason: "refusal" }) && !N.cameEmpty({ content: [], stop_reason: "refusal" }));
check("all its room spent thinking is no answer", N.cameEmpty({ content: [{ type: "thinking" }], stop_reason: "max_tokens" }) && !N.cameEmpty({ content: [{ type: "text" }], stop_reason: "max_tokens" }));
check("whoever pressed «Σταμάτα» is not answered by another", !N.worthTheOlder(new Error("x"), true) && !N.worthTheOlder(Object.assign(new Error("x"), { name: "APIUserAbortError" }), false) && N.worthTheOlder(Object.assign(new Error("x"), { status: 400 }), false));
const talk = bare("src/lib/ai/next/talker.ts");
check("once words have reached a person there is no second text", (talk.match(/this\.wrote \|\|/g) ?? []).length === 2);
check("what went wrong is written down by name", (talk.match(/\blost\(/g) ?? []).length >= 4 && /logApiError\("ai:next-model"/.test(talk));

console.log("\n== 4. who speaks to them ==");
check("the switch is read for the account, and no answer about it means today's models", /isFeatureOn\("next-models", data\.user\)/.test(bare("src/lib/ai/next/uses-next.ts")) && /let on = false;/.test(bare("src/lib/ai/next/uses-next.ts")));
check("the router, Chat and the Site builder", /newer: true/.test(bare("src/lib/ai/providers/complete.ts")) && /talker\(new Anthropic\(\{ apiKey: call\.apiKey \}\), call\.newer === true\)/.test(bare("src/lib/ai/providers/adapters/anthropic.ts")) && /talker\(new Anthropic\(\{ apiKey \}\), await usesNext\(user\.id\)\)/.test(bare("src/app/api/chat/route.ts")) && !/= new Anthropic\(/.test(bare("src/lib/website-builder.ts")));
const builders = ["src/app/api/websites/edit/route.ts", "src/app/api/websites/generate/route.ts", "src/app/api/websites/generate/process/route.ts", "src/lib/agents/agent-tool-executor.ts"], calls = builders.flatMap((f) => [...bare(f).matchAll(/await ([^;]{0,60}?)(generateWebsiteHtml|editWebsiteHtml|classifyWebsiteDescription)\(/g)].map((m) => [f, m[1]]));
check("every call that writes a site says whose it is", calls.length === 5 && calls.every(([, lead]) => /^speakingFor\((user\.id|userId), \(\) => $/.test(lead)), calls);
process.exit(end() > 0 ? 1 : 0);
