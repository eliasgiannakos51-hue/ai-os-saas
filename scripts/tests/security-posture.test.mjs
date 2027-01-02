// Security-posture guard for the V1+V2 audit.
//
// Every check here encodes something that was VERIFIED by hand during the
// audit and would be silent if it regressed. Three categories:
//
//   1. Row Level Security. A table that ships without RLS is a total data
//      leak — every user reads every other user's rows through the anon
//      key, with no error and no log line. The schema enables it for the
//      23 module tables via `execute format(...)` loops rather than
//      literal statements, so a naive grep for "enable row level
//      security" MISSES them and reports a false catastrophe. This test
//      expands the loops.
//   2. API-route authorisation. Every route must either call
//      auth.getUser() or be on a short, explicitly-justified allowlist.
//   3. Orphaned maintenance work. releaseExpiredReservations was
//      documented in two places as "called by the daily cron" and had
//      zero callers. Documentation is not wiring.
//
// Run: node scripts/tests/security-posture.test.mjs
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { schemaSql } from "./lib/schema-sql.mjs";
// Section 6 reads BOTH sources of truth about the environment: the names
// the code actually reads (found two ways — see lib/env-usage.mjs), and
// the list that knows which of them are secrets.
import { envVarsReadByCode } from "../lib/env-usage.mjs";
const { loadTs: loadTsForEnv } = await import("./load-ts.mjs");
const { ENV_REQUIREMENTS } = await loadTsForEnv("src/lib/env-check.ts");

