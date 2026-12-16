// Run: node scripts/tests/iowork-progress.test.mjs
// The circles, the percentage bar and the closing message of a job on the
// computer (src/lib/iowork/progress.ts), run on real reports in the shape
// the desktop app sends them, and that the IOWork chat
// (src/components/pilot/pilot-shell.tsx) draws them from these functions.
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }

const p = await loadTs("src/lib/iowork/progress.ts");
const report = (statuses, of) => ({ done: statuses.length, of, steps: statuses.map((status, i) => ({ summary: `step ${i + 1}`, status, ...(status === "done" ? {} : { say: "stopped at the password" }) })) });

console.log("\n== 1. the circles ==");
const running = p.stepStates("computerRunning", report(["done", "done"], 5), 5);
check("two reported steps are ticked, the third is the one running, the rest wait",
  running.join() === "done,done,now,waiting,waiting", running.join());
const mixed = p.stepStates("computerFailed", report(["done", "refused", "done"], 3), 3);
check("a step that did not happen is marked, not ticked", mixed.join() === "done,missed,done", mixed.join());
check("before the first report the first circle is the one running",
  p.stepStates("computerRunning", null, 3).join() === "now,waiting,waiting");
check("waiting for approval: nothing is ticked", p.stepStates("computerApprove", null, 2).join() === "waiting,waiting");
check("a single command that finished ticks its lines", p.stepStates("computerDone", { path: "x" }, 2).join() === "done,done");

console.log("\n== 2. the bar ==");
check("2 of 5 finished is 40%", p.progressOf(running).pct === 40);
check("a step that did not happen still moves the bar (it is finished)", p.progressOf(mixed).pct === 100 && p.progressOf(mixed).done === 2);
check("no steps is 0%, never NaN", p.progressOf([]).pct === 0);
check("7 of 1000 rounds to 1%", p.progressOf(Array.from({ length: 1000 }, (_, i) => (i < 7 ? "done" : "waiting"))).pct === 1);

console.log("\n== 3. the closing message ==");
check("a batch that reached its last step is finished even with a miss", p.batchFinished(report(["done", "refused"], 2)) === true);
check("a batch stopped half way is not finished", p.batchFinished(report(["done", "refused"], 5)) === false);
check("only steps that happened count as done", p.stepsDone(report(["done", "refused", "done"], 3)) === 2);
check("what did not happen is listed with the computer's reason",
  p.missedSteps(report(["done", "refused"], 2)).join() === "step 2 — stopped at the password");
const pages = p.openedPages({ kind: "batch", args: { steps: [
  { kind: "open_url", args: { url: "https://www.booking.com" } },
  { kind: "open_url", args: { url: "https://www.booking.com" } },
  { kind: "open_url", args: { url: "javascript:alert(1)" } },
  { kind: "create_dir", args: { path: "Desktop/x" } },
] } });
check("the pages it opened become links, once each, https only", pages.join() === "https://www.booking.com", pages.join());

console.log("\n== 4. the chat draws them ==");
const shell = readFileSync("src/components/pilot/pilot-shell.tsx", "utf8").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\/.*$/gm, "");
check("the circles come from stepStates", /stepStates\(msg\.status, msg\.computer\.result/.test(shell));
check("the bar is a progressbar fed by progressOf", /role="progressbar"[^>]*aria-valuenow=\{p\.pct\}/.test(shell) && /progressOf\(states\)/.test(shell));
check("the closing message shows for a finished batch with a miss", /msg\.status === "computerFailed" && batchFinished\(msg\.computer\.result\)/.test(shell));
check("the closing message lists what did not happen and the pages", /missedSteps\(msg\.computer\.result\)\.map/.test(shell) && /openedPages\(msg\.computer\.command\)\.map/.test(shell));

const twice = { of: 3, steps: [{ summary: "a", status: "refused", say: "no screen" }, { summary: "b", status: "refused", say: "no screen" }, { summary: "c", status: "refused", say: "exists" }] };
const sum = p.missedSummary(twice);
check("a reason shared by several steps is said once, above them", sum.shared === "no screen" && sum.steps.join() === "a,b,c — exists", JSON.stringify(sum));
check("…and the chat shows it", /missedSummary\(msg\.computer\.result\)\.shared/.test(shell));

const made = p.madeFiles({ kind: "batch", args: { steps: [
  { kind: "research", args: { task: "x", path: "Desktop/Τεστ/σύγκριση.txt" } },
  { kind: "write_file", args: { path: "Desktop/Τεστ/a.txt", text: "a" } },
  { kind: "research", args: { task: "y", path: "Desktop/Τεστ/καιρός.txt" } },
  { kind: "write_file", args: { path: "Desktop/Τεστ/run.command", text: "x" } },
] } }, { of: 4, steps: [
  { status: "done", result: { saved: "Desktop/Τεστ/σύγκριση (2).txt" } },
  { status: "done" },
  { status: "refused" },
  { status: "done" },
] });
check("the closing message opens the files the work really made, under the name they were saved as (2026-12-16)",
  made.join() === "Desktop/Τεστ/σύγκριση (2).txt,Desktop/Τεστ/a.txt", made.join());
check("…and the chat shows them", /madeFiles\(msg\.computer\.command, msg\.computer\.result\)/.test(shell));

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
