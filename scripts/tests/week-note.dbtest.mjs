// The week's wish, against a real PostgreSQL (supabase/migrations/20270202000000_week_note.sql).
//
// What only a database can say: that the person writes their wish and never when it went or to which talk, and that
// a talk that is deleted is forgotten and not the wish with it.
//
// Run: npm run test:db -- week-note
//      DATABASE_URL=... node scripts/tests/week-note.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000202", TALK = "c1111111-0000-4000-8000-000000000202";
const as = (q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${A}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id = '${A}'`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'week-a@example.com')`);
try {
  as(`insert into public.morning_notes (user_id, weekly, weekly_day, weekly_hour, timezone, telegram, updated_at) values ('${A}', true, 0, 18, 'Europe/Athens', false, now())`);
  ok("the person asks for their week, and the morning and the evening stay off", sql(`select weekly, weekly_day, weekly_hour, wanted, evening from public.morning_notes where user_id = '${A}'`) === "t|0|18|f|f");
  ok("they never write when it went, or to which talk", refused(() => as(`update public.morning_notes set last_week = '2027-01-04' where user_id = '${A}'`), /permission denied/) && refused(() => as(`update public.morning_notes set week_talk = null where user_id = '${A}'`), /permission denied/));
  ok("an eighth day, and the middle of the night, are refused", refused(() => as(`update public.morning_notes set weekly_day = 7 where user_id = '${A}'`), /check/) && refused(() => as(`update public.morning_notes set weekly_hour = 3 where user_id = '${A}'`), /check/));
  const take = () => sql(`with x as (update public.morning_notes set last_week = '2027-01-10' where user_id = '${A}' and (last_week is null or last_week <> '2027-01-10') returning 1) select count(*) from x`);
  ok("the day is taken by one run", take() === "1" && take() === "0");
  sql(`insert into public.chat_conversations (id, user_id, title) values ('${TALK}', '${A}', 'Η εβδομάδα σου'); update public.morning_notes set week_talk = '${TALK}' where user_id = '${A}'`);
  as(`delete from public.chat_conversations where id = '${TALK}'`);
  ok("a talk that is deleted is forgotten, and the wish stays", sql(`select weekly, week_talk is null from public.morning_notes where user_id = '${A}'`) === "t|t");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