let pass = 0,
  fail = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual),
    e = JSON.stringify(expected);
  if (a === e) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}\n        expected ${e}\n        actual   ${a}`);
  }
}
function checkTrue(name, cond) {
  check(name, Boolean(cond), true);
}

// Was `supabase_full_project_backup.sql` — a snapshot of one project at
// one moment, which nothing built a database from. supabase/migrations is
// what does, so that is what the posture is measured against.
const sql = schemaSql();

console.log("== 1. Row Level Security covers every user-data table ==");

// A COMMENTED-OUT STATEMENT IS NOT A STATEMENT, and this search used to
// count one. `sql` is the raw concatenation of every migration, comments
// and all, so `-- alter table public.chat_messages enable row level
// security;` matched exactly as well as the live line: commenting out the
// RLS on a table full of chat history left this whole section green.
// security-posture.mutation.mjs did precisely that and nothing moved.
//
// Only the RLS parsing needs this. `created` anchors on `^create table`,
// which a commented line cannot satisfy, and the justification lists below
// are meant to read prose.
// LINE COMMENTS FIRST, THEN BLOCK COMMENTS, and the order is the whole
// finding rather than a style choice.
//
// Stripping block comments FIRST takes the live statement count from 86 to
// 28 — 58 tables vanish — and the first version of this line therefore did
// not strip them at all, on the guess that some migration had left a
// comment open. That guess was wrong, and the truth is better: every
// block-comment opener in the migrations was found and classified
// (2026-09-12, 71 files; re-run 2026-09-16 at 72 and unchanged — five
// openers, three real doc comments all closed, two inside `--` lines,
// none after code). To re-derive rather than trust this sentence:
//
//   grep -n '/''*' supabase/migrations/*.sql
//
// and check each hit for a `--` earlier on its own line.
//
//   baseline_schema.sql:919      inside a `--` line, and it is a GLOB —
//                                a slash-star wildcard at the end of the
//                                path src/components/entity-links
//   help_articles.sql:25         the same, a glob over the messages json
//   data_analysis_and_coding.sql three real doc comments, all closed
//
// So there is no unterminated comment in this schema and no SQL that
// Postgres silently skips — `--` runs to end of line, and the glob inside
// one is text. What the naive strip did was start a non-greedy match at
// that glob and end it at the first genuine closer 541,136 characters
// later, in a migration written a month afterwards, eating everything
// between. Removing the `--` lines first removes the fake opener with
// them, and the three real comments then strip correctly: 86 either way
// today, and a block-commented RLS statement is now caught too, which the
// line-only rule missed. security-posture.mutation.mjs has one of each.
//
// What is still not handled, deliberately: a block comment OPENED after
// code on the same line — a statement, a semicolon, then an opener —
// which the line rule cannot see. There is none today; if one appears,
// the count check below moves and this comment is where to start.
//
// (The two-character opener is spelled out nowhere above on purpose, and
// it took three attempts. comment-claims.test.mjs scans this tree for
// block comments with the same naive non-greedy regex. The first draft
// quoted the opener inside backticks; the second quoted the two migration
// globs verbatim, which contain it. Each time the paragraph opened a
// comment as far as that scan was concerned and ran on into live code —
// 6,297 characters the first time — and each time it was the census
// baseline in baselines.test.mjs that noticed, not a reading. The disease
// this paragraph describes, caught twice in the paragraph describing it.)
const sqlLive = sql
  .replace(/^[ \t]*--[^\n]*$/gm, " ")
  .replace(/\/\*[\s\S]*?\*\//g, " ");

// Tables enabled by a literal statement.
const literalRls = new Set(
  [...sqlLive.matchAll(/alter table (?:only )?(?:public\.)?"?([a-z_0-9]+)"?\s+enable row level security/gi)].map(
    (m) => m[1]
  )
);

// Tables enabled inside a `do $$ ... for t in select unnest(array[...])`
// loop. Expanding these is the whole point — grepping alone under-reports
// by 23 tables and turns a healthy schema into a fake emergency.
const loopRls = new Set();
for (const block of sqlLive.matchAll(/for t in\s+select unnest\(array\[([\s\S]*?)\]\)([\s\S]*?)end \$\$;/gi)) {
  const [, arrayBody, loopBody] = block;
  if (!/enable row level security/i.test(loopBody)) continue;
  for (const m of arrayBody.matchAll(/'([a-z_0-9]+)'/gi)) loopRls.add(m[1]);
}
checkTrue(`the dynamic loops were parsed (${loopRls.size} tables)`, loopRls.size >= 23);

const rlsEnabled = new Set([...literalRls, ...loopRls]);

// Every table the schema creates, minus the ones that hold no user data.
const created = new Set(
  [...sql.matchAll(/^create table (?:if not exists )?(?:public\.)?"?([a-z_0-9]+)"?/gim)].map((m) => m[1])
);

// Tables that intentionally carry NO per-user rows readable by a client.
// Each one is admin-client-only in application code — asserted below.
// DENY-ALL BY DESIGN: RLS on, no policy, so a user-scoped client sees
// nothing. Every one of these is read and written exclusively through
// createAdminClient(), which section 2 below asserts file by file.
//
// `production_errors` joined the list when this test started reading the
// real migrations instead of a hand-maintained backup snapshot. It was
// always deny-all — supabase/migrations/20260804000001_baseline_gaps.sql
// enables RLS on it and grants no policy — and the two places that touch
// it (the admin-gated /dashboard/system-health page and
// api/system-health/resolve) were always on the admin client. The old
// source simply did not carry the ALTER TABLE, so the check had nothing
// to see.
const ADMIN_ONLY_TABLES = new Set([
  // The owner's switches for new tools (MASTER Μέρος 13 Β, 2026-10-05):
  // deny-all to every client, read and written through createAdminClient()
  // only, the write behind isAdminEmail().
  "feature_flags",
  "rate_limit_log",
  "daily_ai_spend_tracking",
  "account_deletion_requests",
  "production_errors",
  // What every customer's spend triggered, with the numbers. RLS on with
  // NO policy is deny-all, which is stricter than any policy could be and
  // is exactly right here: a customer who could read this would learn the
  // shape of the whole business. Written and read only through
  // createAdminClient(), behind an isAdminEmail() gate on the page.
  "cost_alert_log",
  // V4 #26. The owner's view of the business: what every account pays,
  // what the whole book is worth, what it costs to run, and what the
  // owner typed in as marketing spend and cash in the bank. RLS on with
  // NO policy is deny-all — stricter than any policy could be, and the
  // right answer here because "owner" is decided in TypeScript by
  // isAdminEmail() and a second notion of owner living in the database is
  // one more thing to drift out of step with the first. Reached only
  // through createAdminClient(), behind that gate.
  "subscription_events",
  "subscriber_months",
  "revenue_snapshots",
  "business_inputs",
  // V4 #34/#35. Which model served which request, what the customer was
  // charged, and — the column that matters — what OUR failed cheap
  // attempts cost us. Deny-all for the same reason as the four above:
  // "owner" is decided in TypeScript by isAdminEmail(), and a customer
  // who could read it would learn our per-request margin. Reached only
  // through createAdminClient(), behind that gate.
  "routing_decisions",
  // iowork (Φάση 1, 2026-10-25). THE ODD ONE ON THIS LIST, and worth the
  // sentence: every table above is the owner's business data, kept from
  // customers. This one is the customer's own — a ten-minute handshake
  // row that, once claimed, even carries their user_id.
  //
  // Deny-all anyway, and that IS the argument. The row holds the eight
  // characters their computer is showing (IOWORK-SECURITY-PLAN §3), and a
  // policy letting an account select its own pending rows would be a
  // readable surface aimed at exactly the value a guesser wants. Nothing
  // needs to read it from a browser: the person types the code into a
  // route, and the desktop app collects by its 32-byte claim secret.
  // Neither is a SELECT. api/cron/scheduled-runs deletes rows past an hour.
  "iowork_pairings",
  // Telegram pairings (the owner's directive 24, κομμάτι 1): RLS on, no
  // policy, on purpose and for iowork_pairings' reason one line up. The
  // eight-character code sits here for ten minutes
  // (TELEGRAM_PAIRING_TTL_MINUTES, src/lib/telegram/pairing.ts), and a
  // policy letting an account SELECT its own pending rows is also a shape
  // a guesser can aim at. Nothing needs it from a browser:
  // api/telegram/link and lib/telegram/link-state.ts both read it through
  // createAdminClient, filtered on the caller's own id.
  "telegram_pairings",
  // What the bot asked with buttons, and which messages it has answered: the server's alone,
  // for the reasons in supabase/migrations/20270106000000_telegram_talk.sql.
  "telegram_asks",
  // A team's space (2027-01-01, 20270119000000_team_space.sql): read and written by the server, which asks on every request who
  // the person is in that team (src/lib/team/space-store.ts).
  "team_items",
  "team_invite_links",
  "team_log",
  "team_comments",
  // 20270121000000_team_write.sql: who changed what, and who is on the page now (src/lib/team/together-store.ts).
  "team_edits",
  "team_here",
  // Keys to the Ionexa API (20270123000000_api_keys.sql): what each hashes to. Its person is given the name and the days by src/lib/api/keys-store.ts.
  "api_keys",
  // 2027-01-02, 20270125000000_ready_answers.sql, 20270126000000_shared_templates.sql and 20270127000000_second_step.sql: each is given to its person by the server (src/lib/ready/store.ts, src/lib/templates/store.ts, api/account/second-step).
  "ready_answers",
  "ready_counts",
  "offered_templates",
  "shared_templates",
  "recovery_codes",
  // Who asked for what is not made (2027-01-01): read by the server for the owner's list, and by no account.
  "content_refusals",
  "telegram_seen",
  // Deferred account deletion (directive 39 Κομμάτι 3): RLS on, no
  // policy. The row holds the SHA-256 of the emailed cancel token, and
  // the person proves who they are with that token or with their session
  // — never by reading this table. Every query is in
  // lib/account/pending-deletion.ts, whose helpers take
  // ReturnType<typeof createAdminClient>; the callers are the confirm,
  // cancel and status routes and api/cron/execute-deletions.
  "pending_deletions",
  // The admin dashboard's audit trail (directive 42 Κομμάτι 9). The
  // owner's record of what staff did to which account, so a customer
  // reading it would learn who was looked at; one writing it could forge
  // or bury an entry. Written and read only in lib/admin/audit-log.ts,
  // through createAdminClient, behind the isAdminEmail gates of the
  // admin routes. RLS since 20261111000000_admin_audit_log_rls.sql — its
  // create migration had only a REVOKE.
  "admin_audit_log",
  // Discord (the owner's Discord directive, 2026-11-05): RLS on, no
  // policy, all grants revoked from anon and authenticated, deny-all for
  // the row-points-at-someone-else's-resource reason rather than the
  // pairing tables' secret-in-flight one — a client insert into
  // discord_guilds could claim a server it never ran OAuth for, and one
  // into discord_build_items could make Undo delete something that
  // existed before an apply. Read and written only through
  // createAdminClient() in lib/discord/store.ts, filtered on the
  // session's own user_id, which section 2 asserts file by file.
  "discord_guilds",
  "discord_builds",
  "discord_build_items",
  // FS1 live voice (20261124000000_voice_live_sessions.sql): billing and
  // lifecycle record. REVOKE ALL from anon, authenticated is in the
  // migration; the table has no grants and no policies. Every read and
  // write goes through createAdminClient() in api/voice/live/start, tick,
  // end and cron/voice-live-sweep. A client insert could open a session
  // row without paying; a client update could extend one past its paid
  // time.
  "voice_live_sessions",
  // Ionexa Payments (20261125000000_ionexa_payments.sql): all four tables
  // deny-all. REVOKE ALL from anon, authenticated is in the migration;
  // every read and write goes through createAdminClient() in
  // lib/payments/*.ts and api/payments/. A client insert into
  // payments_products could create a checkout that charges a stranger;
  // a client update to payments_accounts could fake payouts_enabled.
  "payments_accounts",
  "payments_products",
  "payments_transactions",
  "payments_payouts",
  "payments_subscriptions",
  "payments_coupons",
]);

const missing = [...created].filter((t) => !rlsEnabled.has(t)).sort();
check(`no user-data table is missing RLS (${created.size} tables checked)`, missing, []);

// The module tables specifically — the largest block and the one that is
// only covered dynamically.
const MODULE_TABLES = [
  "ideas", "competitors", "research", "finance_entries", "learning_entries",
  "trades", "decisions", "products", "content", "leads", "feedback",
  "metrics", "automations", "ai_agents", "ai_websites", "ai_apps",
  "ai_images", "ai_videos", "ai_coding_requests", "ai_data_analysis_requests",
  "ai_documents", "ai_presentations", "ai_campaigns",
];

// V3 feature tables, asserted by name for the same reason the module
// tables are: a count that moves tells you nothing about WHICH table lost
// its policies.
const V3_TABLES = [
  "user_agents",
  "agent_runs",
  "published_sites",
  "site_versions",
  "site_analytics",
  "user_integrations",
  "integration_sync_log",
  "user_files",
  "file_collections",
  "file_collection_items",
  "research_reports",
  "user_imports",
  "user_insights",
  "user_onboarding",
];
for (const t of MODULE_TABLES) {
  if (!rlsEnabled.has(t)) {
    fail++;
    console.log(`  FAIL  module table ${t} has no RLS`);
  }
}
check(`all ${MODULE_TABLES.length} module tables have RLS`, MODULE_TABLES.every((t) => rlsEnabled.has(t)), true);
check(`all ${V3_TABLES.length} V3 feature tables have RLS`, V3_TABLES.every((t) => rlsEnabled.has(t)), true);

// RLS with no policy denies everything to anon/authenticated (service_role
// bypasses) — correct for the admin-only tables, a bug for anything else.
const policyTables = new Set(
  [...sql.matchAll(/create policy[^;]*?\son\s+(?:public\.)?"?([a-z_0-9]+)"?/gis)].map((m) => m[1])
);
for (const t of [...MODULE_TABLES, ...V3_TABLES]) {
  checkTrue(`${t} has at least one policy`, policyTables.has(t) || loopRls.has(t));
}

// agent_runs is READ-ONLY to its owner by design: only the service-role
// client writes run history. A user who could insert here could fabricate
// runs; one who could delete could hide a run they were charged for.
const agentRunsPolicies = [...sql.matchAll(/create policy[^;]*?\son\s+(?:public\.)?"?agent_runs"?[^;]*/gis)].map(
  (m) => m[0]
);
checkTrue(`agent_runs has exactly one policy (${agentRunsPolicies.length})`, agentRunsPolicies.length === 1);
checkTrue("...and it is select-only", /for select/i.test(agentRunsPolicies[0] ?? ""));

// site_analytics is read-only to its owner for the same reason: only the
// public serving route writes counts, through the service-role client.
const analyticsPolicies = [...sql.matchAll(/create policy[^;]*?\son\s+(?:public\.)?"?site_analytics"?[^;]*/gis)].map(
  (m) => m[0]
);
checkTrue(`site_analytics has exactly one policy (${analyticsPolicies.length})`, analyticsPolicies.length === 1);
checkTrue("...and it is select-only", /for select/i.test(analyticsPolicies[0] ?? ""));

// integration_sync_log is the user-facing audit trail of what the AI read
// from their mail and files. A user-writable audit trail is not an audit
// trail, so it is select-only for exactly the same reason agent_runs is.
const syncLogPolicies = [
  ...sql.matchAll(/create policy[^;]*?\son\s+(?:public\.)?"?integration_sync_log"?[^;]*/gis),
].map((m) => m[0]);
checkTrue(`integration_sync_log has exactly one policy (${syncLogPolicies.length})`, syncLogPolicies.length === 1);
checkTrue("...and it is select-only", /for select/i.test(syncLogPolicies[0] ?? ""));

// The tables holding third-party OAuth tokens must be reachable ONLY by
// their owner. A policy here that was not scoped to auth.uid() would hand
// every stored Gmail grant to anyone with the anon key, which ships in the
// client bundle.
const integrationPolicies = [
  ...sql.matchAll(/create policy[^;]*?\son\s+(?:public\.)?"?user_integrations"?[^;]*/gis),
].map((m) => m[0]);
checkTrue(`user_integrations has policies (${integrationPolicies.length})`, integrationPolicies.length >= 1);
checkTrue(
  "...and every one is scoped to auth.uid()",
  integrationPolicies.every((p) => /auth\.uid\(\) = user_id/.test(p))
);
// The columns are ciphertext, and the schema must keep saying so: a column
// renamed to `access_token` would be a plaintext-shaped invitation.
checkTrue(
  "the token columns are named as ciphertext",
  /access_token_encrypted/.test(sql) && /refresh_token_encrypted/.test(sql)
);
checkTrue("...and no plaintext token column exists", !/\baccess_token text\b/.test(sql));

// The File Workspace holds the most sensitive objects this product
// touches — contracts, payroll, medical letters. Three things must stay
// true, and each has been a real bug in some product at some point:
//   1. every policy is scoped to the owner;
//   2. the bucket is PRIVATE (a public bucket makes every RLS policy
//      above it decorative, because the object URL bypasses the table);
//   3. account deletion clears the OBJECTS, which nothing cascades.
const filePolicies = [...sql.matchAll(/create policy[^;]*?\son\s+(?:public\.)?"?user_files"?[^;]*/gis)].map(
  (m) => m[0]
);
checkTrue(`user_files has policies (${filePolicies.length})`, filePolicies.length >= 1);
checkTrue(
  "...and every one is scoped to auth.uid()",
  filePolicies.every((p) => /auth\.uid\(\) = user_id/.test(p))
);
const bucketInsert = /insert into storage\.buckets[^;]*'user-files'[^;]*;/is.exec(sql)?.[0] ?? "";
checkTrue("the user-files bucket is declared", bucketInsert.length > 0);
checkTrue("...and it is PRIVATE", /,\s*false\s*\)/.test(bucketInsert));
// `on conflict do update set public = false` is what makes a bucket that
// was flipped public in the dashboard get CORRECTED by running the
// schema, rather than silently left open.
checkTrue("...and re-running the schema forces it private again", /on conflict[^;]*public\s*=\s*false/is.test(bucketInsert));
const objectPolicies = [
  ...sql.matchAll(/create policy[^;]*?\son\s+storage\.objects[^;]*/gis),
].map((m) => m[0]).filter((p) => p.includes("user-files"));
checkTrue(`the bucket's own object policies exist (${objectPolicies.length})`, objectPolicies.length >= 3);
checkTrue(
  "...and every one matches the owner's folder",
  objectPolicies.every((p) => /auth\.uid\(\)::text = \(storage\.foldername\(name\)\)\[1\]/.test(p))
);

