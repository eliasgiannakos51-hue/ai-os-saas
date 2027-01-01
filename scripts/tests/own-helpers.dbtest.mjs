// Helpers of one's own, against a real PostgreSQL (supabase/migrations/20270115000000_own_helpers.sql).
//
// What only a database can say: that an account reads its own helpers and nobody else's, that nobody
// writes one but the server, and that a helper that goes leaves its talks.
//
// Run: npm run test:db -- own-helpers
//      DATABASE_URL=... node scripts/tests/own-helpers.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000091", B = "b2222222-0000-4000-8000-000000000092", ONE = "c3333333-0000-4000-8000-000000000091", TALK = "d4444444-0000-4000-8000-000000000091";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id in ('${A}','${B}');`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'helper-a@example.com'), ('${B}', 'helper-b@example.com')`);
try {
  sql(`insert into public.user_helpers (id, user_id, name, does) values ('${ONE}', '${A}', 'Ο βοηθός κρατήσεων', 'Απαντάς σύντομα.')`);
  sql(`insert into public.chat_conversations (id, user_id, title, helper_id) values ('${TALK}', '${A}', 'Κρατήσεις', '${ONE}')`);
  ok("its owner reads it, and which talk is with it", as(A, "select (select name from public.user_helpers), (select count(*) from public.chat_conversations where helper_id is not null)") === "Ο βοηθός κρατήσεων|1");
  ok("another account reads neither", as(B, "select (select count(*) from public.user_helpers), (select count(*) from public.chat_conversations)") === "0|0");
  ok("somebody with no account reads none", refused(() => sql("begin; set local role anon; select * from public.user_helpers; commit;"), /permission denied/));
  ok("no account writes one by itself", refused(() => as(A, `insert into public.user_helpers (user_id, name, does) values ('${A}', 'x', 'y')`), /permission denied/) && refused(() => as(A, "update public.user_helpers set does = 'x'"), /permission denied/) && refused(() => as(A, "delete from public.user_helpers"), /permission denied/));
  ok("a name, a job, four questions and five documents at most", refused(() => sql(`insert into public.user_helpers (user_id, name, does) values ('${A}', '', 'y')`), /check/) && refused(() => sql(`insert into public.user_helpers (user_id, name, does, asks) values ('${A}', 'x', 'y', '[1,2,3,4,5]')`), /check/) && refused(() => sql(`insert into public.user_helpers (user_id, name, does, knows) values ('${A}', 'x', 'y', '[1,2,3,4,5,6]')`), /check/) && refused(() => sql(`insert into public.user_helpers (user_id, name, does, knows) values ('${A}', 'x', 'y', '{}')`), /check/));
  sql(`delete from public.user_helpers where id = '${ONE}'`);
  ok("a helper that is deleted leaves its talk, as a plain one", sql(`select count(*), count(helper_id) from public.chat_conversations where id = '${TALK}'`) === "1|0");
  sql(`insert into public.user_helpers (user_id, name, does) values ('${A}', 'x', 'y')`);
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that goes takes its helpers", sql(`select count(*) from public.user_helpers where user_id = '${A}'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
