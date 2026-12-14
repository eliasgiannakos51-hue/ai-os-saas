// Run: node scripts/tests/anthropic-long-stream.itest.mjs
// A long answer reaches Anthropic at all (src/lib/ai/providers/adapters/anthropic.ts).
// The SDK throws «Streaming is required…» before sending a non-streamed
// request above 21,333 max_tokens; the IOWork plan (src/app/api/pilot/plan/route.ts)
// asks for 32,000, and from 2026-12-12 to 2026-12-14 every long command there
// failed with «could not find an answer». This runs the real adapter against
// a local server that speaks both shapes, and requires a tool call back
// from each — a short request answered as JSON, a long one as a stream.
import http from "node:http";
import { readFileSync } from "node:fs";
import { loadTsWithDeps } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }

const seen = [];
const message = { id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-4-5", stop_reason: "tool_use", stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "tool_use", id: "tu_1", name: "plan", input: { action: "computer" } }] };
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const b = JSON.parse(body);
    seen.push({ max: b.max_tokens, stream: b.stream === true });
    if (!b.stream) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(message)); return; }
    res.setHeader("content-type", "text/event-stream");
    const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    ev("message_start", { message: { ...message, content: [], stop_reason: null } });
    ev("content_block_start", { index: 0, content_block: { type: "tool_use", id: "tu_1", name: "plan", input: {} } });
    ev("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: "{\"action\":\"computer\"}" } });
    ev("content_block_stop", { index: 0 });
    ev("message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 5 } });
    ev("message_stop", {});
    res.end();
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;

const { callAnthropic, STREAM_ABOVE_TOKENS } = await loadTsWithDeps("src/lib/ai/providers/adapters/anthropic.ts");
const ask = (maxTokens) => callAnthropic({ apiKey: "test", model: "claude-haiku-4-5",
  request: { maxTokens, system: [{ type: "text", text: "s" }], messages: [{ role: "user", content: "c" }],
    tools: [{ name: "plan", description: "d", inputSchema: { type: "object", properties: {} } }], toolChoice: { type: "tool", name: "plan" } } });

for (const max of [12_000, 32_000]) {
  let out = null, err = null;
  try { out = await ask(max); } catch (e) { err = e; }
  check(`${max} max_tokens returns the tool call`, out?.toolCalls?.[0]?.name === "plan" && out.toolCalls[0].input.action === "computer", String(err?.message ?? JSON.stringify(out)).slice(0, 200));
}
check("the short one went as a plain request", seen[0]?.stream === false && seen[0]?.max === 12_000, JSON.stringify(seen));
check("the long one went as a stream", seen[1]?.stream === true && seen[1]?.max === 32_000, JSON.stringify(seen));
check("the line sits below the SDK's own 21,333", STREAM_ABOVE_TOKENS <= 21_333);

const plan = readFileSync("src/app/api/pilot/plan/route.ts", "utf8").replace(/\/\/.*$/gm, "");
const asked = Number((plan.match(/maxTokens:\s*([\d_]+)/) ?? [])[1]?.replace(/_/g, ""));
check(`the IOWork plan's max_tokens (${asked}) is either under the SDK's line or streamed`, Number.isFinite(asked) && (asked <= 21_333 || asked > STREAM_ABOVE_TOKENS));

server.close();
console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