// V3 Task 16 (Instant Value). Two things must stay true here, and both
// are about a flag that decides whether real money is spent for free.
//
//   1. `user_insights` has NO delete policy. An insight is DISMISSED,
//      not erased: the row records that a claim was made about somebody's
//      business and what numbers it rested on, and a user who could
//      delete it could also make a wrong claim unanswerable.
//   2. The free activation run is claimed by a CONDITIONAL UPDATE in the
//      database, granted only to service_role. A read-then-write in
//      application code would hand two requests the same free run, and
//      the user owns their user_onboarding row, so the flag has to be out
//      of their reach even though the row is not.
const insightPolicies = [...sql.matchAll(/create policy[^;]*?\son\s+(?:public\.)?"?user_insights"?[^;]*/gis)].map(
  (m) => m[0]
);
checkTrue(`user_insights has policies (${insightPolicies.length})`, insightPolicies.length >= 1);
checkTrue(
  "...every one scoped to auth.uid()",
  insightPolicies.every((p) => /auth\.uid\(\) = user_id/.test(p))
);
checkTrue(
  "...and none of them is a delete policy",
  insightPolicies.every((p) => !/for delete/i.test(p))
);

const claimFn = /create or replace function public\.claim_activation_run[\s\S]*?\$\$;/i.exec(sql)?.[0] ?? "";
checkTrue("the activation claim is a database function", claimFn.length > 0);
checkTrue("...that is security definer", /security definer/i.test(claimFn));
// The `where activation_used_at is null` is what makes it exactly-once.
checkTrue("...and claims conditionally, not by read-then-write", /activation_used_at is null/i.test(claimFn));
checkTrue(
  "...and is granted ONLY to service_role",
  /grant execute on function public\.claim_activation_run\(uuid\) to service_role/i.test(sql) &&
    /revoke all on function public\.claim_activation_run\(uuid\) from authenticated/i.test(sql)
);
// The route that records onboarding progress must never write the
// billing flag, even though the user owns that row.
const onboardingRoute = readFileSync("src/app/api/onboarding/route.ts", "utf8");
checkTrue(
  "the onboarding route never sets activation_used_at",
  !/activation_used_at\s*[:=]/.test(onboardingRoute)
);

// THE GRANT, NOT ONLY THE ROUTE (2026-11-05 review, A2). The baseline's
// UPDATE policy sat on Supabase's table-wide UPDATE grant, so
// activation_used_at was writable through the account's own session
// whatever the route above did. The effective grant is REPLAYED over every
// migration in order: Supabase starts it table-wide, a table-wide revoke
// empties it, a column grant adds to it.
let onboardingUpdate = { tableWide: true, cols: new Set() };
for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
  const text = readFileSync(`supabase/migrations/${f}`, "utf8").replace(/--[^\n]*/g, "");
  for (const m of text.matchAll(/\b(grant|revoke)\s+update(?:\s*\(([^)]*)\))?\s+on\s+(?:table\s+)?public\.user_onboarding\s+(?:to|from)\s+([^;]*);/gi)) {
    if (!/\bauthenticated\b/.test(m[3])) continue;
    const cols = (m[2] ?? "").split(",").map((c) => c.trim()).filter(Boolean);
    if (m[1].toLowerCase() === "revoke") {
      if (cols.length === 0) onboardingUpdate = { tableWide: false, cols: new Set() };
      else for (const c of cols) onboardingUpdate.cols.delete(c);
    } else if (cols.length === 0) onboardingUpdate.tableWide = true;
    else for (const c of cols) onboardingUpdate.cols.add(c);
  }
}
checkTrue("the account's UPDATE on user_onboarding is a column list, not the whole table", !onboardingUpdate.tableWide);
checkTrue("...and activation_used_at is not on it", !onboardingUpdate.cols.has("activation_used_at"));
// The population: every column the app writes through the account's OWN
// client — each one must be on the list, or that write fails in production.
const onboardingWritten = new Set();
const onboardingWriters = [];
(function walkOnboarding(dir) {
  for (const e of readdirSync(dir)) {
    const f = `${dir}/${e}`;
    if (statSync(f).isDirectory()) walkOnboarding(f);
    else if (/\.(ts|tsx)$/.test(e)) {
      const code = readFileSync(f, "utf8");
      if (!/supabase\s*\.from\("user_onboarding"\)\s*\.(update|upsert)\(/.test(code)) continue;
      onboardingWriters.push(f);
      for (const m of code.matchAll(/\.from\("user_onboarding"\)\s*\.update\(\{([^}]*)\}/g)) for (const k of m[1].matchAll(/\b([a-z_]+):/g)) onboardingWritten.add(k[1]);
      for (const m of code.matchAll(/\bupdate\.([a-z_]+)\s*=/g)) onboardingWritten.add(m[1]);
      for (const m of code.matchAll(/const update[^=]*=\s*\{([^}]*)\}/g)) for (const k of m[1].matchAll(/\b([a-z_]+):/g)) onboardingWritten.add(k[1]);
    }
  }
})("src");
checkTrue(`the account's own writes to user_onboarding were found (${onboardingWriters.length} files, ${onboardingWritten.size} columns)`, onboardingWriters.length >= 2 && onboardingWritten.size >= 4);
for (const c of onboardingWritten) checkTrue(`...${c} is on the account's UPDATE list`, onboardingUpdate.cols.has(c));

