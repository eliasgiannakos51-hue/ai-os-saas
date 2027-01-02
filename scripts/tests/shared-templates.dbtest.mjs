// What worked for others too, against a real PostgreSQL (supabase/migrations/20270126000000_shared_templates.sql).
//
// What only a database can say: that nobody reads what waits or who gave it, that the owner's yes is given once, that what others have does not say
// whose it was, and that it outlives the account while the line to it does not (docs/BUILD-SPECS.md 2.14, scenario 14).
//
// Run: npm run test:db -- shared-templates
//      DATABASE_URL=... node scripts/tests/shared-templates.dbtest.mjs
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
const A = "a1111111-0000-4000-8000-000000000154", SRC = "c3333333-0000-4000-8000-000000000154", SRC2 = "c3333333-0000-4000-8000-000000000155";
const as = (who, q, role = "authenticated", aal = "aal1") => `begin; set local role ${role}; set local request.jwt.claim.sub = '${who}'; set local request.jwt.claims = '{"sub":"${who}","role":"${role}","aal":"${aal}"}'; ${q}; commit;`;
const clean = () => sql(`delete from auth.users where id = '${A}'; delete from public.shared_templates where name like 'dbtest%';`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'offer-a@example.com')`);
try {
  const offer = (src) => sql(`insert into public.offered_templates (user_id, kind, source_id, locale, name, about, body) values ('${A}', 'helper', '${src}', 'el', 'dbtest', 'what it does', '{"does":"x"}') returning id`).split("\n")[0];
  const one = offer(SRC), two = offer(SRC2);
  ok("one thing is offered once", refused(`insert into public.offered_templates (user_id, kind, source_id, locale, name, about, body) values ('${A}', 'helper', '${SRC}', 'el', 'n', 'a', '{}')`, "duplicate key"));
  ok("no session reads or writes either table, or gives the yes", ["select * from public.offered_templates", "select * from public.shared_templates", `select public.template_decide('${one}', true)`, `update public.offered_templates set status = 'approved'`, `insert into public.shared_templates (kind, locale, name, about, body) values ('helper', 'el', 'n', 'a', '{}')`].every((q) => refused(as(A, q), "permission denied")));
  ok("a no: nothing is given", sql(`select public.template_decide('${two}', false)`) === "refused" && sql("select count(*) from public.shared_templates where name = 'dbtest'") === "0");
  ok("a yes: given once, however often it is pressed", sql(`select public.template_decide('${one}', true)`) === "approved" && sql(`select public.template_decide('${one}', true)`) === "none" && sql(`select public.template_decide('${two}', true)`) === "none" && sql("select count(*) from public.shared_templates where name = 'dbtest'") === "1");
  const columns = sql("select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema = 'public' and table_name = 'shared_templates'");
  ok("what others have does not say whose it was", columns === "about,body,created_at,id,kind,locale,name,taken" && sql("select count(*) from information_schema.table_constraints where table_schema = 'public' and table_name = 'shared_templates' and constraint_type = 'FOREIGN KEY'") === "0", columns);
  const given = sql(`select shared_id from public.offered_templates where id = '${one}'`);
  sql(`select public.template_taken('${given}')`); ok("one that is begun from is counted", sql(`select taken from public.shared_templates where id = '${given}'`) === "1");
  sql(`delete from auth.users where id = '${A}'`);
  ok("the account goes, and the line to it: what others have stays, and is nobody's", sql(`select count(*) from public.offered_templates where user_id = '${A}'`) === "0" && sql(`select count(*) from public.shared_templates where id = '${given}'`) === "1");
} finally { clean(); }
process.exit(end() > 0 ? 1 : 0);
