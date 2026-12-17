// Run: node scripts/tests/work-stop.test.mjs
// WORK GOES ON AFTER A REFRESH; ONLY «STOP» STOPS IT (2026-12-17).
// The browser half (src/lib/work/client.ts) is RUN here; the server half
// (src/lib/work/stop.ts) and the 26 routes and 16 pages are read.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { loadTs } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

console.log("== 1. the browser: a name on every request, a word before the Stop ==");
{
  const beacons = [];
  Object.defineProperty(globalThis, "navigator", { value: { sendBeacon: (url, blob) => { beacons.push({ url, blob }); return true; } }, configurable: true });
  const c = await loadTs("src/lib/work/client.ts");
  const w = new c.WorkController();
  check("each request has its own name", /^[0-9a-f-]{36}$/.test(w.id) && w.id !== new c.WorkController().id, w.id);
  check("…carried as a header, beside the ones the page set", JSON.stringify(w.headers({ "Content-Type": "application/json" })) === JSON.stringify({ "Content-Type": "application/json", "x-work-id": w.id }));
  w.abort();
  check("a plain abort (the page going away) says nothing — the work goes on", beacons.length === 0 && w.signal.aborted);
  const s = new c.WorkController();
  s.stop();
  const text = beacons[0] ? await beacons[0].blob.text() : "";
  check("Stop says «this one was stopped» first…", beacons.length === 1 && beacons[0].url === "/api/work/stop" && JSON.parse(text).id === s.id, text);
  check("…and then aborts", s.signal.aborted);
  const plain = new AbortController();
  c.stopWork(plain);
  check("stopWork on a plain controller still aborts it", plain.signal.aborted && beacons.length === 1);
}

console.log("\n== 2. the server: a missing row or a failed read is a stop, never charged work ==");
const lib = strip(readFileSync("src/lib/work/stop.ts", "utf8"));
check("no name, or the switch off: the request's own signal, as before", /if \(!UUID\.test\(id\) \|\| !\(await isFeatureOn\("background-work", user as User\)\)\) return request\.signal;/.test(lib));
check("on abort the stop row is looked for, and only a press aborts the work", /request\.signal\.addEventListener\("abort", onAbort, \{ once: true \}\)/.test(lib) && /if \(await stopPressed\(id, user\.id\)\) \{\s*controller\.abort\(/.test(lib));
check("a failed read counts as a stop", /logApiError\("work-stop:read", error, \{ workId \}\);\s*return true;/.test(lib));
check("…looked up by the request's name AND the person", /\.eq\("work_id", workId\)\s*\.eq\("user_id", userId\)/.test(lib));
const stopRoute = strip(readFileSync("src/app/api/work/stop/route.ts", "utf8"));
check("the Stop press is written with the person's own session", /createClient\(\)/.test(stopRoute) && !/createAdminClient/.test(stopRoute) && /upsert\(\{ work_id: id, user_id: user\.id \}/.test(stopRoute));
const sql = readFileSync("supabase/migrations/20261217000000_work_stops.sql", "utf8");
check("the table is the person's own: read and write only their rows", /for select using \(auth\.uid\(\) = user_id\)/.test(sql) && /for insert with check \(auth\.uid\(\) = user_id\)/.test(sql));

console.log("\n== 3. every route that stopped on a closed page now follows the work ==");
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f === "route.ts") files.push(p); } })("src/app/api");
const following = files.filter((f) => /workSignal\(request, user\)/.test(readFileSync(f, "utf8")));
check(`the routes are found (${following.length})`, following.length >= 26);
for (const f of following) {
  const code = strip(readFileSync(f, "utf8"));
  const left = (code.match(/request\.signal/g) ?? []).length;
  const allowed = f.endsWith("api/chat/route.ts") ? 1 : 0; // the cancel() check: `work === request.signal`
  check(`${f}: nothing left on the request's own signal`, left === allowed, `${left} left`);
}

console.log("\n== 4. every page that sends to them names its request, and its Stop is a Stop ==");
const pages = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx$/.test(f)) pages.push(p); } })("src/components");
const naming = pages.filter((f) => /new WorkController\(\)/.test(readFileSync(f, "utf8")));
check(`the pages are found (${naming.length})`, naming.length >= 16);
for (const f of naming) {
  const code = strip(readFileSync(f, "utf8"));
  check(`${f}: its request carries the name`, /controller\.headers\(|abortRef\.current\.headers\(\)/.test(code));
  const presses = (code.match(/abortRef\.current\?\.abort\(\)/g) ?? []).length;
  check(`${f}: no Stop is a plain abort any more`, presses === 0, `${presses} left`);
}

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