// The importer stamps user_id from the SESSION and drops any that came
// in on the row. The rows originate from a model's output and a user's
// file, and neither gets a say in whose account they land in.
const applySrc = readFileSync("src/lib/import/apply.ts", "utf8");
checkTrue("imported rows are stamped with the session user", /user_id: userId/.test(applySrc));
checkTrue(
  "...through a field allowlist, so an incoming user_id cannot survive",
  /allowedKeys\.has\(key\)/.test(applySrc)
);

// Formula injection. The export path is where a stored payload actually
// executes, so the defence has to be there and not only on import.
const csvExport = readFileSync("src/lib/download/table-csv.ts", "utf8");
checkTrue("the CSV export defuses formula cells", /neutraliseFormula/.test(csvExport));

// published_sites must NOT be publicly readable. The anon key is printed
// in the client bundle, so a "true" select policy here would hand every
// site row — user_id included — to anyone who asked.
const publishedPolicies = [...sql.matchAll(/create policy[^;]*?\son\s+(?:public\.)?"?published_sites"?[^;]*/gis)].map(
  (m) => m[0]
);
checkTrue(`published_sites has policies (${publishedPolicies.length})`, publishedPolicies.length >= 1);
checkTrue(
  "...and every one of them is scoped to auth.uid()",
  publishedPolicies.every((p) => /auth\.uid\(\) = user_id/.test(p))
);

const silentlyDenied = [...rlsEnabled].filter(
  (t) => !policyTables.has(t) && !loopRls.has(t) && !ADMIN_ONLY_TABLES.has(t)
).sort();
check("no table is RLS-enabled with no policy and no justification", silentlyDenied, []);

console.log("\n== 2. the admin-only tables are never touched with a user client ==");
// If one of these were ever read through createClient(), the deny-all RLS
// above would make it return zero rows with NO error — the exact silent
// failure mode this app has been bitten by before.
function walk(dir) {
  const out = [];
  // SORTED. readdirSync promises no order, so an offender list built from
  // an unsorted walk comes out in a different sequence on a filesystem
  // that hands the files back differently — and a failure whose lines
  // move between machines is a failure two people cannot compare.
  // scripts/scan-order-dependence.mjs found this file by running it twice
  // with every listing reversed.
  for (const e of [...readdirSync(dir)].sort()) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(p)) out.push(p);
  }
  return out;
}
const srcFiles = walk("src");
for (const table of ADMIN_ONLY_TABLES) {
  const users = srcFiles.filter((f) => readFileSync(f, "utf8").includes(`from("${table}")`));
  checkTrue(`${table} is queried somewhere`, users.length > 0);
  for (const f of users) {
    const src = readFileSync(f, "utf8");
    checkTrue(`${table} in ${f} uses the admin client`, src.includes("createAdminClient"));
  }
}

console.log("\n== 3. every API route authenticates, or is justified ==");
// EVERY route handler in the app, not just the ones under /api. The public
// site route added by V3 Task 2 lives at src/app/s/[subdomain]/route.ts and
// would have been invisible to a scan of src/app/api alone — which is
// precisely the kind of route that most needs to be on a justified list.
//
// AND NOT ONLY THE FILES CALLED route.ts. Widening by DIRECTORY, which is
// what the paragraph above did, does not widen by KIND: Next.js turns five
// filenames into a public HTTP response, and sitemap.ts is one of them.
// src/app/sitemap.ts reads published_sites THROUGH THE ADMIN CLIENT and
// establishes no session — correctly, it serves live sites' public URLs to
// crawlers — and it sat outside this scan's population for its whole life
// because of how it is named. Found on 2026-09-16 by listing what reads a
// table under src/app rather than what matches a filename.
const ENDPOINT_FILES = /(^|\/)(route\.tsx?|sitemap\.ts|robots\.ts|manifest\.ts|opengraph-image\.tsx)$/;
const routes = walk("src/app").filter((f) => ENDPOINT_FILES.test(f.replace(/\\/g, "/")));
checkTrue(`routes discovered (${routes.length})`, routes.length >= 40);
// A FLOOR ON EACH KIND, because the population is the finding here. A
// regex that stopped matching one of the four non-route names would take
// those endpoints out of the scan and leave every line below green.
for (const name of ["sitemap.ts", "robots.ts", "manifest.ts", "opengraph-image.tsx"]) {
  checkTrue(
    `...including src/app/${name}`,
    routes.some((f) => f.replace(/\\/g, "/").endsWith(`/${name}`)),
    `${name} produces a public response and is not in the population`
  );
}

