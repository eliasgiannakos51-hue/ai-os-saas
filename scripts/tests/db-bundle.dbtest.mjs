// THE ONE-PASTE FILE RUNS, AGAINST A REAL POSTGRES (2026-12-20).
//
// supabase/run-once/all-pending.sql pasted onto a database that already
// has every migration: it must run without an error (each file is safe
// twice) and its closing report must say «ok» on every line.
//
// Run: node scripts/tests/db-bundle.dbtest.mjs   (needs a database;
// run through `npm run test:db`, which provisions one)
import { execFileSync } from "node:child_process";

if (!process.env.DATABASE_URL && !process.env.PGDATABASE) {
  console.log("db-bundle: SKIPPED — no DATABASE_URL or PGDATABASE");
  process.exit(0);
}
const dbArgs = process.env.DATABASE_URL ? ["-d", process.env.DATABASE_URL] : ["-d", process.env.PGDATABASE];
let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail ? "\n        " + detail : ""}`); }
};
console.log("db-bundle");
let out = "";
let error = "";
try {
  out = execFileSync("psql", [...dbArgs, "-v", "ON_ERROR_STOP=1", "-tA", "-F", "|", "-f", "supabase/run-once/all-pending.sql"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
} catch (err) {
  error = String(err.stderr ?? err.message);
}
ok("the whole file runs, a second time over every migration, without an error", error === "", error.slice(0, 400));
const rows = out.split("\n").filter((l) => /^\d+\|/.test(l));
ok(`the closing report has a line per migration (${rows.length})`, rows.length >= 1);
const missing = rows.filter((l) => !l.endsWith("|ok"));
ok("...and every line says ok", rows.length > 0 && missing.length === 0, missing.join("; "));
console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILED: ${pass} passed, ${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
