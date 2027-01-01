// A link for the customer, against a real PostgreSQL
// (supabase/migrations/20270110000000_client_links.sql, src/lib/client-link/store.ts).
//
// What only a database can say: that an account reads its own links and comments and nobody else's,
// that nobody writes either but the server, and that a link taken back takes its comments along.
//
// Run: npm run test:db -- client-link
//      DATABASE_URL=... node scripts/tests/client-link.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000071", B = "b2222222-0000-4000-8000-000000000072", LINK = "c3333333-0000-4000-8000-000000000071", ITEM = "d4444444-0000-4000-8000-000000000071", TOKEN = "abcdefghijklmnopqrstuvwxyz012345";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id in ('${A}','${B}');`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'client-a@example.com'), ('${B}', 'client-b@example.com')`);
try {
  sql(`insert into public.client_links (id, user_id, kind, item_id, token) values ('${LINK}', '${A}', 'document', '${ITEM}', '${TOKEN}')`);
  sql(`insert into public.client_comments (link_id, user_id, part, author, body) values ('${LINK}', '${A}', '4', 'Ελένη', 'Πιο φθηνό')`);
  ok("its owner reads the link and what was written", as(A, "select (select count(*) from public.client_links), (select body from public.client_comments)") === "1|Πιο φθηνό");
  ok("another account reads neither", as(B, "select (select count(*) from public.client_links), (select count(*) from public.client_comments)") === "0|0");
  ok("somebody with no account reads neither, address or not", ["client_links", "client_comments"].every((t) => refused(() => sql(`begin; set local role anon; select * from public.${t}; commit;`), /permission denied/)));
  ok("no account makes a link by itself", refused(() => as(A, `insert into public.client_links (user_id, kind, item_id, token) values ('${A}', 'slides', '${ITEM}', '${"x".repeat(32)}')`), /permission denied/));
  ok("...nor writes a comment in a customer's name", refused(() => as(A, `insert into public.client_comments (link_id, user_id, author, body) values ('${LINK}', '${A}', 'Ελένη', 'Τέλειο')`), /permission denied/));
  ok("...nor rewrites one, nor says that it was approved", refused(() => as(A, "update public.client_comments set body = 'x'"), /permission denied/) && refused(() => as(A, "update public.client_links set approved_at = now()"), /permission denied/));
  ok("a result has one link", refused(() => sql(`insert into public.client_links (user_id, kind, item_id, token) values ('${A}', 'document', '${ITEM}', '${"y".repeat(32)}')`), /duplicate key/));
  ok("an address is long and by chance, never words", refused(() => sql(`insert into public.client_links (user_id, kind, item_id, token) values ('${A}', 'posts', '${ITEM}', 'prosfora')`), /check/));
  ok("nothing else is a kind", refused(() => sql(`insert into public.client_links (user_id, kind, item_id, token) values ('${A}', 'agents', '${ITEM}', '${"z".repeat(32)}')`), /check/));
  ok("a comment has words and an end", refused(() => sql(`insert into public.client_comments (link_id, user_id, author, body) values ('${LINK}', '${A}', 'Ε', '')`), /check/) && refused(() => sql(`insert into public.client_comments (link_id, user_id, author, body) values ('${LINK}', '${A}', 'Ε', repeat('α', 1001))`), /check/));
  ok("a talk, a dashboard and a sheet are kinds too (20270114000000_view_links.sql)", ["chat", "dashboard", "sheet"].every((k, i) => { sql(`insert into public.client_links (user_id, kind, item_id, token) values ('${B}', '${k}', '${ITEM}', '${String(i).repeat(32)}')`); return true; }) && sql(`select count(*) from public.client_links where user_id = '${B}'`) === "3");
  sql(`delete from public.client_links where id = '${LINK}'`);
  ok("a link that is taken back takes its comments", sql(`select count(*) from public.client_comments where user_id = '${A}'`) === "0");
  sql(`insert into public.client_links (id, user_id, kind, item_id, token) values ('${LINK}', '${A}', 'document', '${ITEM}', '${TOKEN}'); insert into public.client_comments (link_id, user_id, author, body) values ('${LINK}', '${A}', 'Ελένη', 'x'); delete from auth.users where id = '${A}'`);
  ok("an account that goes takes both", sql(`select (select count(*) from public.client_links where user_id = '${A}'), (select count(*) from public.client_comments where user_id = '${A}')`) === "0|0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