// Routes that legitimately have no logged-in user. Each is load-bearing
// and was read line-by-line in the audit; the reason is recorded here so a
// future addition to this list is a deliberate decision, not a drift.
const NO_SESSION_BY_DESIGN = {
  "src/app/api/auth/login/route.ts": "creates the session; rate-limited per IP",
  "src/app/api/signup/route.ts": "creates the account; rate-limited",
  "src/app/api/reports/content/route.ts":
    "a report of a published page by anybody (docs/QUEUE.md CM43.4; Regulation (EU) 2022/2065, article 16, asks that it needs no account). It writes one row and reads none, ten an hour from one place.",
  "src/app/api/business/desk/ask/route.ts":
    "a customer with no account asks a question on a business card (docs/MASTER.md, Part 18 §4.10). The card's address finds its owner (lib/business/desk-store.ts, frontOf), who must have published it and turned questions on; the answer is made only of what that card already shows, twenty an hour from one place and as many a day as the owner set.",
  "src/app/api/business/desk/book/route.ts":
    "a customer with no account asks for a booking on a business card (docs/MASTER.md, Part 18 §5.2). The card's address finds its owner (lib/business/desk-store.ts, frontOf), who must have turned bookings on; it writes one row under that owner and reads nothing of the account.",
  "src/app/api/client-links/public/route.ts":
    "a customer with no account comments on a result or approves it (docs/MASTER.md, Part 18 §5.9). The 32 random characters of its address are the permission (lib/client-link/store.ts, linkAt), asked with the owner's switch on every request; it writes one row of text under that link and reads nothing else of the account.",
  "src/app/c/[token]/picture/route.ts":
    "a picture of a customer's page, by its place in the result and never by a path. The same 32 characters let it in, the picture comes only from the folder of the link's own owner, and it stops with the link.",
  "src/app/api/app/[slug]/records/route.ts":
    "an app's public address (numbers 169 and 172, 2026-12-20): the caller is the app owner's customer and has no session by design. " +
    "The app is found by its public_slug and re-checked on every call (lib/apps/app-public-server.ts); rows are written only into a collection a customer FORM points at, " +
    "read and deleted only by the visitor key that wrote them (stored as SHA-256), 20/hour per address, 300/hour per app, honeypot-filtered.",
  "src/app/api/contact/route.ts":
    "the public contact form: somebody who cannot sign in is exactly who needs it. " +
    "Rate-limited to 5/hour per IP through consume_rate_limit, honeypot-filtered, and " +
    "the recipient is FIXED to ADMIN_EMAILS — the sender's address is only ever reply-to " +
    "and never selects a destination, which is the difference between a contact form and " +
    "an open relay. Nothing is stored.",
  "src/app/api/iowork/pair/route.ts":
    "the iowork desktop app asking for a pairing code, BEFORE any account is " +
    "involved — that is the whole step, and there is no session to check because " +
    "the app was just installed and belongs to nobody. It accepts an operating " +
    "system and a label, writes one ten-minute row, and returns a code plus a " +
    "32-byte claim secret. Rate-limited to 10/hour per IP through " +
    "consume_rate_limit. It reads nothing, charges nothing, and the row it " +
    "creates is useless until a SIGNED-IN person types that code at " +
    "/dashboard/iowork (api/iowork/devices, which does authenticate).",
  "src/app/api/iowork/pair/token/route.ts":
    "the iowork desktop app collecting its device token, authenticated by the " +
    "32-byte claim secret it was given above — not by a cookie, because the app " +
    "is not a browser. The secret is looked up as a SHA-256 digest, never " +
    "compared in process, and the pairing is single-use: collected_at is " +
    "stamped after the device row exists, so a second call answers 409. The " +
    "answer names the account the pairing joined, so a person whose code was " +
    "read over their shoulder sees a name that is not theirs. Rate-limited " +
    "to 180/hour per IP, which is well above the ~60 polls an honest ten-minute " +
    "pairing makes.",
  "src/app/api/iowork/device/poll/route.ts":
    "the paired iowork desktop app asking for its commands, authenticated by its " +
    "device token (lib/iowork/device-auth.ts: Bearer, looked up as a SHA-256 digest, " +
    "deleted after 30 days idle) — not a cookie, because the app is not a browser. " +
    "Every query is bound to that device's id; it hands out only rows it moved " +
    "from pending to delivered. Rate-limited to 2400/hour per device.",
  "src/app/api/iowork/device/make/route.ts":
    "the paired iowork desktop app, during a list the person confirmed, asking IONEXA to " +
    "write one file (Word, Excel, PowerPoint, CSV, PDF, a report) for it to save. Authenticated " +
    "by the device token (lib/iowork/device-auth.ts); the step must belong to this device's own " +
    "running command; the account charged is the device's own, behind its iowork-tool switch, " +
    "reserved and settled like every model call.",
  "src/app/api/iowork/device/ask/route.ts":
    "the paired iowork desktop app, asking in its person's own words from its own window. " +
    "Authenticated by the device token (lib/iowork/device-auth.ts). It runs nothing: what the " +
    "planner answers is stored for that one device and waits for a press on it, whatever its " +
    "trust switch says. The account charged is the device's own, behind its iowork-tool switch, " +
    "reserved and settled like every model call, sixty an hour for each device.",
  "src/app/api/iowork/device/research/route.ts":
    "the paired iowork desktop app, during a list the person confirmed, asking IONEXA to " +
    "search the web for one research step and write the answer for it to save. Authenticated " +
    "by the device token (lib/iowork/device-auth.ts); the step must belong to this device's own " +
    "running command; the account charged is the device's own, behind its iowork-tool switch, " +
    "reserved and settled like every model call.",
  "src/app/api/iowork/device/step/route.ts":
    "the paired iowork desktop app, during a screen task the person approved ON " +
    "the computer, sending one screenshot and getting one action back. Authenticated " +
    "by the device token (lib/iowork/device-auth.ts); the command must be this " +
    "device's own running screen_task; the account charged is the device's own, " +
    "behind its iowork-tool switch, reserved and settled like every model call. " +
    "Rate-limited to 90 steps/hour per task.",
  "src/app/api/iowork/device/result/route.ts":
    "the paired iowork desktop app reporting how a command ended, authenticated by " +
    "the same device token. The update matches only that device's rows and never a " +
    "row already final, so a replayed answer cannot turn 'refused' into 'done'. " +
    "Rate-limited to 2400/hour per device.",
  "src/app/api/webhooks/stripe/route.ts": "authenticated by Stripe signature, not a cookie",
  "src/app/api/v1/ask/route.ts":
    "a program of somebody's own, with no cookie: identity is the key in the Authorization header, thirty-two random bytes whose SHA-256 is looked up by callerOf() (lib/api/keys-store.ts) before the body is read. Each request asks again whether the key was taken back, the account suspended, the switch open and the plan one that has the API. Sixty a minute for a key, and the answer is a charged step with its own hour and day.",
  "src/app/api/v1/account/route.ts":
    "the same key, looked up by the same callerOf(). It says the plan and the credits that are left, and nobody's name or address.",
  "src/app/api/telegram/webhook/route.ts":
    "Telegram calls it, with no cookie: identity is the secret it repeats with every message, made from the key and the bot's token and compared in constant time by fromTelegram() (lib/telegram/bot-api.ts) before the body is read; the account is the one whose owner connected that chat.",
  "src/app/api/webhooks/footage/route.ts":
    "Black Forest Labs saying a clip is ready. Authenticated by what we gave them for that one take: an HMAC of its id under the service key, compared in constant time (lib/footage/make.ts isTheirCall); without it, 401 before anything is read. Nothing in the body is read either: it only makes the server look at the address it kept itself. Thirty in ten minutes per take.",
  "src/app/api/cron/billing-retries/route.ts":
    "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED. It asks the bank again for an invoice that Stripe itself says is open and that was refused, at ten in the morning in Greece and at most three times more (lib/billing/retries.ts). It reads no request body; a live card only when BILLING_RETRIES_LIVE is on, and the key of each try makes a second run of it ask nothing.",
  "src/app/api/cron/footage/route.ts":
    "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED. It finishes the clips of videos and films whose page was closed: fetches each from the provider, keeps it in its owner's own folder and settles the hold that owner's press took, or gives the hold back. It reads no request body; suspended accounts are skipped.",
  "src/app/api/discord/interactions/route.ts":
    "Discord's Interactions Endpoint (the owner's Discord directive, 2026-11-05): " +
    "authenticated by verifyInteraction's Ed25519 signature over the timestamp plus " +
    "the raw body against DISCORD_PUBLIC_KEY, not a cookie — Discord calls this, not " +
    "a browser, so there is no session to check. The request names a guild_id, never " +
    "a user: guildOwner(guildId) resolves it to the Ionexa account that ran OAuth for " +
    "that server (lib/discord/store.ts), and only a member with Manage Server or " +
    "Administrator in that guild gets an answer. Rate-limited to 30/hour per guild " +
    "through checkRateLimit scope discord_ask.",
  "src/app/api/cron/reset-credits/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts)",
  "src/app/api/cron/scheduled-runs/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts)",
  "src/app/api/cron/agent-runs/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts); executes every due Autonomous Agent, so it spends real money on many accounts per call",
  "src/app/api/cron/iowork-schedules/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED; for each due IOWork schedule it moves next_run_at on FIRST (a slot never runs twice), checks the stored steps again (lib/iowork/commands.ts readCommand) and that the account still has IOWork, and stores one iowork_commands row for that account's own computer — what pressing Confirm stores. It reads no request body and spends nothing: a step that costs is charged by its own route when the computer runs it",
  "src/app/api/cron/lead-reminders/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED; sends each due contact reminder once (package 18) — a note in the owner's bell and a push where they opted in — and marks it sent before delivering, so a run that dies leaves one unsent rather than two sent. It reads no request body and spends nothing",
  "src/app/api/cron/meeting-action-reminders/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED; same shape as cron/lead-reminders — sends each due meeting-action reminder once (Meetings Κομμάτι 4) and marks it sent before delivering, so a run that dies leaves one unsent rather than two sent. It reads no request body and spends nothing",
  "src/app/api/cron/dashboard-alerts/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED; works each watched number out again from its own person's data, every query naming them, and tells them alone",
  "src/app/api/cron/morning/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED; sends each morning note once a day, at the hour its person chose: the day is claimed in one statement before the note is made (lib/morning/send.ts). It reads no request body and spends nothing",
  "src/app/api/cron/assistant-reminders/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED; same shape as cron/lead-reminders — sends each reminder said to the Assistant once, when its hour comes (2026-12-31), and marks it sent before delivering, so a run that dies leaves one unsent rather than two sent. It reads no request body and spends nothing",
  "src/app/api/cron/automation-flows/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED; runs every due automation (package 30) and the runs uploaded files queued, each charged per AI box to the automation's owner, so it spends real money on many accounts per call",
  "src/app/api/cron/affiliate-payouts/route.ts":
    "authenticated by CRON_SECRET (lib/cron-auth.ts); moves real money to affiliates' Stripe Connect accounts, so the claim of accrued commissions is atomic (claim_affiliate_commissions) and each transfer carries an idempotency key",
  "src/app/api/mcp/oauth/client/route.ts":
    "who Ionexa is, read by the server of an app that is being connected (an OAuth Client ID Metadata Document). It touches NO database, holds no secret, says the same public words to everybody and is counted by address, 240 an hour; asking for a session would break the one thing it is for.",
  "src/app/r/[code]/route.ts":
    "the affiliate share link. The visitor is a stranger by definition — requiring a session would defeat the only thing the URL is for. It touches NO database (so a million hits write nothing), never validates the code against the table (which would make it an oracle for enumerating real codes), and always redirects to /signup rather than anywhere the code asks for.",
  "src/app/api/weekly-digest/route.ts": "authenticated by CRON_SECRET (lib/cron-auth.ts)",
  "src/app/api/cron/nav-retention/route.ts":
    "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED. It DELETES, which puts it in the same class as website-storage-cleanup rather than the read-only jobs — but the deciding is not done here: the route calls public.prune_nav_events(), a security-definer function whose day count is clamped so that a null, a zero or a negative becomes 90 rather than 1, and whose DELETE always carries a WHERE. It reads no request body and takes no parameter from the caller. scripts/tests/nav-events.dbtest.mjs measures the clamp against a real Postgres; nav-events.test.mjs holds the route to calling the function rather than issuing a DELETE of its own.",
  "src/app/api/cron/monthly-credits/route.ts":
    "authenticated by CRON_SECRET (lib/cron-auth.ts); grants every annual subscriber their monthly credit allowance, so it moves real entitlement across many accounts per call",
  "src/app/api/delete-account/confirm/route.ts": "single-use emailed token, atomically claimed",
  // The deferred-deletion pair (directive 39 Κομμάτι 3, switch
  // "deferred-deletion"). Neither can have a session: one is Vercel's
  // scheduler, the other a link opened from an inbox, possibly on another
  // device and possibly by somebody already signed out.
  "src/app/api/delete-account/cancel/route.ts":
    "the Keep-my-account link from the deletion-scheduled email, which has to work signed out and on another device, like the confirm link beside it. The 256-bit token from generateCancelToken() is the credential: only its SHA-256 is stored (pending_deletions.cancel_token_hash, or previous_cancel_token_hashes once a second confirmation joined the same schedule). cancelDeletion() resolves that digest to the account whose OPEN schedule it belongs to — cancelled_at and executed_at both null — and then cancels every open row of that account in ONE conditional update, so a token works while its schedule is open, never after it was cancelled or carried out, never against a deletion asked for later, and a wrong one changes nothing. It can only cancel a deletion, which is the safe direction. Rate-limited to 10/hour per IP (scope delete_account_cancel), and the answer for a bad token is the same 400 whichever condition failed",
  "src/app/api/cron/execute-deletions/route.ts":
    "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED. It DELETES ACCOUNTS — the most destructive job in the app — so it reads no request body and takes no parameter: everything it acts on is a pending_deletions row whose delete_after has passed, not cancelled and with its account still attached, at most 50 a run (getActionableDeletions). For each it first writes executed_at (claimExecution, conditional on the row still being uncancelled, so a cancel made during the run stops it), then runs the confirm route's erase sequence in the same order — storage, the production-errors scrub, the Stripe subscription, then deleteUser — and a failure at any step skips that account before deleteUser and gives the claim back (releaseExecution), so the row is open again and the next daily run retries it; a claim that could not be given back is retried too, because a claimed row whose account still exists stays actionable",
  "src/app/api/websites/[id]/submit-form/route.ts": "public contact form on generated sites; write-only, honeypot + 30/hr cap",
  "src/app/api/client-error/route.ts": "browser error beacon; fires when there may be no session",
  "src/app/api/health/route.ts":
    "the uptime probe, and the one route whose intended caller IS a stranger: an external monitor has no session, and a health check behind auth monitors the auth rather than the app. WHAT AN ANONYMOUS CALLER LEARNS is a value from a closed vocabulary in lib/health/classify.ts and nothing else — no table name, no column, no provider message, no version, no counts, no host. The provider's real code and message are available only at ?verbose=1 with the CRON_SECRET bearer token, and even that path runs through scrubSecrets() first, because a message crossing from the log into an HTTP response is the one place a credential could ever escape. Its single query reads one column of one row of user_onboarding and DISCARDS the row; only `error` is read. user_onboarding rather than a recent table on purpose: the first version probed agent_templates, added by 20260826000000, and reported the database DOWN in production while the database was healthy and only that migration was unrun. It is not rate-limited and that is deliberate: checkRateLimit is itself a database round trip, so it would double the cost it bounds, and a monitor handed a 429 records an outage that did not happen. Instead the in-flight probe promise is shared, measured at one query for fifty simultaneous requests.",
  "src/app/auth/confirm/route.ts":
    "the link in the confirmation mail (lib/auth/confirm-email.ts). Like auth/callback it CREATES the session — by verifyOtp on a single-use hashed token the server generated — so requiring one first is a contradiction. Everything after the verification acts on the user verifyOtp returned, and the redirect target goes through safeNextPath, so the link cannot send anybody to another host.",
  "src/app/auth/callback/route.ts":
    "the OAuth/magic-link landing. It CREATES the session by exchanging a single-use code — requiring one first is a contradiction. Surfaced by widening this scan beyond src/app/api; it was never checked before, and reading it line by line confirmed everything after the exchange acts on the user that exchange returned, never on an id from the request.",
  "src/app/preview/[token]/[[...page]]/route.ts":
    "an unpublished draft shown to whoever was given its link (lib/publishing/preview-link.ts). The person opening it is somebody the owner sent it to and often has no account, so there is no session to read; the link itself is the permission: the site's id and an end date seven days on, signed with a key made from INTEGRATION_ENCRYPTION_KEY, made only by api/websites/[id]/preview-link for the site's own owner. Nobody can write one or change the id inside one, and a wrong or old one is answered with the same 404 as no site. It reads three named columns of that one user_websites row through the admin client, writes nothing and calls no model, behind the same publicRequestAllowed window as /s/[subdomain], and the page gets what a published page gets at its door: the scripts taken out, the security scan, the sandboxed headers, and no-store and noindex besides.",
  "src/app/s/[subdomain]/route.ts":
    "the public web: serves a published site to anonymous visitors. Reads through the admin client and selects only the columns a visitor needs; published_sites has no public RLS policy, so a visitor cannot read the table at all. In-memory rate limited, and every response carries a restrictive CSP.",
  "src/app/s/[subdomain]/[page]/route.ts":
    "the same public site, one page further in. Identical posture to the parent route — admin client, named columns, rate limit, CSP — with one addition that is the reason this exists separately: the page segment is a URL path, so it goes through validatePageSlug BEFORE any lookup. The slug must match ^[a-z0-9]+(-[a-z0-9]+)*$, which rejects ../admin, a/b, %2e%2e and a leading dot on SHAPE rather than by reasoning about path semantics — a rule written as 'does not contain ..' falls to encoding, and one written on the decoded string falls to double encoding. An unknown slug is a 404, never a fallback to the home page, so a crawler is not told that every URL under the site exists.",
  "src/app/api/cron/website-storage-cleanup/route.ts":
    "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED. It DELETES from Storage, which is the one operation in this app that cannot be undone — so the decision about what may go lives in lib/websites/orphan-images.ts, is pure, and is tested without deleting anything: a file is removed only when no document embeds it, no surviving website row names it, it is not the derivative of something still referenced, and it is over a day old (an upload in flight is referenced by nothing at all in the window between the browser storing it and generate using it).",
  "src/app/api/cron/agent-batches/route.ts":
    "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED. It collects Anthropic Batch API results for scheduled agent runs and SETTLES the charge for each one, so an unauthenticated call would take money from other people's accounts and deliver their agents' output. It reads no request body: everything it acts on is rows it finds in agent_runs with status 'queued'.",
  "src/app/api/cron/cost-alerts/route.ts":
    "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED — with no secret configured the route refuses to run on any deployment. It reads aggregates across every account's spend and can send email, so it is in the same class as the other cron routes and not a lighter one.",
  "src/app/api/cron/voice-live-sweep/route.ts":
    "authenticated by CRON_SECRET (lib/cron-auth.ts), which fails CLOSED. It ENDS live voice calls left open past their paid time — hangs up each stale call, bills the overrun minutes (capped at LIVE_MAX_SESSION_MINUTES), and closes the session row as 'swept'. It reads no request body and takes no parameter: everything it acts on is a voice_live_sessions row with ended_at IS NULL whose paid_until has passed by LIVE_GRACE_SECONDS.",
  "src/app/api/pay/[productId]/route.ts":
    "the Ionexa Payments public checkout redirect — a customer (not an Ionexa user) clicks 'Pay' and is sent to Stripe Checkout. No session because the payer has no Ionexa account and never will; Stripe collects the card. Rate-limited to 30/hour per IP. Reads only the product and its owner's connected account through createAdminClient(), and redirects to Stripe — it writes nothing, charges nothing itself, and the amount is fixed by the product's Stripe Price, not by any request parameter.",
  "src/app/s/[subdomain]/sitemap.xml/route.ts":
    "the public site's own sitemap, for its owner to submit to Search Console. Same posture as the routes above — admin client, rate limit, subdomain validated before any lookup — and it selects only `pages, status, is_active, updated_at`: the page SLUGS and a timestamp, never html_content, so nothing about a site's contents is reachable here that /s/<subdomain>/<page> does not already serve publicly. A site that is not live is a 404 rather than an empty sitemap, so this cannot be used to learn that a withdrawn address once existed.",
  "src/app/sitemap.ts":
    "the host's own sitemap, which a crawler fetches without a session by definition. It reads published_sites through the ADMIN CLIENT and that is the part worth stating: it selects `subdomain, pages, updated_at` for rows that are already status='live' AND is_active, so every URL it emits is one an anonymous visitor can already open at /s/<subdomain>. No html_content, no owner, no draft, and no row that is not live — a withdrawn site vanishes from the file rather than appearing as a 404 somebody could count. It fails OPEN to the app's own pages on a database error, because an empty sitemap tells a crawler there is nothing here.",
  "src/app/robots.ts": "a static two-line file; it reads no table and has nothing to authenticate",
  "src/app/manifest.ts": "the PWA manifest, static; it reads no table",
  "src/app/opengraph-image.tsx": "the share card for the landing page, rendered from constants; it reads no table",
  "src/app/s/[subdomain]/robots.txt/route.ts":
    "the same, for robots.txt. It reads only `status, is_active` and returns a fixed two-line file built from the address in the request — it discloses nothing that requesting the site itself does not. Worth stating plainly: a crawler reads robots.txt from the HOST ROOT, so while sites are served at /s/<subdomain> the file that actually governs them is the app's own /robots.txt; this one exists for Search Console and for the day a wildcard domain makes it the root file.",
  "src/app/a/[subdomain]/route.ts":
    "the public web for a published Rebuild app (Κομμάτι 4's third piece) — the same posture as /s/[subdomain]/route.ts, at its own address. Reads through the admin client and selects only `id, html, is_active, updated_at`; rebuild_projects has no public RLS policy, so a visitor cannot read the table at all. In-memory rate limited (the same publicRequestAllowed window the sites route uses), and every response carries the published-site CSP. The stored html is re-checked with checkAppHtml at read time, not only at write time, because this is the moment it starts being served to a stranger with no session at all — a row that would not pass the check today is served as absent rather than as whatever it is.",
};

