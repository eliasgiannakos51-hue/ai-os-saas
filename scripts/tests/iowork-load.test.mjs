/*
 * HOW BUSY THE CONNECTED COMPUTER IS — src/lib/iowork/load.ts, and the one
 * place each side of it has to agree with the app
 * (load.rs in the IOWork agent crate, apps/iowork/agent). 2026-12-31.
 *
 * Run: node scripts/tests/iowork-load.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const L = await loadTs("src/lib/iowork/load.ts");
const good = { cpu: 12, memoryUsedMb: 8000, memoryTotalMb: 16000, diskFreeGb: 200, diskTotalGb: 500 };
check("a reading is kept as it came", JSON.stringify(L.readLoad({ ...good, extra: "x" })) === JSON.stringify(good));
for (const [what, bad] of [["nothing", null], ["text", "12"], ["a missing number", { ...good, cpu: undefined }], ["a number in text", { ...good, cpu: "12" }], ["over a hundred", { ...good, cpu: 101 }], ["under nothing", { ...good, memoryUsedMb: -1 }], ["a fraction", { ...good, cpu: 1.5 }], ["not a number", { ...good, cpu: NaN }], ["more used than there is", { ...good, memoryUsedMb: 17000 }], ["no memory at all", { ...good, memoryUsedMb: 0, memoryTotalMb: 0 }], ["more free than there is", { ...good, diskFreeGb: 501 }], ["absurd", { ...good, memoryTotalMb: 1e12 }]]) {
  check(`${what} is no reading, not a zero`, L.readLoad(bad) === null);
}
const s = L.loadShares(good);
check("the shares: processor, memory used, disk used", s.cpu === 0.12 && s.memory === 0.5 && Math.abs(s.disk - 0.6) < 1e-9);
check("a disk that could not be told is left out", L.loadShares({ ...good, diskFreeGb: 0, diskTotalGb: 0 }).disk === null);

const code = (p) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
const rust = code("apps/iowork/agent/src/load.rs");
const sent = [.../pub struct Load \{([\s\S]*?)\}/.exec(rust)[1].matchAll(/pub (\w+):/g)].map((m) => m[1].replace(/_(\w)/g, (_, c) => c.toUpperCase()));
check(`the app sends exactly what is read here (${sent.join(", ")})`, sent.sort().join() === Object.keys(good).sort().join());
check("the app is built to read totals only: nothing about processes, users or the network", /sysinfo = \{[^}]*default-features = false, features = \["system", "disk"\]/.test(readFileSync("apps/iowork/agent/Cargo.toml", "utf8")) && !/process|Networks|Users|Components/i.test(rust));
const poll = code("src/app/api/iowork/device/poll/route.ts");
check("it is written to the device that called, after its token was checked", poll.indexOf("authenticateDevice(") > 0 && poll.indexOf("authenticateDevice(") < poll.indexOf("readLoad(body.load)") && /update\(\{ load, load_at: [^}]*\}\)\.eq\("id", device\.id\)/.test(poll));
const list = code("src/app/api/iowork/devices/route.ts");
check("and read as the person's own, apart from the list, so a missing column costs only this", /select\("id, load, load_at"\)\.eq\("user_id", user\.id\)/.test(list) && !/select\("id, label, platform, created_at, last_seen_at, load/.test(list));

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
