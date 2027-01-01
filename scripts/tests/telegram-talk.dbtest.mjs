// What the Telegram bot keeps, against a real PostgreSQL
// (supabase/migrations/20270106000000_telegram_talk.sql, src/lib/telegram/talk.ts).
//
// What only a database can say: that the day's spending adds up when two messages come at once,
// starts again the next day, and that nobody signed in can write a question or a spending.
//
// Run: npm run test:db -- telegram-talk
//      DATABASE_URL=... node scripts/tests/telegram-talk.dbtest.mjs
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
const A = "a1111111-0000-4000-8000-000000000061", B = "b2222222-0000-4000-8000-000000000062";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from public.telegram_seen where id like 't:%'; delete from auth.users where id in ('${A}','${B}');`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'tg-a@example.com'), ('${B}', 'tg-b@example.com')`);
sql(`insert into public.telegram_links (user_id, chat_id_fingerprint, chat_id_encrypted) values ('${A}', 'fp-a', 'x'), ('${B}', 'fp-b', 'x')`);
try {
  ok("a chat that was connected has an allowance from the start, and has spent nothing", sql(`select daily_credits, spent_credits from public.telegram_links where user_id = '${A}'`) === "100|0");
  ok("what is spent is added up", sql(`select public.telegram_spend('${A}', 7)`) === "7" && sql(`select public.telegram_spend('${A}', 5)`) === "12");
  await Promise.all(Array.from({ length: 12 }, () => promisify(execFile)("psql", args(`select public.telegram_spend('${A}', 1)`))));
  ok("twelve at once are twelve", sql(`select spent_credits from public.telegram_links where user_id = '${A}'`) === "24", sql(`select spent_credits from public.telegram_links where user_id = '${A}'`));
  sql(`update public.telegram_links set spent_on = spent_on - 1 where user_id = '${A}'`);
  ok("the next day begins at nothing", sql(`select public.telegram_spend('${A}', 3)`) === "3");
  ok("another account's is its own", sql(`select spent_credits from public.telegram_links where user_id = '${B}'`) === "0");
  ok("no allowance below nothing or above five thousand", refused(() => sql(`update public.telegram_links set daily_credits = -1 where user_id = '${A}'`), /check/) && refused(() => sql(`update public.telegram_links set daily_credits = 5001 where user_id = '${A}'`), /check/));
  sql(`insert into public.telegram_seen (id) values ('t:1')`);
  ok("the same message is kept once", refused(() => sql(`insert into public.telegram_seen (id) values ('t:1')`), /duplicate key/));
  ok("a signed-in account writes no allowance, no spending and no question", refused(() => as(A, `update public.telegram_links set daily_credits = 5000`), /permission denied/) && refused(() => as(A, `select public.telegram_spend('${A}', 0)`), /permission denied/) && refused(() => as(A, `insert into public.telegram_asks (user_id, kind) values ('${A}', 'agent_run')`), /permission denied/) && refused(() => as(A, `select * from public.telegram_seen`), /permission denied/));
  sql(`insert into public.telegram_asks (user_id, kind) values ('${A}', 'agent_run')`);
  const chat = sql(`insert into public.chat_conversations (user_id, title) values ('${A}', 'Telegram') returning id`);
  sql(`update public.telegram_links set conversation_id = '${chat}' where user_id = '${A}'; delete from public.chat_conversations where id = '${chat}'`);
  ok("a conversation deleted in Chat leaves the connection, to begin another", sql(`select conversation_id is null from public.telegram_links where user_id = '${A}'`) === "t");
  sql(`delete from auth.users where id = '${A}'`);
  ok("with the account goes all of it", sql(`select (select count(*) from public.telegram_asks where user_id = '${A}') + (select count(*) from public.telegram_links where user_id = '${A}')`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