// THE SITEMAP'S JUSTIFICATION, MADE CHECKABLE.
//
// Its entry above says every URL it emits is one an anonymous visitor can
// already open, and that claim rests entirely on two filters. Written as
// prose it was not load-bearing: dropping `.eq("status", "live")` left
// this gate green while the host's public sitemap began advertising the
// addresses of sites their owners had withdrawn. A justification a mutant
// can falsify without anything going red is a sentence, not a check.
{
  const sitemapSrc = readFileSync("src/app/sitemap.ts", "utf8");
  const queryAt = sitemapSrc.indexOf('.from("published_sites")');
  checkTrue("the host sitemap reads published_sites", queryAt !== -1);
  const query = queryAt === -1 ? "" : sitemapSrc.slice(queryAt, queryAt + 500);
  checkTrue(
    "...only rows whose status is live",
    /\.eq\(\s*"status"\s*,\s*"live"\s*\)/.test(query),
    "a withdrawn site would be listed for crawlers at the host's own /sitemap.xml"
  );
  checkTrue(
    "...and only active ones",
    /\.eq\(\s*"is_active"\s*,\s*true\s*\)/.test(query),
    "a deactivated site would be listed"
  );
  checkTrue(
    "...and it selects no page content",
    !/html_content|user_id/.test(query),
    "the sitemap selects more than the addresses it publishes"
  );
}

