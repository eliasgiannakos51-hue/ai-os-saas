// What a contact is worth and when it was last touched, against a real PostgreSQL (supabase/migrations/20270130000000_lead_board.sql).
//
// What only a database can say: that any change to the contact's own words, stage or worth moves `touched_at`, whoever makes
// it, and that the server's own marks do not.
//
// Run: npm run test:db -- lead-board
//      DATABASE_URL=... node scripts/tests/lead-board.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000130", B = "b1111111-0000-4000-8000-000000000130", L = "c1111111-0000-4000-8000-000000000130";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id in ('${A}', '${B}')`), old = () => sql(`alter table public.leads disable trigger leads_touched; update public.leads set touched_at = now() - interval '20 days', quiet_told_at = now() - interval '1 day' where id = '${L}'; alter table public.leads enable trigger leads_touched;`), state = () => sql(`select touched_at > now() - interval '1 minute', quiet_told_at is null from public.leads where id = '${L}'`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'board-a@example.com'), ('${B}', 'board-b@example.com')`);
try {
  as(A, `insert into public.leads (id, user_id, lead_name) values ('${L}', '${A}', 'Άννα')`);
  ok("a new contact is touched now, and worth nothing yet", state() === "t|t" && sql(`select value is null from public.leads where id = '${L}'`) === "t");
  for (const [what, set] of [["its worth", "value = 480.50"], ["its stage", "stage = 'proposal'"], ["its next step", "next_steps = 'Τηλέφωνο'"], ["its name", "lead_name = 'Άννα Ρήγα'"]]) {
    old(); as(A, `update public.leads set ${set} where id = '${L}'`);
    ok(`${what} changed: touched now, and told of again later`, state() === "t|t");
  }
  old(); sql(`update public.leads set reminded_at = now() where id = '${L}'`);
  ok("the server's marks touch nothing", state() === "f|f");
  ok("less than nothing is no worth", refused(() => as(A, `update public.leads set value = -1 where id = '${L}'`), /check/));
  as(B, `update public.leads set value = 1 where id = '${L}'`);
  ok("somebody else changes nothing of it", sql(`select value from public.leads where id = '${L}'`) === "480.50");
  as(A, `with e as (insert into public.finance_entries (user_id, description, type, amount) values ('${A}', 'Άννα', 'income', 480.5) returning id) update public.leads set income_id = (select id from e) where id = '${L}'`);
  sql(`delete from public.finance_entries where user_id = '${A}'`);
  ok("an entry that is deleted leaves the contact, to be written again", sql(`select income_id is null from public.leads where id = '${L}'`) === "t");
  ok("nobody calls the trigger by itself", refused(() => as(A, "select public.lead_touched()"), /permission denied|trigger functions/));
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
