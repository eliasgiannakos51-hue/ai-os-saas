// Skills that can be written, against a real PostgreSQL
// (supabase/migrations/20270105000000_skills_write.sql, src/app/api/skills).
//
// What only a database can say: that a person writes their own and nobody else's, and that the
// fifty-first is refused whoever writes it.
//
// Run: npm run test:db -- skills-write
//      DATABASE_URL=... node scripts/tests/skills-write.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000051";
const B = "b2222222-0000-4000-8000-000000000052";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from public.user_skills where user_id in ('${A}','${B}'); delete from auth.users where id in ('${A}','${B}');`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'skills-a@example.com'), ('${B}', 'skills-b@example.com')`);
try {
  const id = as(A, `insert into public.user_skills (user_id, name, when_used, steps) values ('${A}', 'Προσφορά', 'όταν ζητάω', '["ένα","δύο"]') returning id`);
  ok("a person keeps one of their own, and it is followed from the start", sql(`select enabled, versions from public.user_skills where id = '${id}'`) === "t|[]");
  ok("changes it, and turns it off", as(A, `update public.user_skills set enabled = false, versions = '[{"name":"x"}]' where id = '${id}' returning enabled`) === "f");
  ok("another person reads none of them", as(B, `select count(*) from public.user_skills`) === "0");
  as(B, `update public.user_skills set name = 'x' where id = '${id}'`);
  as(B, `delete from public.user_skills where id = '${id}'`);
  ok("...changes none and deletes none", sql(`select name from public.user_skills where id = '${id}'`) === "Προσφορά");
  ok("nobody writes one in another's name, nor gives theirs away", refused(() => as(B, `insert into public.user_skills (user_id, name) values ('${A}', 'x')`), /row-level security/) && refused(() => as(A, `update public.user_skills set user_id = '${B}' where id = '${id}'`), /row-level security/));
  ok("without signing in there is nothing", refused(() => sql(`begin; set local role anon; insert into public.user_skills (user_id, name) values ('${A}', 'x'); commit;`), /permission denied|row-level security/));
  sql(`insert into public.user_skills (user_id, name) select '${A}', 'δεξιότητα ' || n from generate_series(2, 50) n`);
  ok("fifty, and the fifty-first is refused whoever writes it", sql(`select count(*) from public.user_skills where user_id = '${A}'`) === "50" && refused(() => as(A, `insert into public.user_skills (user_id, name) values ('${A}', 'x')`), /user_skills_most/) && refused(() => sql(`insert into public.user_skills (user_id, name) values ('${A}', 'x')`), /user_skills_most/));
  ok("another person's fifty are their own", as(B, `insert into public.user_skills (user_id, name) values ('${B}', 'x') returning name`) === "x");
  as(A, `delete from public.user_skills where id = '${id}'`);
  ok("one deleted makes room for one", as(A, `insert into public.user_skills (user_id, name) values ('${A}', 'y') returning name`) === "y");
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that goes takes its skills with it", sql(`select count(*) from public.user_skills where user_id = '${A}'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
