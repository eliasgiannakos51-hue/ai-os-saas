// A translation that opens again, against a real PostgreSQL
// (supabase/migrations/20270102030000_user_translations.sql, src/lib/translate/keep.ts).
//
// What only a database can say: whose it is, what its shape is held to, and that a file
// deleted from My Stuff leaves the words behind it.
//
// Run: npm run test:db -- user-translations
//      DATABASE_URL=... node scripts/tests/user-translations.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000011";
const B = "b2222222-0000-4000-8000-000000000012";
const FILE = "f3333333-0000-4000-8000-000000000013";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f) => { try { f(); return false; } catch (e) { return /row-level security|permission denied|violates (check|foreign)/.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from public.user_translations where user_id in ('${A}','${B}'); delete from public.user_files where user_id in ('${A}','${B}'); delete from auth.users where id in ('${A}','${B}');`);
const PIECES = `'[{"text":"Καλημέρα","marked":false}]'::jsonb`;
const add = (who, more = "") => as(who, `insert into public.user_translations (title, kind, from_language, pieces, results${more ? ", file_id" : ""}) values ('menu.docx', 'docx', 'el', ${PIECES}, '{"en":["Good morning"]}'${more ? `, '${more}'` : ""}) returning id`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'translate-a@example.com'), ('${B}', 'translate-b@example.com')`);
try {
  console.log("\n== whose it is ==");
  const id = add(A);
  ok("a person keeps, reads and changes their own", as(A, `update public.user_translations set results = results || '{"fr":["Bonjour"]}' where id = '${id}' returning results->'fr'->>0`) === "Bonjour");
  ok("another person reads none of them", as(B, `select count(*) from public.user_translations`) === "0");
  as(B, `update public.user_translations set title = 'x' where id = '${id}'`);
  as(B, `delete from public.user_translations where id = '${id}'`);
  ok("…changes none and deletes none", sql(`select title from public.user_translations where id = '${id}'`) === "menu.docx");
  ok("nobody writes one in another's name", refused(() => as(B, `insert into public.user_translations (user_id, title, kind, from_language, pieces) values ('${A}', 't', 'text', 'el', ${PIECES})`)));
  ok("without signing in there is nothing to read", refused(() => sql(`begin; set local role anon; select count(*) from public.user_translations; commit;`)));

  console.log("\n== what it holds ==");
  const bad = (columns) => refused(() => as(A, `insert into public.user_translations (title, kind, from_language, style, pieces) values (${columns})`));
  ok("a kind it does not know is refused", bad(`'t', 'exe', 'el', 'source', ${PIECES}`));
  ok("a tone it does not know is refused", bad(`'t', 'text', 'el', 'angry', ${PIECES}`));
  ok("pieces that are not a list are refused", bad(`'t', 'text', 'el', 'source', '{}'`));
  ok("more pieces than one file may have are refused", bad(`'t', 'text', 'el', 'source', (select jsonb_agg(g) from generate_series(1, 5001) g)`));
  sql(`insert into public.user_files (id, user_id, filename, file_type, size_bytes, storage_path, processing_status) values ('${FILE}', '${A}', 'menu.docx', 'docx', 10, '${A}/x.docx', 'ready')`);
  const withFile = add(A, FILE);
  sql(`delete from public.user_files where id = '${FILE}'`);
  ok("the original deleted from My Stuff: the words stay, the page goes", sql(`select coalesce(file_id::text, 'none'), results->'en'->>0 from public.user_translations where id = '${withFile}'`) === "none|Good morning");
  const was = sql(`select updated_at from public.user_translations where id = '${withFile}'`);
  sql(`select pg_sleep(0.02)`);
  as(A, `update public.user_translations set title = 'Κατάλογος' where id = '${withFile}'`);
  ok("a change moves it to the top of the list", sql(`select updated_at > '${was}' from public.user_translations where id = '${withFile}'`) === "t");
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that goes takes its translations with it", sql(`select count(*) from public.user_translations where user_id = '${A}'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
