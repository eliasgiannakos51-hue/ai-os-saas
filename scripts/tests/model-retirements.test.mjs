/*
 * NO MODEL THIS APP ASKS FOR HAS BEEN TURNED OFF (src/lib/ai/model-retirements.ts).
 *
 * The list is a provider's word copied on a day, so this cannot know of a retirement nobody wrote
 * there. What it holds is that one that IS there is not asked for anywhere.
 *
 * Run: node scripts/tests/model-retirements.test.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const R = await loadTs("src/lib/ai/model-retirements.ts"), C = await loadTs("src/lib/ai/providers/catalog.ts"), table = JSON.parse(readFileSync("src/lib/ai/routing/model-table.json", "utf8"));
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.(ts|tsx|json)$/.test(e.name) ? [join(dir, e.name)] : []));
/** Where a model that is gone is still a name: this list, and the price of what was already run with it. */
const ITS_HISTORY = ["src/lib/ai/model-retirements.ts", "src/lib/billing/model-pricing.ts", "src/lib/ai/cached-system.ts"];

const gone = R.MODEL_RETIREMENTS.filter((r) => r.gone), sources = walk("src").filter((f) => !ITS_HISTORY.includes(f)).map((f) => [f, readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")]);
check(`the whole of src is read (${sources.length} files), for ${gone.length} models that are gone`, sources.length > 1500 && gone.length >= 8);
const asked = gone.filter((r) => !r.until).flatMap((r) => sources.filter(([, s]) => s.includes(`"${r.model}"`)).map(([f]) => `${r.model} in ${f}`));
check("none of them is asked for", asked.length === 0, asked);
const until = gone.filter((r) => r.until), voices = readFileSync("src/lib/voice/voice-providers.ts", "utf8"), live = readFileSync("src/lib/voice/live-provider.ts", "utf8");
check(`the ${until.length} that are asked for until their day have something after it`, until.length === 3 && until.every((r) => r.until.length > 40 && sources.some(([, s]) => s.includes(`"${r.instead}"`))) && /if \(params\.diarize && \(response\.status === 400 \|\| response\.status === 404\)\)[\s\S]{0,420}transcribeAudio\(\{ \.\.\.params, diarize: false \}\)/.test(voices) && /response = await ask\(LIVE_TRANSCRIBE_NEXT\)/.test(live));
check("none is a row that the router may choose", gone.every((r) => C.AI_CATALOG.every((m) => m.id !== r.model)));
const ids = new Set(C.AI_CATALOG.map((m) => m.id)), routed = Object.values(table.tiers).flatMap((t) => [t.primary, t.fallback]);
check("every model of the router's table is in the catalog", routed.length === 8 && routed.every((id) => ids.has(id)), routed);
check("the one to use instead is not itself gone", R.MODEL_RETIREMENTS.every((r) => !gone.some((g) => g.model === r.instead)));
check("a day is written as one", R.MODEL_RETIREMENTS.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.gone ?? r.notBefore ?? "") && Boolean(r.gone) !== Boolean(r.notBefore)));
const day = (d) => new Date(`${d}T12:00:00Z`), of = (d, ...m) => R.modelWarnings(m, day(d)).map((w) => `${w.severity} ${w.key}`);
check("the owner is told sixty days ahead, and not before", of("2026-12-01", "claude-sonnet-4-6").length === 0 && of("2026-12-25", "claude-sonnet-4-6")[0] === "warning model_may_go_claude-sonnet-4-6");
check("one that is announced is critical whatever the day, and one that is not asked for is not said", of("2026-01-01", "claude-opus-4-5")[0] === "critical model_gone_claude-opus-4-5" && of("2027-06-01", "claude-haiku-5-5").length === 0);

const adapter = (n) => readFileSync(`src/lib/ai/providers/adapters/${n}.ts`, "utf8");
check("those that think inside the answer's budget are told to think little, and GPT-6 not at all beside a tool", /reasoning_effort = request\.tools\?\.length \? "none" : "low"/.test(adapter("openai")) && /reasoning_effort = "low"/.test(adapter("groq")) && /thinkingLevel: "low"/.test(adapter("google")));
check("and what Gemini thought is counted, because it is billed", /\(raw\.usageMetadata\?\.thoughtsTokenCount \?\? 0\)/.test(adapter("google")));
check("a model that is gone is written to the log by name, and the next one answers", /classified\.status === 404\) logApiError\("ai:model-gone", new Error\(`\$\{model\.id\}/.test(readFileSync("src/lib/ai/providers/complete.ts", "utf8")) && /status === 404\) return \{ outcome: "bad_request", failover: true, status \}/.test(readFileSync("src/lib/ai/providers/failover.ts", "utf8")));
process.exit(end() > 0 ? 1 : 0);
