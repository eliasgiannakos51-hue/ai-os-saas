// Earlier versions of a piece of work, against a real PostgreSQL
// (supabase/migrations/20270101000000_work_versions.sql, src/lib/work/versions.ts),
// and where a reminder opens (20270101010000_assistant_task_url.sql).
//
// What only a database can say: one person never reads or writes another's
// version, nobody rewrites one that is kept, and the forty-first takes the
// oldest with it without touching another piece, another tool or another person.
//
// Run: npm run test:db -- work-versions
//      DATABASE_URL=... node scripts/tests/work-versions.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000001";
const B = "b2222222-0000-4000-8000-000000000002";
const DOC = "d3333333-0000-4000-8000-000000000003";
const OTHER = "d4444444-0000-4000-8000-000000000004";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f) => { try { f(); return false; } catch (e) { return /row-level security|permission denied|violates check/.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from public.assistant_tasks where user_id in ('${A}','${B}'); delete from public.work_versions where user_id in ('${A}','${B}'); delete from auth.users where id in ('${A}','${B}');`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'versions-a@example.com'), ('${B}', 'versions-b@example.com')`);
try {
  const keep = (who, tool, item, n = 1) => as(who, `insert into public.work_versions (tool, item_id, title, content, created_at) select '${tool}', '${item}', 'v' || g, '{"html":"x"}', now() + g * interval '1 second' from generate_series(1, ${n}) g`);
  console.log("\n== whose they are ==");
  keep(A, "document", DOC, 3);
  ok("a person keeps and reads their own", as(A, `select count(*) from public.work_versions`) === "3");
  ok("another person reads none of them", as(B, `select count(*) from public.work_versions`) === "0");
  ok("nobody writes one in another's name", refused(() => as(B, `insert into public.work_versions (user_id, tool, item_id, content) values ('${A}', 'document', '${DOC}', '{}')`)));
  ok("one that is kept is never rewritten, not even by its owner", refused(() => as(A, `update public.work_versions set title = 'x'`)));
  ok("a deletion by another person takes nothing", (as(B, `delete from public.work_versions where user_id = '${A}'`), sql(`select count(*) from public.work_versions where user_id = '${A}'`) === "3"));
  ok("without signing in there is nothing to read", refused(() => sql(`begin; set local role anon; select count(*) from public.work_versions; commit;`)));

  console.log("\n== the newest forty of each ==");
  keep(A, "document", OTHER, 2);
  keep(A, "slides", DOC, 2);
  keep(B, "document", DOC, 2);
  for (let i = 0; i < 45; i++) sql(`insert into public.work_versions (user_id, tool, item_id, title, content, created_at) values ('${A}', 'document', '${DOC}', 'n${i}', '{}', now() + interval '1 hour' + ${i} * interval '1 second')`);
  const left = sql(`select count(*), min(title), max(title) from public.work_versions where user_id = '${A}' and tool = 'document' and item_id = '${DOC}'`).split("|");
  ok("forty stay, and they are the newest", left[0] === "40" && sql(`select count(*) from public.work_versions where user_id = '${A}' and item_id = '${DOC}' and tool = 'document' and title in ('v1','v2','v3','n0','n4')`) === "0" && sql(`select count(*) from public.work_versions where title = 'n5' and user_id = '${A}'`) === "1", left);
  ok("another piece, another tool and another person keep theirs", sql(`select count(*) from public.work_versions where (user_id = '${A}' and item_id = '${OTHER}') or (user_id = '${A}' and tool = 'slides') or user_id = '${B}'`) === "6");
  ok("a name that is no tool's is refused", refused(() => as(A, `insert into public.work_versions (tool, item_id, content) values ('Drop Table', '${DOC}', '{}')`)));
  sql(`delete from auth.users where id = '${B}'`);
  ok("an account that goes takes its versions with it", sql(`select count(*) from public.work_versions where user_id = '${B}'`) === "0");

  console.log("\n== where a reminder opens ==");
  const task = (url) => sql(`insert into public.assistant_tasks (user_id, title, url) values ('${A}', 'Δημοσίευση', ${url === null ? "null" : `'${url}'`}) returning url`);
  ok("a page of the app, or none", task("/dashboard/posts?record=1") === "/dashboard/posts?record=1" && task(null) === "");
  ok("an address anywhere else is refused", refused(() => task("https://evil.example/")) && refused(() => task("//evil.example/dashboard/")) && refused(() => task("/login")));
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
