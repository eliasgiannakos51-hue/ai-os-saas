// A team writes one sheet and one presentation together, against a real PostgreSQL (supabase/migrations/20270122000000_team_things.sql).
//
// What only a database can say: that the number goes up by one for each change of what is in it and is chosen by nobody, that of two
// who write over the same number one alone is written, and that a name or a date changed counts for nothing.
//
// Run: npm run test:db -- team-things
//      DATABASE_URL=... node scripts/tests/team-things.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const OWNER = "a1111111-0000-4000-8000-000000000131", SHEET = "c3333333-0000-4000-8000-000000000133", DECK = "d4444444-0000-4000-8000-000000000134", BOARD = "e5555555-0000-4000-8000-000000000135";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const over = (table, column, id, rev, json) => sql(`with w as (update public.${table} set ${column} = '${json}' where id = '${id}' and rev = ${rev} returning rev) select coalesce((select rev::text from w), 'none')`);
const clean = () => sql(`delete from auth.users where id = '${OWNER}';`);

clean();
sql(`insert into auth.users (id, email) values ('${OWNER}', 'things-owner@example.com')`);
try {
  sql(`insert into public.user_sheets (id, user_id, title, books) values ('${SHEET}', '${OWNER}', 'Έξοδα', '{"1":{"A1":"600"}}');
       insert into public.ai_presentations (id, user_id, title, slides) values ('${DECK}', '${OWNER}', 'Τράπεζα', '{"slides":[]}');
       insert into public.user_canvases (id, user_id, kind, title, content) values ('${BOARD}', '${OWNER}', 'whiteboard', 'Πλάνο', '{"items":[]}')`);
  for (const [name, table, column, id, one, two, same] of [["a sheet", "user_sheets", "books", SHEET, '{"1":{"A1":"650"}}', '{"1":{"A1":"700"}}', "title = 'Τα έξοδα', updated_at = now()"], ["a presentation", "ai_presentations", "slides", DECK, '{"slides":[1]}', '{"slides":[2]}', "title = 'Η τράπεζα'"], ["a whiteboard", "user_canvases", "content", BOARD, '{"items":[1]}', '{"items":[2]}', "title = 'Το πλάνο', updated_at = now()"]]) {
    ok(`${name}: over the number it was made from it is written, and the number goes up by one`, over(table, column, id, 0, one) === "1");
    ok("...over an older number nothing is written", over(table, column, id, 0, two) === "none" && sql(`select ${column}::text = '${one}'::jsonb::text from public.${table} where id = '${id}'`) === "t");
    ok("...the same again under another name is no change", sql(`update public.${table} set ${same}, ${column} = ${column} where id = '${id}' returning rev`) === "1");
    ok("...and nobody chooses the number, not even whoever has it", as(OWNER, `update public.${table} set rev = 99, ${column} = '${two}' where id = '${id}' returning rev`) === "2");
  }
  ok("a whiteboard can be in common, and what is none of these cannot", sql(`insert into public.team_items (owner_id, shared_by, kind, item_id, title) values ('${OWNER}', '${OWNER}', 'whiteboard', '${BOARD}', 'Πλάνο') returning lets`).startsWith("comment") && (() => { try { sql(`insert into public.team_items (owner_id, shared_by, kind, item_id, title) values ('${OWNER}', '${OWNER}', 'photo', '${BOARD}', 'x')`); return false; } catch (e) { return /team_items_kind_check/.test(String(e.stderr)); } })());
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
