// Keys to the Ionexa API, against a real PostgreSQL (supabase/migrations/20270123000000_api_keys.sql).
//
// What only a database can say: that nobody who is signed in reads, makes or takes back a key around the server, that a key itself cannot be put where
// what it hashes to belongs, and that an account that is gone takes its keys with it.
//
// Run: npm run test:db -- api-keys
//      DATABASE_URL=... node scripts/tests/api-keys.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const refused = (q, why) => { try { sql(q); return false; } catch (e) { return new RegExp(why).test(String(e.stderr)); } };
const A = "a1111111-0000-4000-8000-000000000141", HASH = "ab".repeat(32), OTHER = "cd".repeat(32);
const as = (role, q) => `begin; set local role ${role}; set local request.jwt.claim.sub = '${A}'; ${q}; commit;`;
const put = (hash, starts = "ion_AbCd", name = "μαγαζί") => `insert into public.api_keys (user_id, name, starts, hash) values ('${A}', '${name}', '${starts}', '${hash}')`;
const clean = () => sql(`delete from auth.users where id = '${A}';`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'api-owner@example.com')`);
try {
  sql(put(HASH));
  ok("the server writes a key's hash", sql(`select count(*) from public.api_keys where user_id = '${A}'`) === "1");
  for (const role of ["authenticated", "anon"]) {
    ok(`${role}: reads none, not even their own`, refused(as(role, "select hash from public.api_keys"), "permission denied"));
    ok(`${role}: makes none, changes none, deletes none`, refused(as(role, put(OTHER)), "permission denied") && refused(as(role, "update public.api_keys set revoked_at = null"), "permission denied") && refused(as(role, "delete from public.api_keys"), "permission denied"));
  }
  ok("one hash is one key", refused(put(HASH), "duplicate key"));
  ok("a key cannot be put where its hash belongs, nor more of it than its first letters", refused(put(`ion_${"A".repeat(43)}`), "check constraint") && refused(put(OTHER, "ion_AbCdEfGhIj"), "check constraint") && refused(put(OTHER, "ion_AbCd", ""), "check constraint"));
  clean();
  ok("an account that is gone takes its keys with it", sql(`select count(*) from public.api_keys where hash = '${HASH}'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
