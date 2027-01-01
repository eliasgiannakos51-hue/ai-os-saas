// «Δεν μου κάνει», against a real PostgreSQL
// (supabase/migrations/20270109000000_credit_returns.sql, src/app/api/credits/returns).
//
// What only a database can say: that one charge goes back once, even when two presses arrive
// together; that the limits hold; and that nobody signed in can do it by themselves.
//
// Run: npm run test:db -- credit-returns
//      DATABASE_URL=... node scripts/tests/credit-returns.dbtest.mjs
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const args = (q) => ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q];
const sql = (q) => execFileSync("psql", args(q), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const later = (q) => promisify(execFile)("psql", args(q)).then((r) => r.stdout.trim());
const A = "a1111111-0000-4000-8000-000000000071", B = "b2222222-0000-4000-8000-000000000072";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const WORK = "AI usage (settled at real cost)";
const clean = () => sql(`delete from public.credit_returns where user_id in ('${A}','${B}'); delete from public.credit_transactions where user_id in ('${A}','${B}'); delete from public.user_credits where user_id in ('${A}','${B}'); delete from auth.users where id in ('${A}','${B}');`);
const paid = (who, credits, ago = "1 minute", description = WORK, type = "posts_generate") => sql(`insert into public.credit_transactions (user_id, amount, action_type, description, created_at) values ('${who}', ${-credits}, '${type}', '${description}', now() - interval '${ago}') returning id`);
const call = (who, id, cap = 100) => `select outcome, credits, left_this_month from public.return_credits('${who}', '${id}', ${cap}, 10, 0.3, 'wrong', 'δεν είχε τιμές')`;
const left = (who) => Number(sql(`select credits_remaining from public.user_credits where user_id = '${who}'`));

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'returns-a@example.com'), ('${B}', 'returns-b@example.com')`);
sql(`insert into public.user_credits (user_id, credits_remaining, credits_total) values ('${A}', 500, 1000), ('${B}', 500, 1000) on conflict (user_id) do update set credits_remaining = 500, credits_total = 1000`);
try {
  const one = paid(A, 30);
  ok("a charge goes back, whole", sql(call(A, one)) === "returned|30|70" && left(A) === 530);
  ok("it is in the ledger, so the balance can still be explained by it", sql(`select amount, action_type from public.credit_transactions where user_id = '${A}' and amount > 0`) === "30|credit_return");
  ok("with why", sql(`select feature, credits, reason, note from public.credit_returns where user_id = '${A}'`) === "posts_generate|30|wrong|δεν είχε τιμές");
  ok("once", sql(call(A, one)) === "already|0|70" && left(A) === 530);
  const both = paid(A, 20), answers = await Promise.all([later(call(A, both)), later(call(A, both)), later(call(A, both))]);
  ok("and once when three presses arrive together", answers.filter((x) => x === "returned|20|50").length === 1 && answers.filter((x) => x.startsWith("already")).length === 2 && left(A) === 550, answers);
  ok("not somebody else's", sql(call(B, paid(A, 5))) === "not_found|0|100" && left(B) === 500);
  ok("not after ten minutes", sql(call(A, paid(A, 5, "11 minutes"))) === "late|0|50");
  ok("a purchase taken back or a correction is no work of anybody's", sql(call(A, paid(A, 5, "1 minute", "Refunded pack", "purchase_reversal"))) === "not_found|0|50");
  ok("where less is left of the month than was paid, what is left goes back", sql(call(A, paid(A, 80))) === "returned|50|0" && left(A) === 600);
  ok("and then nothing until the next month", sql(call(A, paid(A, 5))) === "limit|0|0" && left(A) === 600);
  sql(`update public.credit_returns set created_at = now() - interval '40 days' where user_id = '${A}'`);
  ok("last month's do not count against this one", sql(call(A, paid(A, 5))) === "returned|5|95");
  const many = Array.from({ length: 5 }, () => sql(call(B, paid(B, 1), 1000)).split("|")[0]);
  ok("five are anybody's, and the sixth of six is not returning results", many.every((x) => x === "returned") && sql(call(B, paid(B, 1), 1000)).startsWith("often|0"), many);
  for (let i = 0; i < 20; i++) paid(B, 1, "2 hours");
  ok("...but one of many is", sql(call(B, paid(B, 1), 1000)).startsWith("returned|1"));
  ok("nobody signed in gives themselves credits", refused(() => as(A, call(A, one)), /permission denied/) && refused(() => sql(`begin; set local role anon; ${call(A, one)}; commit;`), /permission denied/));
  ok("nor writes that they were given", refused(() => as(A, `insert into public.credit_returns (user_id, transaction_id, credits, reason) values ('${A}', '${one}', 1, 'wrong')`), /permission denied/));
  ok("an account reads its own and nobody else's", Number(as(A, "select count(*) from public.credit_returns")) === 4 && as(A, `select count(*) from public.credit_returns where user_id = '${B}'`) === "0", as(A, "select count(*) from public.credit_returns"));
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that goes takes them along", sql(`select count(*) from public.credit_returns where user_id = '${A}'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
