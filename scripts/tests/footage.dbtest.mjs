// Videos and films, shot by shot, against a real PostgreSQL
// (supabase/migrations/20270103000000_footage.sql, src/lib/footage/make.ts).
//
// What only a database can say: whose a video is, that nobody can write themselves a clip
// that was never paid for, that a clip is taken by one alone, and what goes with what.
//
// Run: npm run test:db -- footage
//      DATABASE_URL=... node scripts/tests/footage.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000021";
const B = "b2222222-0000-4000-8000-000000000022";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f) => { try { f(); return false; } catch (e) { return /row-level security|permission denied|violates (check|foreign)/.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from public.footage_projects where user_id in ('${A}','${B}'); delete from auth.users where id in ('${A}','${B}');`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'footage-a@example.com'), ('${B}', 'footage-b@example.com')`);
try {
  console.log("\n== whose it is ==");
  const id = as(A, `insert into public.footage_projects (kind, title, plan) values ('video', 'Καλοκαίρι', '{"scenes":[]}') returning id`);
  ok("a person keeps, changes and reads their own", as(A, `update public.footage_projects set title = 'Φθινόπωρο' where id = '${id}' returning title`) === "Φθινόπωρο");
  ok("another person reads none of them", as(B, `select count(*) from public.footage_projects`) === "0");
  as(B, `update public.footage_projects set title = 'x' where id = '${id}'`);
  as(B, `delete from public.footage_projects where id = '${id}'`);
  ok("…changes none and deletes none", sql(`select title from public.footage_projects where id = '${id}'`) === "Φθινόπωρο");
  ok("nobody writes one in another's name", refused(() => as(B, `insert into public.footage_projects (user_id, kind, title, plan) values ('${A}', 'video', 't', '{}')`)));
  ok("without signing in there is nothing to read", refused(() => sql(`begin; set local role anon; select count(*) from public.footage_projects; commit;`)) && refused(() => sql(`begin; set local role anon; select count(*) from public.footage_takes; commit;`)));
  ok("a kind it does not know is refused", refused(() => as(A, `insert into public.footage_projects (kind, title, plan) values ('opera', 't', '{}')`)));

  console.log("\n== what was made, and paid ==");
  const take = sql(`insert into public.footage_takes (project_id, user_id, scene, kind, status, mode, size, seconds, credits) values ('${id}', '${A}', 's1', 'clip', 'working', 'normal', '720p', 7, 162) returning id`);
  ok("the owner reads it, and a stranger does not", as(A, `select credits from public.footage_takes where id = '${take}'`) === "162" && as(B, `select count(*) from public.footage_takes`) === "0");
  ok("nobody writes themselves a clip that was never paid for", refused(() => as(A, `insert into public.footage_takes (project_id, user_id, scene, kind, status) values ('${id}', '${A}', 's1', 'clip', 'ready')`)) && refused(() => as(A, `update public.footage_takes set status = 'ready' where id = '${take}'`)));
  ok("nor takes one away", refused(() => as(A, `delete from public.footage_takes where id = '${take}'`)));
  const claim = () => sql(`with c as (update public.footage_takes set status = 'storing' where id = '${take}' and status in ('working') returning 1) select count(*) from c`);
  ok("of two who come at once, one takes it", claim() === "1" && claim() === "0");
  ok("a state it does not know is refused", refused(() => sql(`update public.footage_takes set status = 'lost' where id = '${take}'`)));
  ok("a clip in 4K fits where the pictures are kept", sql(`select file_size_limit >= 524288000 and not public from storage.buckets where id = 'ai-images'`) === "t");

  console.log("\n== what goes with what ==");
  as(A, `delete from public.footage_projects where id = '${id}'`);
  ok("a video deleted takes its clips' rows with it", sql(`select count(*) from public.footage_takes where id = '${take}'`) === "0");
  as(A, `insert into public.footage_projects (kind, title, plan) values ('film', 'Το τελευταίο ταψί', '{}')`);
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that goes takes its films with it", sql(`select count(*) from public.footage_projects where user_id = '${A}'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
