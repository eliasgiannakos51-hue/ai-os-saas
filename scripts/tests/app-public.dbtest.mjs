// AN APP AT A PUBLIC ADDRESS, WITH ITS OWN VISITORS, AGAINST A REAL
// POSTGRES (numbers 169 and 172 of the owner's list; 2026-12-20).
//
// supabase/migrations/20261222000000_app_public.sql: the address's shape
// is checked by the table, visitors are written by the server only and
// kept as a hash, the owner sees and removes their own, and a removed
// visitor's rows stay with the owner.
//
// Run: node scripts/tests/app-public.dbtest.mjs   (needs a database;
// run through `npm run test:db`, which provisions one)
import { execFileSync } from "node:child_process";

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
};

if (!process.env.DATABASE_URL && !process.env.PGDATABASE) {
  console.log("app-public: SKIPPED — no DATABASE_URL or PGDATABASE");
  process.exit(0);
}

const PSQL_TAG = /^(BEGIN|COMMIT|ROLLBACK|SET|DO|INSERT \d+ \d+|UPDATE \d+|DELETE \d+|SELECT \d+)$/;
const dbArgs = () => (process.env.DATABASE_URL ? ["-d", process.env.DATABASE_URL] : ["-d", process.env.PGDATABASE]);
function run(query) {
  try {
    const out = execFileSync("psql", [...dbArgs(), "-v", "ON_ERROR_STOP=1", "-tAc", query], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const lines = out.split("\n").map((l) => l.trim()).filter((l) => l !== "" && !PSQL_TAG.test(l));
    return { ok: true, out: lines.length === 0 ? "" : lines[lines.length - 1] };
  } catch (err) {
    return { ok: false, out: String(err.stderr ?? err.message) };
  }
}
const sql = (q) => {
  const r = run(q);
  if (!r.ok) throw new Error(r.out);
  return r.out;
};
const asUser = (uid, q) => run(`begin; set local role authenticated; set local request.jwt.claim.sub = '${uid}'; ${q}; commit;`);
const asServer = (q) => run(`begin; set local role service_role; ${q}; commit;`);
const denied = (r) => !r.ok && /permission denied/.test(r.out);

console.log("app-public");

const A = "eeeeeeee-0000-0000-0000-000000000901"; // the app's owner
const B = "eeeeeeee-0000-0000-0000-000000000902"; // another account
const APP = "eeeeeeee-0000-0000-0000-0000000009a1";
const V = "eeeeeeee-0000-0000-0000-0000000009b1";
const H = "a".repeat(64);
sql(`delete from auth.users where id in ('${A}', '${B}')`);
sql(`insert into auth.users (id, email) values ('${A}', 'app-public-a@test.local'), ('${B}', 'app-public-b@test.local')`);
sql(`insert into public.user_apps (id, user_id, title, definition, status) values ('${APP}', '${A}', 'Salon', '{}'::jsonb, 'approved')`);

console.log("\n== 1. the address ==");
ok("an address of the right shape is kept", asServer(`update public.user_apps set public_slug = 'abc123def456' where id = '${APP}'`).ok);
ok("an address of any other shape is refused", !asServer(`update public.user_apps set public_slug = 'ABC-123' where id = '${APP}'`).ok);
ok("the account cannot set an address itself", denied(asUser(A, `update public.user_apps set public_slug = 'zzz123def456' where id = '${APP}'`)));

console.log("\n== 2. visitors are written by the server only, and kept as a hash ==");
ok("the account cannot add a visitor", denied(asUser(A, `insert into public.app_visitors (app_id, user_id, key_hash) values ('${APP}', '${A}', '${H}')`)));
ok("a stranger (anon) cannot add a visitor", denied(run(`begin; set local role anon; insert into public.app_visitors (app_id, user_id, key_hash) values ('${APP}', '${A}', '${H}'); commit;`)));
ok("a key that is not a SHA-256 is refused", !asServer(`insert into public.app_visitors (app_id, user_id, key_hash) values ('${APP}', '${A}', 'plain-key')`).ok);
ok("the server adds one", asServer(`insert into public.app_visitors (id, app_id, user_id, key_hash) values ('${V}', '${APP}', '${A}', '${H}')`).ok);
ok("the server writes a row as that visitor", asServer(`insert into public.app_records (app_id, user_id, visitor_id, collection, data) values ('${APP}', '${A}', '${V}', 'bookings', '{"name":"Maria"}'::jsonb)`).ok);

console.log("\n== 3. the owner sees and removes their own visitors; nobody else does ==");
const seen = asUser(A, `select count(*) from public.app_visitors where app_id = '${APP}'`);
ok("the owner sees their visitor", seen.ok && seen.out === "1", seen.out);
const other = asUser(B, `select count(*) from public.app_visitors`);
ok("another account sees none", other.ok && other.out === "0", other.out);
const otherDel = asUser(B, `delete from public.app_visitors where id = '${V}'`);
ok("another account removes none", otherDel.ok && sql(`select count(*) from public.app_visitors where id = '${V}'`) === "1");
ok("the owner removes theirs", asUser(A, `delete from public.app_visitors where id = '${V}'`).ok && sql(`select count(*) from public.app_visitors where id = '${V}'`) === "0");
const kept = sql(`select count(*) || ':' || count(visitor_id) from public.app_records where app_id = '${APP}'`);
ok("the row they wrote stays with the owner, no longer tied to them", kept === "1:0", kept);

console.log("\n== 4. erased with the app ==");
asServer(`insert into public.app_visitors (app_id, user_id, key_hash) values ('${APP}', '${A}', '${"b".repeat(64)}')`);
sql(`delete from public.user_apps where id = '${APP}'`);
ok("deleting the app deletes its visitors", sql(`select count(*) from public.app_visitors where app_id = '${APP}'`) === "0");

sql(`delete from auth.users where id in ('${A}', '${B}')`);
console.log(`\n${failures.length ? "FAILURES" : "ALL PASS"}: ${pass} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
