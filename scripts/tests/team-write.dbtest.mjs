// A team writes one document together, against a real PostgreSQL (supabase/migrations/20270121000000_team_write.sql).
//
// What only a database can say: that the number of a document goes up by one for each change of its words and is chosen by
// nobody; that of two who write over the same number one alone is written; that the newest eighty sittings stay; and that no
// account reads or writes who changed what.
//
// Run: npm run test:db -- team-write
//      DATABASE_URL=... node scripts/tests/team-write.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const OWNER = "a1111111-0000-4000-8000-000000000121", MEMBER = "b2222222-0000-4000-8000-000000000122", ITEM = "c3333333-0000-4000-8000-000000000123", DOC = "d4444444-0000-4000-8000-000000000124";
const as = (who, q, role = "authenticated") => sql(`begin; set local role ${role}; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id in ('${OWNER}','${MEMBER}');`);
const over = (rev, html) => sql(`with w as (update public.user_documents set content = '{"html":"${html}"}' where id = '${DOC}' and rev = ${rev} returning rev) select coalesce((select rev::text from w), 'none')`);

clean();
sql(`insert into auth.users (id, email) values ('${OWNER}', 'write-owner@example.com'), ('${MEMBER}', 'write-member@example.com')`);
try {
  sql(`insert into public.user_documents (id, user_id, title, content) values ('${DOC}', '${OWNER}', 'Όροι', '{"html":"<p>α</p>"}');
       insert into public.team_items (id, owner_id, shared_by, kind, item_id, title) values ('${ITEM}', '${OWNER}', '${OWNER}', 'document', '${DOC}', 'Όροι')`);
  ok("what is in common is seen and written beside, until somebody says more", sql(`select lets from public.team_items where id = '${ITEM}'`) === "comment" && refused(() => sql(`update public.team_items set lets = 'everything' where id = '${ITEM}'`), /team_items_lets_check/));
  ok("over the number it was made from: written, and the number goes up by one", over(0, "<p>β</p>") === "1");
  ok("over an older number: nothing is written", over(0, "<p>γ</p>") === "none" && sql(`select content->>'html' from public.user_documents where id = '${DOC}'`) === "<p>β</p>");
  ok("the same words again, and a new title, are no change of its words", sql(`update public.user_documents set title = 'Οι όροι', content = content where id = '${DOC}' returning rev`) === "1");
  ok("nobody chooses the number, not even whoever has the document", as(OWNER, `update public.user_documents set rev = 99, content = '{"html":"<p>δ</p>"}' where id = '${DOC}' returning rev`) === "2");
  const sit = (who, n) => sql(`insert into public.team_edits (owner_id, item, who, who_name, changes, before, at) select '${OWNER}', '${ITEM}', '${who}', 'x', '[{"was":"α","now":"β"}]', '<p>α</p>', now() - (i || ' minutes')::interval from generate_series(1, ${n}) i`);
  sit(MEMBER, 100); sit(OWNER, 1);
  ok("the newest eighty sittings stay", sql(`select count(*) from public.team_edits where item = '${ITEM}'`) === "80" && sql(`select count(*) from public.team_edits where item = '${ITEM}' and who = '${OWNER}'`) === "1");
  sql(`insert into public.team_here (item, who, who_name, place) values ('${ITEM}', '${MEMBER}', 'Μαρία', 2)`);
  ok("somebody is at one place at a time", refused(() => sql(`insert into public.team_here (item, who) values ('${ITEM}', '${MEMBER}')`), /duplicate key/));
  const tables = ["team_edits", "team_here"];
  ok("both are read and written by no account, and by nobody signed out", tables.every((t) => [[OWNER, "authenticated"], [MEMBER, "authenticated"], [MEMBER, "anon"]].every(([who, role]) => refused(() => as(who, `select * from public.${t}`, role), /permission denied/) && refused(() => as(who, `delete from public.${t}`, role), /permission denied/))));
  ok("row level security is on, with no policy on either", sql(`select count(*) from pg_class c where c.relname in ('${tables.join("','")}') and c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid = c.oid)`) === "2");
  ok("a project may be in common, and a line says what the team may do", sql(`insert into public.team_items (owner_id, shared_by, kind, item_id, title) values ('${OWNER}', '${MEMBER}', 'project', gen_random_uuid(), 'Γάμος') returning kind`) === "project" && sql(`insert into public.team_log (owner_id, who, what) values ('${OWNER}', '${OWNER}', 'lets') returning what`) === "lets");
  sql(`delete from public.team_items where id = '${ITEM}'`);
  ok("out of the space, who changed what and who is there go with it, and the document stays", sql(`select (select count(*) from public.team_edits where item = '${ITEM}') + (select count(*) from public.team_here where item = '${ITEM}')`) === "0" && sql(`select count(*) from public.user_documents where id = '${DOC}'`) === "1");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
