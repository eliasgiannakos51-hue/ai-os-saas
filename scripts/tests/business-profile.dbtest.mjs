// The profile of a business, against a real PostgreSQL
// (supabase/migrations/20270108000000_business_profile.sql, src/app/api/business).
//
// What only a database can say: that an account writes its own and reads nobody else's, and that
// the address of a card and whether it is published are the server's to write.
//
// Run: npm run test:db -- business-profile
//      DATABASE_URL=... node scripts/tests/business-profile.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000061";
const B = "b2222222-0000-4000-8000-000000000062";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from public.business_profiles where user_id in ('${A}','${B}'); delete from auth.users where id in ('${A}','${B}');`);
/** What the app's own save becomes (src/app/api/business/route.ts): every column it was given, written over on the second time. */
const save = (who, body, whose = who) => as(who, `insert into public.business_profiles (user_id, profile, updated_at) values ('${whose}', '${body}', now()) on conflict (user_id) do update set user_id = excluded.user_id, profile = excluded.profile, updated_at = excluded.updated_at`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'business-a@example.com'), ('${B}', 'business-b@example.com')`);
try {
  save(A, '{"name":"Φούρνος"}');
  save(A, '{"name":"Φούρνος της Γειτονιάς"}');
  ok("written, and written over: one row for an account", sql(`select count(*), max(profile->>'name') from public.business_profiles where user_id = '${A}'`) === "1|Φούρνος της Γειτονιάς");
  ok("its owner reads it", as(A, `select profile->>'name' from public.business_profiles`) === "Φούρνος της Γειτονιάς");
  ok("another account reads none of it", as(B, `select count(*) from public.business_profiles`) === "0");
  ok("...and cannot write it in the owner's name, nor over it", refused(() => save(B, '{"name":"x"}', A), /row-level security/) && sql(`select profile->>'name' from public.business_profiles where user_id = '${A}'`) === "Φούρνος της Γειτονιάς");
  ok("nor can the owner give it to somebody else", refused(() => as(A, `update public.business_profiles set user_id = '${B}'`), /row-level security/));
  ok("the address of the card is not the account's to write", refused(() => as(A, `update public.business_profiles set card_slug = 'alpha-bank'`), /permission denied/) && refused(() => as(A, `update public.business_profiles set card_published = true`), /permission denied/));
  ok("...not even the first time", refused(() => as(B, `insert into public.business_profiles (user_id, profile, card_slug) values ('${B}', '{}', 'alpha-bank')`), /permission denied/));
  ok("nor its deletion", refused(() => as(A, `delete from public.business_profiles`), /permission denied/));
  sql(`update public.business_profiles set card_slug = 'fournos-tis-geitonias', card_published = true where user_id = '${A}'`);
  ok("published, a stranger still reads nothing from the table", refused(() => sql(`begin; set local role anon; select * from public.business_profiles; commit;`), /permission denied/));
  sql(`insert into public.business_profiles (user_id, profile) values ('${B}', '{}')`);
  ok("two cards never have one address", refused(() => sql(`update public.business_profiles set card_slug = 'fournos-tis-geitonias' where user_id = '${B}'`), /duplicate key/));
  ok("an address is small letters, digits and dashes", ["Fournos", "-a-b", "ab", "a b c", "a/../b"].every((s) => refused(() => sql(`update public.business_profiles set card_slug = '${s}' where user_id = '${B}'`), /business_profiles_slug_check/)));
  ok("a profile has an end", refused(() => sql(`update public.business_profiles set profile = jsonb_build_object('x', repeat('a', 200001)) where user_id = '${B}'`), /business_profiles_size_check/));
  sql(`delete from auth.users where id = '${A}'`);
  ok("an account that goes takes it along", sql(`select count(*) from public.business_profiles where user_id = '${A}'`) === "0");
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
