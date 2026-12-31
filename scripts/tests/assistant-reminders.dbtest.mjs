// THE ASSISTANT'S REMINDERS AND THE COMPUTER'S LOAD, AGAINST A REAL POSTGRES
// (2026-12-31): 20261231010000_assistant_reminders.sql and
// 20261231020000_iowork_device_load.sql. What a signed-in person may still
// change, what only the server may, and the question the cron asks.
//
// Run: node scripts/tests/assistant-reminders.dbtest.mjs   (needs a database;
// run through `npm run test:db`, which provisions one)
import { execFileSync } from "node:child_process";

if (!process.env.DATABASE_URL && !process.env.PGDATABASE) {
  console.log("assistant-reminders: SKIPPED — no DATABASE_URL or PGDATABASE");
  process.exit(0);
}
const dbArgs = process.env.DATABASE_URL ? ["-d", process.env.DATABASE_URL] : ["-d", process.env.PGDATABASE];
/** Runs it, rolled back; returns what it printed, or "ERROR: …". */
const sql = (text) => {
  try { return execFileSync("psql", [...dbArgs, "-v", "ON_ERROR_STOP=1", "-qtA"], { input: `begin;\n${text}\nrollback;\n`, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim(); }
  catch (err) { return `ERROR: ${String(err.stderr ?? err.message).trim()}`; }
};
let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail ? "\n        " + detail : ""}`); }
};
console.log("assistant-reminders");
const A = "00000000-0000-4000-8000-00000000a001", B = "00000000-0000-4000-8000-00000000b001";
const T = "00000000-0000-4000-8000-00000000c001", D = "00000000-0000-4000-8000-00000000d001";
const people = `insert into auth.users (id, email) values ('${A}', 'a@example.test'), ('${B}', 'b@example.test') on conflict do nothing;`;
const tasks = `insert into public.assistant_tasks (id, user_id, title, due_at, timed) values ('${T}', '${A}', 'due', now() - interval '30 seconds', true);
insert into public.assistant_tasks (user_id, title, due_at, timed, done) values
  ('${A}', 'later', now() + interval '1 hour', true, false), ('${A}', 'done', now() - interval '1 minute', true, true),
  ('${A}', 'only a day', now() - interval '1 minute', false, false), ('${B}', 'old', now() - interval '5 hours', true, false);`;
const as = (id) => `set local request.jwt.claim.sub = '${id}'; set local request.jwt.claim.role = 'authenticated'; set local role authenticated;\n`;

const done = sql(`${people}${tasks}${as(A)}update public.assistant_tasks set done = true, done_at = now() where id = '${T}' returning done;`);
ok("the person still ticks their own task", done.endsWith("t"), done);
const own = sql(`${people}${tasks}${as(A)}update public.assistant_tasks set reminded_at = now() where id = '${T}';`);
ok("...and cannot say it was reminded", /permission denied/.test(own), own);
const other = sql(`${people}${tasks}${as(B)}update public.assistant_tasks set done = true where id = '${T}' returning 1;`);
ok("nobody ticks somebody else's", other === "", other);
const due = `select title from public.assistant_tasks where timed and not done and reminded_at is null and due_at <= now() and due_at >= now() - interval '1 hour' and user_id in ('${A}', '${B}') order by due_at;`;
const found = sql(`${people}${tasks}${due}`);
ok("the cron's question finds the one that is due, and nothing else", found === "due", found);
const again = sql(`${people}${tasks}set local role service_role;update public.assistant_tasks set reminded_at = now() where id = '${T}' and reminded_at is null returning 'first';
update public.assistant_tasks set reminded_at = now() where id = '${T}' and reminded_at is null returning 'second';${due}`);
ok("claimed once, it is not found or claimed again", again === "first", again);
const device = `insert into public.iowork_devices (id, user_id, label, platform, token_hash) values ('${D}', '${A}', 'Mac', 'mac', 'h-${D}');`;
const wrote = sql(`${people}${device}set local role service_role;update public.iowork_devices set load = '{"cpu": 12}', load_at = now() where id = '${D}' returning load->>'cpu';`);
ok("the server keeps a computer's reading", wrote === "12", wrote);
const forged = sql(`${people}${device}${as(A)}update public.iowork_devices set load = '{}' where id = '${D}';`);
ok("a browser cannot write one", /permission denied/.test(forged), forged);
const seen = sql(`${people}${device}${as(B)}select count(*) from public.iowork_devices where id = '${D}';`);
ok("and nobody else reads it", seen === "0", seen);
console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILED: ${pass} passed, ${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
