// Run: node scripts/tests/long-answers-stream.test.mjs
// The build-gate half of scripts/tests/anthropic-long-stream.itest.mjs
// (which runs the real adapter against a local server, and needs the SDK).
// The SDK throws before sending a non-streamed request above 21,333
// max_tokens; from 2026-12-12 to 2026-12-14 the IOWork plan asked for
// 32,000 and every long command failed. Every maxTokens in src above that
// line is allowed only while the Anthropic adapter streams above a line
// that sits below it.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const adapter = strip(readFileSync("src/lib/ai/providers/adapters/anthropic.ts", "utf8"));
const line = Number((adapter.match(/STREAM_ABOVE_TOKENS\s*=\s*([\d_]+)/) ?? [])[1]?.replace(/_/g, ""));
const streams = /request\.maxTokens\s*>\s*STREAM_ABOVE_TOKENS\s*\?\s*await client\.messages\.stream\(/.test(adapter);
check("the Anthropic adapter streams above its line", streams);
check(`its line (${line}) sits below the SDK's 21,333`, Number.isFinite(line) && line <= 21_333);

const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) files.push(p); } })("src");
const big = [];
for (const f of files) {
  for (const m of strip(readFileSync(f, "utf8")).matchAll(/maxTokens:\s*([\d_]+)/g)) {
    const n = Number(m[1].replace(/_/g, ""));
    if (n > 21_333) big.push(`${f}: ${n}`);
  }
}
check(`found the call sites (${files.length} files scanned)`, files.length > 100);
check(`every maxTokens above 21,333 is covered by the stream (${big.length}: ${big.join(", ") || "none"})`, big.length === 0 || (streams && line <= 21_333));
console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
