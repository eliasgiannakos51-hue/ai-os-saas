// Who wants a morning note, against a real PostgreSQL (supabase/migrations/20270112000000_morning_notes.sql).
//
// What only a database can say: that the wish is its person's and the day is the server's, that two
// runs at the same moment send one note, and that the money of yesterday is read as it was written.
//
// Run: npm run test:db -- morning
//      DATABASE_URL=... node scripts/tests/morning.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000091", B = "b2222222-0000-4000-8000-000000000092";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id in ('${A}','${B}')`);
const wish = (who, hour) => `insert into public.morning_notes (user_id, wanted, hour, timezone, telegram) values ('${who}', true, ${hour}, 'Europe/Athens', false) on conflict (user_id) do update set wanted = excluded.wanted, hour = excluded.hour`;

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'morning-a@example.com'), ('${B}', 'morning-b@example.com')`);
try {
  as(A, wish(A, 8));
  as(A, wish(A, 9));
  ok("the wish is written and changed by its person", as(A, "select wanted, hour, last_day is null from public.morning_notes") === "t|9|t");
  ok("nobody reads or writes another's, and a visitor none", as(B, "select count(*) from public.morning_notes") === "0" && refused(() => as(B, wish(A, 7)), /row-level security/) && refused(() => sql("begin; set local role anon; select * from public.morning_notes; commit;"), /permission denied/));
  ok("the last day is the server's", refused(() => as(A, "update public.morning_notes set last_day = null"), /permission denied/) && refused(() => as(A, `insert into public.morning_notes (user_id, last_day) values ('${A}', '2027-01-01')`), /permission denied/));
  ok("a morning hour and nothing else", refused(() => as(A, wish(A, 4)), /check/) && refused(() => as(A, wish(A, 12)), /check/));
  const claim = `update public.morning_notes set last_day = '2027-01-05' where user_id = '${A}' and (last_day is null or last_day <> '2027-01-05') returning 1`;
  ok("the first run takes the day and the second finds it taken", sql(claim) === "1" && sql(claim) === "");
  ok("and the next morning it is free again", sql(claim.replaceAll("2027-01-05", "2027-01-06")) === "1");
  // The same words that lib/morning/collect.ts asks, in SQL.
  sql(`insert into public.finance_entries (user_id, description, type, amount, occurred_at, created_at) values
    ('${A}', 'με ημέρα', 'income', 100, '2027-01-04T10:00Z', '2027-01-20T10:00Z'), ('${A}', 'χωρίς ημέρα', 'income', 20.5, null, '2027-01-04T11:00Z'), ('${A}', 'άλλης ημέρας', 'income', 999, '2026-12-01T10:00Z', '2027-01-04T12:00Z')`);
  const from = "'2027-01-03T22:00Z'", to = "'2027-01-04T22:00Z'";
  ok("yesterday's money is of the day it is about, or the day it was written when it says none", Number(sql(`select sum(amount) from public.finance_entries where user_id = '${A}' and ((occurred_at >= ${from} and occurred_at < ${to}) or (occurred_at is null and import_id is null and created_at >= ${from} and created_at < ${to}))`)) === 120.5);
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that goes takes its own along", sql(`select count(*) from public.morning_notes where user_id = '${A}'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
