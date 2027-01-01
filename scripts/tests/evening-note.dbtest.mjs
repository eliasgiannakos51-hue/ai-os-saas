// The evening note's wish, against a real PostgreSQL (supabase/migrations/20270118000000_evening_note.sql).
//
// What only a database can say: that the person writes their wish and never the day it was sent, and that an
// hour of the morning is refused.
//
// Run: npm run test:db -- evening-note
//      DATABASE_URL=... node scripts/tests/evening-note.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000096";
const as = (q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${A}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id = '${A}'`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'evening-a@example.com')`);
try {
  as(`insert into public.morning_notes (user_id, evening, evening_hour, timezone, telegram, updated_at) values ('${A}', true, 21, 'Europe/Athens', false, now())`);
  ok("the person asks for an evening, and the morning stays off", sql(`select evening, evening_hour, wanted, hour from public.morning_notes where user_id = '${A}'`) === "t|21|f|8");
  ok("they never write the day it was sent", refused(() => as(`update public.morning_notes set last_evening = '2027-01-01' where user_id = '${A}'`), /permission denied/));
  ok("an hour of the morning is no evening", refused(() => as(`update public.morning_notes set evening_hour = 9 where user_id = '${A}'`), /check/));
  const take = () => sql(`with x as (update public.morning_notes set last_evening = '2027-01-06' where user_id = '${A}' and (last_evening is null or last_evening <> '2027-01-06') returning 1) select count(*) from x`);
  ok("the day is taken by one run", take() === "1" && take() === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
