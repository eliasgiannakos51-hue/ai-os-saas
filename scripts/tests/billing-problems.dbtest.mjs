// A failed payment's row, against a real PostgreSQL
// (supabase/migrations/20270107000000_billing_problems.sql, src/lib/billing/problems.ts).
//
// What only a database can say: that its person reads it and writes none of it, that more of a
// card than four digits is refused, and that a paused account is left out of what runs by itself.
//
// Run: npm run test:db -- billing-problems
//      DATABASE_URL=... node scripts/tests/billing-problems.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000071", B = "b2222222-0000-4000-8000-000000000072";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id in ('${A}','${B}');`);
const stopped = (id) => sql(`select count(*) from public.suspended_user_ids() where user_id = '${id}'`) === "1";

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'pay-a@example.com'), ('${B}', 'pay-b@example.com')`);
try {
  sql(`insert into public.billing_problems (user_id, stripe_invoice_id, amount_cents, failures, tries, last4, next_try_at) values ('${A}', 'in_1', 2900, 1, 1, '4242', now() + interval '1 day')`);
  ok("its person reads it", as(A, `select amount_cents, last4 from public.billing_problems`) === "2900|4242");
  ok("nobody else does", as(B, `select count(*) from public.billing_problems`) === "0");
  ok("and nobody signed in writes, changes or deletes one", refused(() => as(A, `update public.billing_problems set resolved_at = now()`), /permission denied/) && refused(() => as(A, `insert into public.billing_problems (user_id, stripe_invoice_id) values ('${A}', 'in_x')`), /permission denied/) && refused(() => as(A, `delete from public.billing_problems`), /permission denied/));
  ok("without signing in there is nothing", refused(() => sql(`begin; set local role anon; select * from public.billing_problems; commit;`), /permission denied/));
  ok("more of a card than four digits is refused", refused(() => sql(`update public.billing_problems set last4 = '4242424242424242' where user_id = '${A}'`), /check/));
  ok("one row for an invoice", refused(() => sql(`insert into public.billing_problems (user_id, stripe_invoice_id) values ('${A}', 'in_1')`), /duplicate key/));
  ok("a way to pay that is not https is refused", refused(() => sql(`update public.billing_problems set pay_url = 'javascript:alert(1)' where user_id = '${A}'`), /check/));
  ok("a payment that failed stops nothing by itself", !stopped(A));
  sql(`update public.billing_problems set paused_at = now(), next_try_at = null where user_id = '${A}'`);
  ok("paused, the account is left out of what runs by itself, and the other is not", stopped(A) && !stopped(B));
  sql(`update public.billing_problems set resolved_at = now() where user_id = '${A}'`);
  ok("paid, it is in again at once", !stopped(A));
  sql(`update auth.users set raw_app_meta_data = '{"suspended":"true"}' where id = '${B}'`);
  ok("an account the owner stopped is still stopped", stopped(B));
  ok("only the server asks who is stopped", refused(() => as(A, `select * from public.suspended_user_ids()`), /permission denied/));
  sql(`delete from auth.users where id = '${A}'`);
  ok("with the account goes its row", sql(`select count(*) from public.billing_problems where stripe_invoice_id = 'in_1'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
