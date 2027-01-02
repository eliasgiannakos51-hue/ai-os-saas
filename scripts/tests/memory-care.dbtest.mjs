// A memory that knows what may have changed, against a real PostgreSQL (supabase/migrations/20270124000000_memory_care.sql).
//
// What only a database can say: that a line steps aside whole and comes back whole, that no session moves, confirms or reads another person's, that
// who was told what is written by the server alone, and that what is deleted is gone from all three tables.
//
// Run: npm run test:db -- memory-care
//      DATABASE_URL=... node scripts/tests/memory-care.dbtest.mjs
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
const A = "a1111111-0000-4000-8000-000000000151", B = "b2222222-0000-4000-8000-000000000151";
const as = (who, q, role = "authenticated") => `begin; set local role ${role}; set local request.jwt.claim.sub = '${who}'; set local request.jwt.claims = '{"sub":"${who}","role":"${role}"}'; ${q}; commit;`;
const learn = (who, text) => sql(as(who, `select public.chat_memory_record('${text}', lower('${text}'), null)`)).split("\n").at(-1);
const texts = (table, who) => sql(as(who, `select memory_text from public.${table} order by memory_text`)).split("\n").filter(Boolean).join();
const clean = () => sql(`delete from auth.users where id in ('${A}', '${B}');`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'memory-a@example.com'), ('${B}', 'memory-b@example.com')`);
try {
  const athens = learn(A, "lives in athens"), tea = learn(A, "drinks tea"), patras = learn(A, "lives in patras"), others = learn(B, "lives in volos");
  sql(`update public.chat_memory set times_seen = 4, created_at = '2026-01-01', last_seen_at = '2026-02-01' where id = '${athens}'`);

  console.log("\nstepping aside");
  ok("the older line leaves, and the newer one and the rest stay", sql(as(A, `select public.memory_put_aside(array['${athens}']::uuid[], '${patras}')`)).endsWith("1") && texts("chat_memory", A) === "drinks tea,lives in patras" && texts("chat_memory_past", A) === "lives in athens");
  ok("it keeps when it was learned, how often it was said and what took its place", sql(`select learned_at::date, times_seen, replaced_by = '${patras}' from public.chat_memory_past where id = '${athens}'`) === "2026-01-01|4|t");
  ok("another's line does not move, and nothing moves for another's", sql(as(A, `select public.memory_put_aside(array['${others}']::uuid[], '${patras}')`)).endsWith("0") && sql(as(A, `select public.memory_put_aside(array['${tea}']::uuid[], '${others}')`)).endsWith("0") && texts("chat_memory", B) === "lives in volos");
  ok("a line does not step aside for itself", sql(as(A, `select public.memory_put_aside(array['${patras}']::uuid[], '${patras}')`)).endsWith("0") && texts("chat_memory", A).includes("patras"));

  console.log("\ncoming back");
  ok("nobody brings back another's", sql(as(B, `select coalesce(public.memory_bring_back('${athens}')::text, 'none')`)).endsWith("none") && texts("chat_memory_past", A) === "lives in athens");
  sql(as(A, `select public.memory_bring_back('${athens}')`));
  ok("the older one holds after all: it is back, confirmed, as it was, and the other steps aside for it", texts("chat_memory", A) === "drinks tea,lives in athens" && texts("chat_memory_past", A) === "lives in patras" && sql(`select id = '${athens}', times_seen, created_at::date, confirmed_at is not null from public.chat_memory where memory_text = 'lives in athens'`) === "t|4|2026-01-01|t");
  sql(as(A, `select public.memory_put_aside(array['${athens}']::uuid[], '${tea}')`));
  const again = learn(A, "lives in athens");
  sql(as(A, `select public.memory_bring_back('${athens}')`));
  ok("said again in the meantime: one line, and not two", sql(`select count(*), max(times_seen), bool_and(id = '${again}') from public.chat_memory where user_id = '${A}' and memory_text = 'lives in athens'`) === "1|5|t");

  console.log("\nit still holds");
  sql(`update public.chat_memory set confirmed_at = null where user_id = '${A}'`);
  ok("its person says so, and nobody else does", sql(as(B, `select coalesce(public.memory_confirm('${again}')::text, 'none')`)).endsWith("none") && sql(as(A, `select public.memory_confirm('${again}') is not null`)).endsWith("t") && sql(`select confirmed_at is not null from public.chat_memory where id = '${again}'`) === "t");
  ok("nobody at all is nobody", ["memory_confirm('" + again + "')", `memory_bring_back('${patras}')`, `memory_put_aside(array['${again}']::uuid[], '${again}')`].every((f) => refused(`begin; set local role authenticated; set local request.jwt.claim.sub = ''; set local request.jwt.claims = '{}'; select public.${f}; commit;`, "no authenticated user")));

  console.log("\nwho was told");
  ok("the server writes it for the lines of that person alone", sql(`select public.memory_told('${A}', array['${again}', '${others}']::uuid[], 'website')`) === "1" && sql(`select public.memory_told('${A}', array['${again}']::uuid[], 'website')`) === "1" && sql("select count(*) from public.chat_memory_uses") === "1");
  ok("no session writes it, by the function or by hand", refused(as(A, `select public.memory_told('${A}', array['${again}']::uuid[], 'posts')`), "permission denied") && refused(as(A, `insert into public.chat_memory_uses (memory_id, user_id, surface) values ('${again}', '${A}', 'posts')`), "permission denied"));
  ok("its person reads it, and nobody else", sql(as(A, "select surface from public.chat_memory_uses")) === "website" && sql(as(B, "select surface from public.chat_memory_uses")) === "");
  ok("a tool that does not exist is not one", refused(`select public.memory_told('${A}', array['${again}']::uuid[], 'wallet')`, "check constraint"));

  console.log("\nthe past is its person's");
  ok("nobody writes into it, and nobody else reads or deletes it", refused(as(A, `insert into public.chat_memory_past (id, user_id, memory_text, learned_at, last_seen_at) values (gen_random_uuid(), '${A}', 'x', now(), now())`), "permission denied") && refused(as(A, "update public.chat_memory_past set memory_text = 'x'"), "permission denied") && texts("chat_memory_past", B) === "" && (sql(as(B, "delete from public.chat_memory_past")), texts("chat_memory_past", A) === "drinks tea,lives in patras"));
  sql(as(A, "delete from public.chat_memory_past")); sql(as(A, `delete from public.chat_memory where id = '${again}'`));
  ok("what its person deletes is gone, with who was told it", texts("chat_memory_past", A) === "" && sql("select count(*) from public.chat_memory_uses") === "0");
  learn(A, "a"); learn(A, "b"); clean();
  ok("an account that is gone takes all of it", sql(`select (select count(*) from public.chat_memory where user_id = '${A}') + (select count(*) from public.chat_memory_past where user_id = '${A}')`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