// Routes a BROWSER navigates to, rather than fetches. Their rejection is a
// redirect, not a status code — see the check below.
const REJECTS_BY_REDIRECT = {
  "src/app/share/route.ts":
    "the Web Share Target: the operating system POSTs a form here and the browser follows the answer",
  "src/app/api/n/[id]/route.ts":
    "the notification click: somebody followed a link from their email, and JSON in the address bar is a dead end",
};

for (const file of routes) {
  const src = readFileSync(file, "utf8");
  const key = file.replace(/\\/g, "/");
  const authenticates = /auth\.getUser\(\)/.test(src);
  const justified = key in NO_SESSION_BY_DESIGN;

  if (authenticates) {
    pass++;
    console.log(`  PASS  ${key} calls auth.getUser()`);
  } else if (justified) {
    pass++;
    console.log(`  PASS  ${key} — no session by design: ${NO_SESSION_BY_DESIGN[key]}`);
  } else {
    fail++;
    console.log(`  FAIL  ${key} neither authenticates nor is on the justified list`);
  }

  // A getUser() call is worthless if nothing acts on a null user. The
  // guard is not always a bare `if (!user)` — routes that need an address
  // to email write `if (!user || !user.email)`, which is strictly
  // stronger, so the match is on the `!user` test rather than the whole
  // condition.
  //
  // WHAT THE REJECTION MAY BE, and why this is two shapes rather than one.
  // Almost every route here is called by fetch() and answers 401. A route
  // the BROWSER navigates to cannot: a 401 JSON body in the address bar is
  // a dead end for somebody who clicked a link in their email or chose
  // Ionexa from a share sheet, and the correct answer is to send them to
  // log in. So a redirect whose target is the login page counts as a
  // rejection too. Two such routes exist: /api/n/<id> (the notification
  // click redirect) and /share (the Web Share Target, which receives a
  // real form POST from the operating system).
  //
  // AND THE REJECTION MUST BE IN THE GUARD. The old form was
  // `/if \(!user\b/.test(src) && /401/.test(src)` — the two halves tested
  // independently, anywhere in the file, so a route with a `!user` guard
  // that fell through and a 401 two hundred lines later for an unrelated
  // reason passed. The span after the guard is what is searched now, which
  // is strictly narrower: every route that passed on merit still passes,
  // and one that passed by coincidence no longer does.
  if (authenticates) {
    const guard = src.match(/if \(!user\b[^)]*\)\s*\{?([\s\S]{0,400})/);
    const rejection = guard ? guard[1] : "";
    checkTrue(
      `  ${key} rejects a missing user in the guard (401, or a redirect to login)`,
      Boolean(guard) && (/401/.test(rejection) || /\/login/.test(rejection))
    );
    // AND, for the routes that reject by redirect, that they really do —
    // the generic rule above accepts either shape, so without this a
    // navigation route could silently start answering 401 and nobody
    // would notice until a user was staring at JSON.
    if (key in REJECTS_BY_REDIRECT) {
      checkTrue(
        `  ${key} rejects by SENDING THEM TO SIGN IN, not with JSON (${REJECTS_BY_REDIRECT[key]})`,
        /\/login/.test(rejection)
      );
    }
  }
}

