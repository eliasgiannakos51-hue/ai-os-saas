/*
 * THE NEWER MODELS, OVER THE WIRE: the real SDK, and a stand-in that refuses what the real ones
 * refuse, in their own words (platform.claude.com, Sonnet 5.6 migration guide, read 2027-01-01).
 *
 * Run: node scripts/tests/next-models.itest.mjs
 */
import http from "node:http";
import { loadTsWithDeps } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const asked = [];
let mood = "well";
const TODAY = ["claude-sonnet-4-6", "claude-haiku-4-5", "claude-opus-4-6"], ALWAYS = ["claude-sonnet-5-6", "claude-opus-5-5"];
/** What the real one answers a request it does not take, or null. */
function refuses(b) {
  if (TODAY.includes(b.model)) return null;
  if (mood === "gone") return [404, "not_found_error", `model: ${b.model}`];
  if (b.temperature !== undefined) return [400, "invalid_request_error", "temperature is not supported for this model."];
  if (!ALWAYS.includes(b.model)) return null;
  if (b.thinking && b.thinking.type !== "adaptive") return [400, "invalid_request_error", `"thinking.type.${b.thinking.type}" is not supported for this model.`];
  if (["tool", "any"].includes(b.tool_choice?.type)) return [400, "invalid_request_error", 'tool_choice: type "tool" and "any" are not supported for this model.'];
  return null;
}
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c)).on("end", () => {
    const b = JSON.parse(raw || "{}"), no = refuses(b);
    asked.push({ path: req.url, ...b });
    const json = (code, o) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.url.endsWith("/count_tokens")) return json(200, { input_tokens: 7 });
    if (no) return json(no[0], { type: "error", error: { type: no[1], message: no[2] } });
    const newer = !TODAY.includes(b.model), usage = { input_tokens: 100, output_tokens: 50 }, head = { id: "m", type: "message", role: "assistant", model: b.model, stop_sequence: null, usage };
    const wants = b.tools?.find((t) => t.name === "make_plan"), think = newer && b.thinking?.type !== "disabled" ? [{ type: "thinking", thinking: "", signature: "s" }] : [];
    const out = newer && mood === "silent" ? { content: think, stop_reason: "max_tokens" } : newer && mood === "chatty" ? { content: [...think, { type: "text", text: "Θα το κάνω." }], stop_reason: "end_turn" }
      : wants ? { content: [...think, { type: "tool_use", id: "t", name: "make_plan", input: { by: b.model } }], stop_reason: "tool_use" } : { content: [...think, { type: "text", text: `από ${b.model}` }], stop_reason: "end_turn" };
    if (!b.stream) return json(200, { ...head, ...out });
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const sse = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);
    sse("message_start", { message: { ...head, content: [], stop_reason: null } });
    let broke = false;
    out.content.forEach((block, index) => {
      if (broke) return;
      sse("content_block_start", { index, content_block: block.type === "text" ? { type: "text", text: "" } : block.type === "tool_use" ? { ...block, input: {} } : { type: "thinking", thinking: "", signature: "" } });
      if (block.type === "text") sse("content_block_delta", { index, delta: { type: "text_delta", text: block.text } });
      if (block.type === "tool_use") sse("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
      if (newer && mood === "breaks" && block.type === "text") { broke = true; setTimeout(() => res.destroy(), 80); return; }
      sse("content_block_stop", { index });
    });
    if (broke) return;
    sse("message_delta", { delta: { stop_reason: out.stop_reason, stop_sequence: null }, usage: { output_tokens: 50 } });
    sse("message_stop", {});
    res.end();
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
const { default: Anthropic } = await import("@anthropic-ai/sdk");
const { talker } = await loadTsWithDeps("src/lib/ai/next/talker.ts"), client = talker(new Anthropic({ apiKey: "stand-in", maxRetries: 0 }), true);
const tools = [{ name: "make_plan", description: "x", input_schema: { type: "object", properties: {} } }], user = [{ role: "user", content: "Κάνε ένα σχέδιο" }], forced = { model: "claude-sonnet-4-6", max_tokens: 3_000, temperature: 0, tools, tool_choice: { type: "tool", name: "make_plan" }, messages: user };
const plan = (m) => m.content.find((c) => c.type === "tool_use")?.input.by, text = (m) => m.content.filter((c) => c.type === "text").map((c) => c.text).join(""), fresh = (m) => { mood = m; asked.length = 0; };

console.log("== a whole answer ==");
fresh("well");
check("a forced tool comes from the newer one, in one request it does not refuse", plan(await client.messages.create(forced)) === "claude-sonnet-5-6" && asked.length === 1);
fresh("well");
check("the small one is told to, and does", plan(await client.messages.create({ ...forced, model: "claude-haiku-4-5" })) === "claude-haiku-5-5" && asked.length === 1 && asked[0].tool_choice.type === "tool");
fresh("well");
check("one too long to wait for in silence is streamed, and is the same answer", plan(await client.messages.create({ ...forced, max_tokens: 15_000 })) === "claude-sonnet-5-6" && asked[0].stream === true && asked.length === 1, asked.map((a) => [a.model, a.stream, a.max_tokens]));
for (const [m, why] of [["gone", "is not there"], ["chatty", "talks instead of using the tool"], ["silent", "spends its room thinking"]]) {
  fresh(m);
  check(`when it ${why}, the one of today answers, asked as it always was`, plan(await client.messages.create(forced)) === "claude-sonnet-4-6" && asked.length === 2 && asked[1].temperature === 0 && asked[1].tool_choice.type === "tool" && asked[1].max_tokens === 3_000, asked.map((a) => a.model));
}
fresh("well");
check("a model nobody succeeds is asked as it is", text(await talker(new Anthropic({ apiKey: "s", maxRetries: 0 }), true).messages.create({ model: "claude-sonnet-5-6", max_tokens: 100, messages: user })) === "από claude-sonnet-5-6" && asked.length === 1);

console.log("\n== word by word ==");
const listen = async (m, more = {}) => { fresh(m); const s = client.messages.stream({ model: "claude-sonnet-4-6", max_tokens: 900, messages: user, ...more }); let heard = ""; s.on("text", (d) => (heard += d)); return { s, heard: () => heard, answer: await s.finalMessage().catch((e) => e) }; };
const well = await listen("well");
check("the words arrive from the newer one", well.heard() === "από claude-sonnet-5-6" && well.answer.model === "claude-sonnet-5-6", well.heard());
const gone = await listen("gone");
check("when it is not there, whoever listens hears the one of today, once", gone.heard() === "από claude-sonnet-4-6" && gone.answer.model === "claude-sonnet-4-6" && asked.length === 2, gone.heard());
const silent = await listen("silent");
check("and when it thinks and says nothing", silent.heard() === "από claude-sonnet-4-6" && asked.length === 2);
const breaks = await listen("breaks");
check("after words have been read, a break is a break and not a second text", breaks.heard() === "από claude-sonnet-5-6" && breaks.answer instanceof Error && asked.length === 1, [breaks.heard(), asked.length]);
fresh("well");
const stopped = client.messages.stream({ model: "claude-sonnet-4-6", max_tokens: 900, messages: user });
stopped.abort();
check("«Σταμάτα» is «Σταμάτα»", (await stopped.finalMessage().catch((e) => e.name ?? "Error")) !== undefined && !asked.some((a) => a.model === "claude-sonnet-4-6"));
fresh("well");
await client.messages.countTokens({ model: "claude-sonnet-4-6", messages: user });
check("words are counted as the one that wrote them counts them", asked[0].model === "claude-sonnet-5-6");
fresh("well");
const plain = talker(new Anthropic({ apiKey: "s", maxRetries: 0 }), false);
check("with the switch off it is the client it was given", plan(await plain.messages.create(forced)) === "claude-sonnet-4-6" && asked.length === 1 && asked[0].temperature === 0);
server.close();
process.exit(end() > 0 ? 1 : 0);
