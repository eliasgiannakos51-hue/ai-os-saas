// The number of a goal, against a real PostgreSQL (supabase/migrations/20270201000000_goal_measures.sql).
//
// What only a database can say: that it is of its own person and on their own goal, and goes with the goal.
//
// Run: npm run test:db -- goal-measures
//      DATABASE_URL=... node scripts/tests/goal-measures.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000201", B = "b1111111-0000-4000-8000-000000000201", G = "c1111111-0000-4000-8000-000000000201", H = "d1111111-0000-4000-8000-000000000201";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const put = (who, goal, more = "0, 30") => `insert into public.goal_measures (goal_id, user_id, name, start_value, target_value) values ('${goal}', '${who}', 'Πελάτες', ${more})`, clean = () => sql(`delete from auth.users where id in ('${A}', '${B}')`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'measure-a@example.com'), ('${B}', 'measure-b@example.com'); insert into public.ai_missions (id, user_id, goal) values ('${G}', '${A}', 'Πελάτες'), ('${H}', '${A}', 'Άλλο')`);
try {
  as(A, put(A, G));
  ok("set by its person on their own goal", as(A, "select name, target_value from public.goal_measures") === "Πελάτες|30.00");
  ok("one for each goal", refused(() => as(A, put(A, G)), /duplicate key/));
  ok("nobody else sees it, and a visitor none", as(B, "select count(*) from public.goal_measures") === "0" && refused(() => sql("begin; set local role anon; select * from public.goal_measures; commit;"), /permission denied/));
  ok("nobody puts one on somebody else's goal, in their own name or in the other's", refused(() => as(B, put(B, H)), /row-level security/) && refused(() => as(B, put(A, H)), /row-level security/));
  ok("nowhere to get is no goal", refused(() => as(A, put(A, H, "5, 5")), /check constraint/));
  sql(`delete from public.ai_missions where id = '${G}'`);
  ok("it goes with its goal", sql(`select count(*) from public.goal_measures where user_id = '${A}'`) === "0");
  as(A, put(A, H)); clean();
  ok("and with its person", sql(`select count(*) from public.goal_measures where goal_id = '${H}'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
