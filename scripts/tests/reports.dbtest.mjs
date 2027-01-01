// What people report, against a real PostgreSQL (supabase/migrations/20270111000000_reports.sql).
//
// What only a database can say: that somebody reads the reports they wrote and nobody else's, that a
// report of a published page is read by no account, and that only the server writes.
//
// Run: npm run test:db -- reports
//      DATABASE_URL=... node scripts/tests/reports.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000081", B = "b2222222-0000-4000-8000-000000000082", PAGE = "https://ionexa.example/b/dbtest-081";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from public.reports where page = '${PAGE}'; delete from auth.users where id in ('${A}','${B}');`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'report-a@example.com'), ('${B}', 'report-b@example.com')`);
try {
  sql(`insert into public.reports (kind, user_id, body, page) values ('problem', '${A}', 'Δεν ανοίγει το PDF', '/dashboard/documents')`);
  sql(`insert into public.reports (kind, email, reason, body, page) values ('content', 'who@example.com', 'copied', 'Είναι το δικό μου λογότυπο', '${PAGE}')`);
  ok("who wrote it reads it, and the answer", as(A, "select count(*), max(body) from public.reports") === "1|Δεν ανοίγει το PDF");
  ok("another account reads neither that nor the report of a page", as(B, "select count(*) from public.reports") === "0");
  ok("somebody with no account reads none", refused(() => sql("begin; set local role anon; select * from public.reports; commit;"), /permission denied/));
  ok("nobody writes one by themselves, changes an answer or takes one away", refused(() => as(A, `insert into public.reports (kind, user_id, body) values ('problem', '${A}', 'x')`), /permission denied/) && refused(() => as(A, "update public.reports set reply = 'x'"), /permission denied/) && refused(() => as(A, "delete from public.reports"), /permission denied/));
  ok("no other kind, and the words have an end", refused(() => sql(`insert into public.reports (kind, body) values ('praise', 'x')`), /check/) && refused(() => sql(`insert into public.reports (kind, body) values ('problem', repeat('α', 2001))`), /check/));
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that goes takes its own along, and the report of a page stays", sql(`select (select count(*) from public.reports where user_id = '${A}'), (select count(*) from public.reports where page = '${PAGE}')`) === "0|1");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
