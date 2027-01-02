// A second code at the sign-in, asked by the database itself, against a real PostgreSQL (supabase/migrations/20270127000000_second_step.sql).
//
// What only a database can say: that a session with the password alone is refused before its request where its person asked for a code, that nobody
// else is, that the same holds for files, and that a recovery code is used once.
//
// Run: npm run test:db -- second-step
//      DATABASE_URL=... node scripts/tests/second-step.dbtest.mjs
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
const A = "a1111111-0000-4000-8000-000000000155", B = "b2222222-0000-4000-8000-000000000155", HASH = "c".repeat(64);
const as = (who, q, role = "authenticated", aal = "aal1") => `begin; set local role ${role}; set local request.jwt.claim.sub = '${who}'; set local request.jwt.claims = '{"sub":"${who}","role":"${role}","aal":"${aal}"}'; ${q}; commit;`;
const clean = () => sql(`delete from auth.users where id in ('${A}', '${B}');`);
const gate = (who, aal, role = "authenticated") => { try { sql(as(who, "select guard.second_step_gate()", role, aal)); return "in"; } catch (e) { return /second_step_needed/.test(String(e.stderr)) ? "refused" : String(e.stderr); } };

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'step-a@example.com'), ('${B}', 'step-b@example.com')`);
try {
  ok("an account that asked for no code is in with its password, as before", gate(A, "aal1") === "in" && gate(B, "aal1") === "in");
  sql(`insert into auth.mfa_factors (user_id, status) values ('${A}', 'unverified')`);
  ok("one that was begun and never confirmed is not on", gate(A, "aal1") === "in");
  sql(`update auth.mfa_factors set status = 'verified' where user_id = '${A}'`);
  ok("once it is on, the password alone is refused", gate(A, "aal1") === "refused", gate(A, "aal1"));
  ok("...and with the code it is in", gate(A, "aal2") === "in");
  ok("...and nobody else is asked", gate(B, "aal1") === "in" && gate(A, "", "anon") === "in" && gate(A, "", "service_role") === "in");
  ok("a level that is not said is not a code that was given", gate(A, "") === "refused");
  ok("claims that are not there stop nobody: a request without a session has none", sql("select guard.second_step_ok()") === "t");
  const broken = (() => { try { sql(`begin; alter table auth.mfa_factors rename to mfa_factors_away; set local request.jwt.claims = '{"sub":"${A}","role":"authenticated","aal":"aal1"}'; select guard.second_step_gate(); rollback;`); return "in"; } catch (e) { return String(e.stderr); } })();
  ok("a fault of its own does not close the site", broken === "in" && gate(A, "aal1") === "refused", broken);
  ok("the Data API asks it before every request", /pgrst\.db_pre_request=guard\.second_step_gate/.test(sql("select array_to_string(rolconfig, ',') from pg_roles where rolname = 'authenticator'")));
  const buckets = sql("select count(*) from information_schema.columns where table_schema = 'storage' and table_name = 'objects' and column_name = 'bucket_id'") === "1";
  ok("files too: one policy that all the others stand behind", buckets && sql("select permissive || '|' || cmd || '|' || array_to_string(roles, ',') from pg_policies where schemaname = 'storage' and tablename = 'objects' and permissive = 'RESTRICTIVE'") === "RESTRICTIVE|ALL|authenticated");
  sql(`insert into public.recovery_codes (user_id, hash) values ('${A}', '${HASH}')`);
  ok("no session reads a recovery code, or spends one", refused(as(A, "select * from public.recovery_codes"), "permission denied") && refused(as(A, `select public.recovery_use('${A}', '${HASH}')`), "permission denied"));
  ok("another's is not theirs", sql(`select public.recovery_use('${B}', '${HASH}')`) === "f");
  ok("it is used once", sql(`select public.recovery_use('${A}', '${HASH}')`) === "t" && sql(`select public.recovery_use('${A}', '${HASH}')`) === "f");
  ok("a code is not kept as it is: only a hash fits", refused(`insert into public.recovery_codes (user_id, hash) values ('${A}', 'ABCD-EFGH-JKLM-NPQR')`, "check constraint"));
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that is gone takes them", sql(`select count(*) from public.recovery_codes where user_id = '${A}'`) === "0");
} finally { clean(); }
process.exit(end() > 0 ? 1 : 0);
