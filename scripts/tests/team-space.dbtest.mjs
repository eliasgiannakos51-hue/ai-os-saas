// A team's space, against a real PostgreSQL (supabase/migrations/20270119000000_team_space.sql).
//
// What only a database can say: that no account reaches its four tables by itself, not the team's owner either;
// that nobody changes what they may do; that a thing is in a team's space once; and what goes with whom.
//
// Run: npm run test:db -- team-space
//      DATABASE_URL=... node scripts/tests/team-space.dbtest.mjs
import { execFileSync } from "node:child_process";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally();
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const OWNER = "a1111111-0000-4000-8000-000000000119", MEMBER = "b2222222-0000-4000-8000-000000000119", THING = "c3333333-0000-4000-8000-000000000119", HASH = "0".repeat(64);
const as = (who, q, role = "authenticated") => sql(`begin; set local role ${role}; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id in ('${OWNER}','${MEMBER}');`);

clean();
sql(`insert into auth.users (id, email) values ('${OWNER}', 'team-owner@example.com'), ('${MEMBER}', 'team-member@example.com')`);
try {
  sql(`insert into public.team_members (owner_id, member_email, member_user_id, status) values ('${OWNER}', 'team-member@example.com', '${MEMBER}', 'active')`);
  ok("whoever was in a team before this is a member, as they were", sql(`select access from public.team_members where owner_id = '${OWNER}'`) === "member");
  ok("there are three things that somebody may be", refused(() => sql(`update public.team_members set access = 'superuser' where owner_id = '${OWNER}'`), /team_members_access_check/));
  ok("nobody makes themselves an admin, and the owner writes it through the server alone", [MEMBER, OWNER].every((who) => refused(() => as(who, `update public.team_members set access = 'admin' where owner_id = '${OWNER}'`), /permission denied/)));
  sql(`insert into public.team_items (owner_id, shared_by, kind, item_id, title) values ('${OWNER}', '${MEMBER}', 'sheet', '${THING}', 'Τιμές');
       insert into public.team_invite_links (owner_id, created_by, token_hash, access, expires_at) values ('${OWNER}', '${OWNER}', '${HASH}', 'viewer', now() + interval '7 days');
       insert into public.team_log (owner_id, who, who_name, what, about) values ('${OWNER}', '${MEMBER}', 'Μαρία', 'shared', 'Τιμές')`);
  const tables = ["team_items", "team_invite_links", "team_log", "team_comments"];
  ok("its four tables are read by no account, the owner's included, and by nobody signed out", tables.every((t) => [[OWNER, "authenticated"], [MEMBER, "authenticated"], [MEMBER, "anon"]].every(([who, role]) => refused(() => as(who, `select * from public.${t}`, role), /permission denied/))));
  ok("nor written, so nobody lets themselves in and nobody takes a line out", refused(() => as(MEMBER, `insert into public.team_invite_links (owner_id, created_by, token_hash, access, expires_at) values ('${OWNER}', '${MEMBER}', '${"1".repeat(64)}', 'admin', now() + interval '1 day')`), /permission denied/) && refused(() => as(MEMBER, "delete from public.team_log"), /permission denied/));
  ok("row level security is on, with no policy on any of them", sql(`select count(*) from pg_class c where c.relname in ('${tables.join("','")}') and c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid = c.oid)`) === "4");
  ok("a thing is in a team's space once", refused(() => sql(`insert into public.team_items (owner_id, shared_by, kind, item_id) values ('${OWNER}', '${OWNER}', 'sheet', '${THING}')`), /duplicate key/));
  ok("a link is kept as a hash and nothing shorter", refused(() => sql(`insert into public.team_invite_links (owner_id, created_by, token_hash, access, expires_at) values ('${OWNER}', '${OWNER}', 'abc', 'viewer', now())`), /check constraint/));
  const OWNED = "d4444444-0000-4000-8000-000000000119", said = (who, body, on = "null") => sql(`insert into public.team_comments (owner_id, item, reply_to, user_id, author, body) values ('${OWNER}', '${OWNED}', ${on}, '${who}', 'x', '${body}') returning id`).split("\n")[0];
  ok("a comment is on something that the team has, and is not empty", refused(() => said(MEMBER, "α"), /foreign key/) && (sql(`insert into public.team_items (id, owner_id, shared_by, kind, item_id, title) values ('${OWNED}', '${OWNER}', '${OWNER}', 'document', gen_random_uuid(), 'Όροι')`), refused(() => said(MEMBER, ""), /check constraint/)));
  const first = said(MEMBER, "Εδώ;"); said(OWNER, "Ναι", `'${first}'`);
  ok("a proposal stands in one of three ways and no other", refused(() => sql(`update public.team_comments set proposal_state = 'forced' where id = '${first}'`), /check constraint/) && sql(`update public.team_comments set proposal = '{"html":"x"}', proposal_state = 'open' where id = '${first}' returning proposal_state`).split("\n")[0] === "open");
  sql(`insert into public.business_profiles (user_id, profile) values ('${OWNER}', '{"name":"Φούρνος"}')`);
  ok("one business for a team is not shared until it is said, and no account says it by itself", sql(`select team_shared from public.business_profiles where user_id = '${OWNER}'`) === "f" && refused(() => as(OWNER, `update public.business_profiles set team_shared = true where user_id = '${OWNER}'`), /permission denied/) && as(MEMBER, `select count(*) from public.business_profiles`).includes("0"));
  sql(`delete from auth.users where id = '${MEMBER}'`);
  ok("an account that is deleted takes what it had put there, its words and its lines", sql(`select count(*) from public.team_items where shared_by = '${MEMBER}'`) === "0" && sql(`select count(*) from public.team_log where owner_id = '${OWNER}'`) === "0");
  ok("and what somebody else answered is still there, on its own", sql(`select body || '|' || coalesce(reply_to::text, 'none') from public.team_comments where owner_id = '${OWNER}'`) === "Ναι|none");
  sql(`delete from public.team_items where id = '${OWNED}'`);
  ok("what was said of something goes with it", sql(`select count(*) from public.team_comments where owner_id = '${OWNER}'`) === "0");
  sql(`delete from auth.users where id = '${OWNER}'`);
  ok("and with the owner goes the space", sql(`select (select count(*) from public.team_invite_links where owner_id = '${OWNER}') + (select count(*) from public.team_log where owner_id = '${OWNER}')`) === "0");
} finally {
  clean();
}

process.exit(end() > 0 ? 1 : 0);
