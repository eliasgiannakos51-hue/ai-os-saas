// The numbers that are watched, against a real PostgreSQL (supabase/migrations/20270117000000_dashboard_alerts.sql).
//
// What only a database can say: that nobody watches a number of somebody else's dashboard, that there is one
// for each number, and that they go with the dashboard.
//
// Run: npm run test:db -- dashboard-live
//      DATABASE_URL=... node scripts/tests/dashboard-live.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000094", B = "b2222222-0000-4000-8000-000000000095", ONE = "c3333333-0000-4000-8000-000000000094";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id in ('${A}','${B}');`);
const put = (who, tile = "t1", on = ONE) => as(who, `insert into public.dashboard_alerts (user_id, canvas_id, tile_id, above, limit_value, timezone) values ('${who}', '${on}', '${tile}', true, 1000, 'Europe/Athens')`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'alert-a@example.com'), ('${B}', 'alert-b@example.com')`);
try {
  sql(`insert into public.user_canvases (id, user_id, kind, title) values ('${ONE}', '${A}', 'dashboard', 'Έξοδα')`);
  put(A);
  ok("its owner sets one and reads it, and another account reads none", as(A, "select count(*) from public.dashboard_alerts") === "1" && as(B, "select count(*) from public.dashboard_alerts") === "0");
  ok("nobody sets one on somebody else's dashboard, in their own name or in the other's", refused(() => put(B, "t2"), /row-level security/) && refused(() => as(B, `insert into public.dashboard_alerts (user_id, canvas_id, tile_id, above, limit_value, timezone) values ('${A}', '${ONE}', 't3', true, 1, 'UTC')`), /row-level security/));
  ok("one for each number", refused(() => put(A), /duplicate key/));
  ok("another account takes none off", as(B, "with x as (delete from public.dashboard_alerts returning 1) select count(*) from x") === "0" && sql(`select count(*) from public.dashboard_alerts where user_id = '${A}'`) === "1");
  ok("somebody with no account reads none", refused(() => sql("begin; set local role anon; select * from public.dashboard_alerts; commit;"), /permission denied/));
  sql(`delete from public.user_canvases where id = '${ONE}'`);
  ok("the dashboard goes, and so does what was watched on it", sql(`select count(*) from public.dashboard_alerts where user_id = '${A}'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
