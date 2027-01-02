// Each person's own ready answers, against a real PostgreSQL (supabase/migrations/20270125000000_ready_answers.sql).
//
// What only a database can say: that no session reads one, one's own or another's; that a count is made by the server and has nobody in it; and that an
// account that is deleted takes its own with it and nobody else's (docs/BUILD-SPECS.md 2.14, scenarios 2, 11 and 12).
//
// Run: npm run test:db -- ready-answers
//      DATABASE_URL=... node scripts/tests/ready-answers.dbtest.mjs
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
const A = "a1111111-0000-4000-8000-000000000153", B = "b2222222-0000-4000-8000-000000000153", KEY = "a".repeat(64);
const as = (who, q, role = "authenticated", aal = "aal1") => `begin; set local role ${role}; set local request.jwt.claim.sub = '${who}'; set local request.jwt.claims = '{"sub":"${who}","role":"${role}","aal":"${aal}"}'; ${q}; commit;`;
const clean = () => sql(`delete from auth.users where id in ('${A}', '${B}'); delete from public.ready_counts where day = current_date;`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'ready-a@example.com'), ('${B}', 'ready-b@example.com')`);
try {
  const put = (who, key = KEY) => sql(`insert into public.ready_answers (user_id, key, answer, credits, cost_usd, expires_at) values ('${who}', '${key}', 'of ${who === A ? "a" : "b"}', 8, 0.02, now() + interval '7 days') returning id`).split("\n")[0];
  const mine = put(A), theirs = put(B);
  ok("the same question of two people is two rows, and of one person never two", sql("select count(*) from public.ready_answers") === "2" && refused(`insert into public.ready_answers (user_id, key, answer, credits, expires_at) values ('${A}', '${KEY}', 'x', 1, now())`, "duplicate key"));
  ok("no session reads one, not even its own", refused(as(A, "select * from public.ready_answers"), "permission denied") && refused(as("", "select * from public.ready_answers", "anon"), "permission denied") && refused(as(A, "select * from public.ready_counts"), "permission denied"));
  ok("...nor counts, nor writes", refused(as(A, `select public.ready_hit('${mine}', '${A}', 2)`), "permission denied") && refused(as(A, "select public.ready_count(1, 0, 0)"), "permission denied") && refused(as(A, `insert into public.ready_answers (user_id, key, answer, credits, expires_at) values ('${A}', '${"b".repeat(64)}', 'x', 1, now())`), "permission denied"));
  ok("a question is not kept as it was asked: only a hash fits", refused(`insert into public.ready_answers (user_id, key, answer, credits, expires_at) values ('${A}', 'what is my salary', 'x', 1, now())`, "check constraint"));
  sql(`select public.ready_hit('${mine}', '${A}', 2)`); sql(`select public.ready_hit('${mine}', '${A}', 2)`); sql("select public.ready_count(1, 1, 3)");
  ok("the day's numbers: how many, what they took, what they saved", sql("select given, credits, saved_usd, asked_again, disliked, kept from public.ready_counts where day = current_date") === "2|4|0.04|1|1|3", sql("select * from public.ready_counts"));
  ok("one of another is not counted as theirs", sql(`select public.ready_hit('${theirs}', '${A}', 2)`) === "f" && sql("select given from public.ready_counts where day = current_date") === "2");
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that is gone takes its own, and nobody else's", sql("select string_agg(answer, ',') from public.ready_answers") === "of b");
} finally { clean(); }
process.exit(end() > 0 ? 1 : 0);
