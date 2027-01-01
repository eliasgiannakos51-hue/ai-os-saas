// The desk of a card, against a real PostgreSQL (supabase/migrations/20270113000000_card_desk.sql).
//
// What only a database can say: that an account reads its own bookings and questions and nobody
// else's, that a visitor reads none, and that only the server writes.
//
// Run: npm run test:db -- card-desk
//      DATABASE_URL=... node scripts/tests/card-desk.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-0000000000a1", B = "b2222222-0000-4000-8000-0000000000a2", token = (c) => c.repeat(32);
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id in ('${A}','${B}')`);
const booking = (who, c, more = {}) => { const r = { name: "Μαρία", contact: "6971234567", day: "2027-02-01", hour: "20:30", people: 4, ...more }; return `insert into public.business_bookings (user_id, token, name, contact, day, hour, people) values ('${who}', '${token(c)}', '${r.name}', '${r.contact}', '${r.day}', '${r.hour}', ${r.people})`; };

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'desk-a@example.com'), ('${B}', 'desk-b@example.com')`);
try {
  sql(`insert into public.business_profiles (user_id, profile, card_slug, card_published) values ('${A}', '{"name":"Φούρνος"}', 'dbtest-fournos', true)`);
  ok("a profile that was there has nothing turned on", sql(`select desk::text from public.business_profiles where user_id = '${A}'`) === "{}");
  sql(booking(A, "a")); sql(booking(B, "b"));
  sql(`insert into public.business_unanswered (user_id, question) values ('${A}', 'Έχετε χωρίς γλουτένη;')`);
  ok("an account reads its own bookings and questions", as(A, "select count(*), max(name), max(status) from public.business_bookings") === "1|Μαρία|waiting" && as(A, "select count(*) from public.business_unanswered") === "1");
  ok("and nobody else's", as(B, "select count(*) from public.business_unanswered") === "0" && as(B, "select count(*) from public.business_bookings") === "1");
  ok("somebody with no account reads none", ["business_bookings", "business_unanswered"].every((t) => refused(() => sql(`begin; set local role anon; select * from public.${t}; commit;`), /permission denied/)));
  ok("only the server writes: not a booking, not an answer, not what is turned on", refused(() => as(A, booking(A, "c")), /permission denied/) && refused(() => as(A, "update public.business_bookings set status = 'yes'"), /permission denied/) && refused(() => as(A, "delete from public.business_unanswered"), /permission denied/) && refused(() => as(A, `update public.business_profiles set desk = '{"answers":true}'`), /permission denied/));
  ok("the profile itself is still theirs to write", as(A, `update public.business_profiles set profile = '{"name":"Άλλο"}' returning profile->>'name'`) === "Άλλο");
  ok("an hour is an hour, a token opens one booking, and the words have an end", refused(() => sql(booking(A, "d", { hour: "25:00" })), /check/) && refused(() => sql(booking(B, "a")), /unique/) && refused(() => sql(booking(A, "e", { people: 0 })), /check/) && refused(() => sql(`insert into public.business_unanswered (user_id, question) values ('${A}', repeat('α', 301))`), /check/));
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that goes takes them along", sql(`select (select count(*) from public.business_bookings where user_id = '${A}') + (select count(*) from public.business_unanswered where user_id = '${A}')`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
