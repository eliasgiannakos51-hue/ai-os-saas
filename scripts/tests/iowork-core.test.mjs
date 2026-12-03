// Run: node scripts/tests/iowork-core.test.mjs
// The IOWork safety core (apps/iowork/core, docs/IOWORK-SECURITY-PLAN.md
// rules 1–5 and §9): runs its Rust tests with cargo. This gate reaches
// EXECUTION and DISK — the tests make real folders, real symlinks, real
// trash-and-undo — and goes red when the folder guard or the denylist is
// switched off (both settled by mutation, 2026-12-03: 3 and 2 tests red).
// Missing cargo is a FAIL, not a skip: a safety core nobody ran is not one.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }

const DIR = "apps/iowork/core";
// Only what cargo needs to find itself — never the machine's whole environment.
const CARGO_ENV = Object.fromEntries(["PATH", "HOME", "CARGO_HOME", "RUSTUP_HOME"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
check("the core crate exists", existsSync(`${DIR}/Cargo.toml`));
const r = spawnSync("cargo", ["test", "--quiet", "--offline"], { cwd: DIR, encoding: "utf8", env: CARGO_ENV });
if (r.error) check("cargo is installed", false, String(r.error.message));
else {
  const out = `${r.stdout}\n${r.stderr}`;
  const counts = [...out.matchAll(/test result: (ok|FAILED)\. (\d+) passed; (\d+) failed/g)];
  const passed = counts.reduce((n, m) => n + Number(m[2]), 0);
  check("cargo test exits 0", r.status === 0, out.split("\n").filter((l) => /FAILED|panicked|error/.test(l)).slice(0, 10).join("\n        "));
  // A run that compiles nothing and tests nothing also exits 0.
  check(`the safety tests actually ran (${passed} passed, at least 13 expected)`, passed >= 13);
}

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILED"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