// The cron routes must be authenticated by the shared guard specifically —
// not by an inline check that can fail open.
for (const key of Object.keys(NO_SESSION_BY_DESIGN).filter((k) => /cron|weekly-digest/.test(k))) {
  const src = readFileSync(key, "utf8");
  checkTrue(`${key} uses the shared fail-closed cron guard`, src.includes("checkCronAuth(request)"));
}

console.log("\n== 4. maintenance that is DOCUMENTED as scheduled is actually wired ==");
// The bug: both lib/billing/reservations.ts and the SQL function said
// "Called by the daily cron". Nothing called it.
const CRON_ROUTE = "src/app/api/cron/scheduled-runs/route.ts";
const cronSrc = readFileSync(CRON_ROUTE, "utf8");
checkTrue("releaseExpiredReservations is imported by the cron", cronSrc.includes("releaseExpiredReservations"));
checkTrue("...and actually invoked", /await releaseExpiredReservations\(\)/.test(cronSrc));
checkTrue("...and its failure cannot fail the cron", /catch[\s\S]{0,220}sweep_reservations/.test(cronSrc));

// Same rule, applied to the V3 Task 3 addition the moment it shipped: the
// integrations audit trail is pruned by an RPC whose own comment says the
// daily cron calls it. This asserts that it does.
checkTrue(
  "prune_integration_sync_log is actually invoked by the cron",
  /rpc\("prune_integration_sync_log"\)/.test(cronSrc)
);
checkTrue(
  "...and its failure cannot fail the cron",
  /catch[\s\S]{0,260}prune_integration_sync_log/.test(cronSrc)
);

// Same rule for erasure: storage.objects has no FK to auth.users, so the
// only thing that removes a deleted account's uploaded files is this RPC
// being called. A function that exists and is never invoked would leave
// every deleted user's documents in the bucket.
const DELETE_ROUTE = "src/app/api/delete-account/confirm/route.ts";
const deleteSrc = readFileSync(DELETE_ROUTE, "utf8");
checkTrue(
  "account deletion clears the user's file objects",
  /eraseUserStorage\(admin\.storage, claimed\.user_id\)/.test(deleteSrc)
);
// ...and BEFORE the auth user is deleted, so a failure is still
// attributable to an account that exists.
checkTrue(
  "...before the auth user is deleted",
  deleteSrc.indexOf("eraseUserStorage(admin.storage") > 0 &&
    deleteSrc.indexOf("eraseUserStorage(admin.storage") < deleteSrc.indexOf("admin.deleteUser")
);

// The route this cron actually runs on must be the one the scheduler
// fires — a sweeper wired into a route nobody calls is the same bug again.
const vercel = JSON.parse(readFileSync("vercel.json", "utf8"));
const scheduledPaths = (vercel.crons ?? []).map((c) => c.path);
checkTrue(
  `the sweeper's route is in vercel.json crons (${scheduledPaths.join(", ") || "none"})`,
  scheduledPaths.includes("/api/cron/scheduled-runs")
);
// Same rule for the agent engine: agents that are never executed are the
// whole feature failing silently, and nothing in the app would say so.
checkTrue(
  "the Autonomous Agents engine is scheduled in vercel.json",
  scheduledPaths.includes("/api/cron/agent-runs")
);

console.log("\n== 5. SECURITY.md describes gates that actually exist ==");
// The same rule as section 4, turned on the documentation itself. A
// SECURITY.md that names a gate which was renamed or deleted is worse
// than no SECURITY.md: it tells the next person a rule is enforced when
// nothing enforces it, which is exactly the failure the "documentation
// is not wiring" section above exists to catch.
const securityDoc = readFileSync("SECURITY.md", "utf8");
const namedGates = [...new Set([...securityDoc.matchAll(/`?(?:scripts\/tests\/)?([a-z0-9-]+\.test\.mjs|check-i18n\.js)`?/g)].map((m) => m[1]))];
checkTrue(`SECURITY.md names its gates (${namedGates.length})`, namedGates.length >= 5);
for (const gate of namedGates) {
  const path = gate === "check-i18n.js" ? "scripts/check-i18n.js" : `scripts/tests/${gate}`;
  checkTrue(`the gate SECURITY.md names exists: ${path}`, existsSync(path));
}
// And the six lettered rules are all still present, so a section cannot
// be quietly dropped while the file still looks complete.
for (const heading of ["## α.", "## β.", "## γ.", "## δ.", "## ε.", "## στ.", "## ζ."]) {
  checkTrue(`SECURITY.md still has ${heading}`, securityDoc.includes(heading));
}

console.log("\n== 6. NEXT_PUBLIC_ is not a naming convention ==");
// IT INLINES THE VALUE INTO THE JAVASCRIPT EVERY VISITOR DOWNLOADS.
//
// Next.js substitutes any NEXT_PUBLIC_* variable into the client bundle
// at build time. So the prefix is not a label saying "this one is safe" —
// it is the mechanism that MAKES it public, and a service-role key that
// acquires it is not misnamed, it is published. There is no runtime
// error, no warning, and no way to tell from the running app: the value
// is simply sitting in a .js file on the CDN.
//
// docs/api-keys.md tells the reader this gate exists. It did not, until
// the sentence was written and had to be made true.
{
  // envVarsReadByCode returns a Map of name -> the file that reads it,
  // so the NAMES are its keys. Spreading the Map itself yields pairs.
  const publicNames = [...envVarsReadByCode().keys()].filter((n) => n.startsWith("NEXT_PUBLIC_"));
  checkTrue(`the scan found the public variables (${publicNames.length})`, publicNames.length >= 3, publicNames.join(", "));

  // Shapes that mean "this value authenticates something".
  const SECRET_SHAPE = /(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|_API_KEY$|_TOKEN$|ENCRYPTION)/;

  // THE TWO THAT ARE PUBLIC ON PURPOSE, each with the reason. Adding to
  // this list is a decision to publish a value to the internet.
  //
  //   the Supabase ANON key is designed to be in the browser — it is what
  //   RLS is measured against, and 20260906000000_revoke_anon_grants is
  //   the migration that made "anon holds nothing" true rather than
  //   assumed;
  //   the VAPID PUBLIC key is one half of a key pair, and the browser
  //   cannot create a push subscription without it. Its private half is
  //   VAPID_PRIVATE_KEY, which is checked below like everything else.
  const PUBLIC_BY_DESIGN = ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY"];
  const published = publicNames.filter((n) => SECRET_SHAPE.test(n) && !PUBLIC_BY_DESIGN.includes(n));
  checkTrue("no secret-shaped name carries the NEXT_PUBLIC_ prefix", published.length === 0, published.join(", "));

  // AND THE OTHER DIRECTION, from the list that knows which are secrets
  // rather than from a regex over their names.
  const secrets = ENV_REQUIREMENTS.filter((r) => r.secret).map((r) => r.name);
  checkTrue(`env-check marks the secrets (${secrets.length})`, secrets.length >= 8, secrets.join(", "));
  const leaked = secrets.filter((n) => n.startsWith("NEXT_PUBLIC_"));
  checkTrue("...and not one of them is a NEXT_PUBLIC_ name", leaked.length === 0, leaked.join(", "));

  // The regex has to be able to fire, or both checks above are green over
  // a pattern that matches nothing.
  checkTrue("the secret-shape pattern recognises a real one",
    SECRET_SHAPE.test("NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY") &&
    SECRET_SHAPE.test("NEXT_PUBLIC_STRIPE_SECRET_KEY") &&
    !SECRET_SHAPE.test("NEXT_PUBLIC_SITE_URL"));
}

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
// exitCode, NOT process.exit(): this gate prints about 47 KB, and
// process.exit() with output still queued on a pipe drops the tail — the
// tally line — so scripts/tests/run-gates.mjs read it as a gate that
// printed no count and failed the run (measured 2026-10-08: 1 run in 8).
process.exitCode = fail === 0 ? 0 : 1;
