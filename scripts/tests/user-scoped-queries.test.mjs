// A userId THAT IS ONLY EVER LOGGED IS NOT A SCOPE.
//
// Found in V4.6 #1, in three files at once. lib/chat/mentor-context.ts,
// product-mentor-context.ts and trading-mentor-context.ts each took a
// `userId: string`, ran a `.select("*")` over a user table, and used the
// parameter for NOTHING but an error log. The rows they returned went
// straight into a model prompt.
//
// They were safe — api/chat passes the session client, so RLS scoped
// them. That is a property of the CALLERS, not of the queries, and
// lib/user-context.ts already carries the story of what happens when it
// stops being true: it relied on RLS the same way until two job handlers
// began passing the SERVICE-ROLE client, for which RLS does not apply at
// all, and every row of every user was in scope.
//
// THE RULE. A function that takes a userId and queries Supabase must USE
// it — as a filter on a read, or as the owner column on a write. Anything
// else is on the allowlist below, by name, with a reason.
//
// WHY AN ALLOWLIST AND NOT A CLEVERER SCAN. Some queries are keyed by an
// id that was itself obtained through an authorised read — a capability,
// not a guess. That is genuinely safe and genuinely indistinguishable
// from the unsafe version by reading one function. So it is written down
// instead, which makes it reviewable and makes a NEW one fail.
//
// Run: node scripts/tests/user-scoped-queries.test.mjs
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stripComments } from "../check-mutation-markers.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? "\n        " + detail : ""}`);
  }
}

// file :: function -> why it is allowed to query without using its userId.
// EVERY ENTRY IS A CLAIM SOMEBODY CAN CHECK. "It is fine" is not a reason.
const ALLOWED = new Map([
  [
    "src/lib/memory/settle.ts::settleRivals",
    "Reads the lines of `p.userId` (.eq(\"user_id\", p.userId)) through the person's own session, and puts aside by public.memory_put_aside, which takes auth.uid()'s own lines and no other. The id is on `p`, which this scan does not read.",
  ],
  [
    "src/lib/ready/store.ts::keepReady",
    "Deletes and writes with user_id: p.userId, which api/chat takes from getUser(). The id is on `p`, which this scan does not read; ready-answers.test.mjs runs it over two people.",
  ],
  [
    "src/lib/templates/store.ts::saveOffer",
    "One insert with user_id: p.userId, which api/templates/offer takes from getUser(). The id is on `p`, which this scan does not read; shared-templates.test.mjs runs it.",
  ],
  [
    "src/lib/reports/store.ts::keepPicture",
    "Reads and writes no table: it puts one picture in the folder of the person who is sending it (`${userId}/report-…`), whose id api/reports takes from getUser() and never from what was sent.",
  ],
  [
    "src/lib/business/card.ts::smallLogo",
    "Reads no table: it downloads one picture from the folder of the account whose published card loadCard has just found by its address (card_published = true), for that card alone.",
  ],
  [
    "src/lib/images/brand-kit.ts::logoUrl",
    "Reads no table: it signs one Storage address, and the address IS the owner — logoPath(userId) begins with the caller's own folder, which the routes take from getUser() and never from the request.",
  ],
  [
    "src/lib/account/erase-storage.ts::listUserFiles",
    "Queries no table. The userId is the storage FOLDER the listing is " +
      "confined to (`<userId>/` in each bucket), refused unless it is a " +
      "UUID; its one caller, the export route, passes the session's own id.",
  ],
  [
    "src/lib/account/export-archive.ts::collectExportFiles",
    "Queries no table. It downloads exactly the paths listUserFiles " +
      "returned for the same userId — the person's own folder — and that " +
      "listing refuses anything but a UUID.",
  ],
  [
    "src/lib/account/erase-storage.ts::eraseUserStorage",
    "Queries no table. The userId is the storage FOLDER every listing and " +
      "removal is confined to (`<userId>/` in each bucket), refused unless it " +
      "is a UUID, and it comes from the deletion token the route claimed, " +
      "not from the request.",
  ],
  [
    "src/app/api/team/remove/route.ts::memberForAdmin",
    "The user is handed to teamOf, which reads who they are in which team by " +
      "member_user_id; the row it then returns is looked up by that team's " +
      "owner_id, and only when they are an admin of it.",
  ],
  [
    "src/lib/team/together-store.ts::sittingsOf",
    "Who changed what in one thing of a team, read by its item and by the owner_id " +
      "of the team that the route has just found this person in; the userId only " +
      "marks which of the sittings are their own.",
  ],
  [
    "src/lib/team/space-store.ts::spaceOf",
    "Every table is read by the owner_id of a team that teamOf has just found " +
      "this person in; the userId only marks which of the things in it are " +
      "their own.",
  ],
  [
    "src/lib/team/business.ts::teamBusiness",
    "Asks team_members which team this person is an active member of (the column is " +
      "`member_user_id`), and then reads the business of that team's OWNER, which the owner " +
      "has said is for the team (`team_shared`); nothing when they have not.",
  ],
  [
    "src/lib/team/space-store.ts::note",
    "Writes one line with the owner_id of the team it happened in and the id " +
      "of who did it (the column is `who`, not user_id); it reads nothing.",
  ],
  [
    "src/app/dashboard/costs/page.tsx::CostsPage",
    "An admin-only page reading cost_alert_log GLOBALLY through the admin " +
      "client. There is no per-user scope to apply — the whole point of the " +
      "page is every user's costs. The userId in scope belongs to the " +
      "admin viewing it.",
  ],
  [
    "src/lib/agents/execute-agent.ts::pauseAgentForNoCredits",
    "Updates user_agents by .eq(\"id\", agent.id), where `agent` is the row " +
      "this function was handed after an authorised load. The id is a " +
      "capability, not user input.",
  ],
  [
    "src/lib/ai/batch/agent-batch.ts::settleBatchedRun",
    "Keyed by row.agent_id, read from the batch record the worker owns. " +
      "Never reaches this function from a request body.",
  ],
  [
    "src/lib/integrations/store.ts::recordSync",
    "The insert stamps user_id. The follow-up update is keyed by " +
      "token.integrationId, which came from a token loaded for this user.",
  ],
  [
    "src/lib/jobs/run-job.ts::failJob",
    "Keyed by the jobId the worker is currently executing, claimed under a " +
      "row lock before this runs.",
  ],
  [
    "src/lib/jobs/run-job.ts::reapJob",
    "Same: the reaper selects the rows first and then fails them by id.",
  ],
  [
    "src/lib/team/accept-pending-invite.ts::acceptPendingTeamInvite",
    "The one case where scoping by userId would be the BUG. It finds the " +
      "invite by member_email — an invite has no owner yet, that is what " +
      "makes it pending — and then stamps member_user_id with the userId " +
      "it was given. The parameter is the owner being ASSIGNED, not the " +
      "scope being applied.",
  ],
  [
    "src/lib/research/run-research.ts::failChunk",
    "Keyed by the reportId this run already loaded and authorised.",
  ],
  [
    "src/app/api/admin/costs/route.ts::breakdown",
    "Not a function: `const breakdown = (meta.modelBreakdown ?? null)` is a parenthesised expression " +
      "the scan reads as an arrow, and the slice it measures is the rest of GET. That GET is the admin " +
      "dashboard's cost report, behind isAdminEmail (404 otherwise) and the admin-dashboard switch, and " +
      "reads ai_cost_log and user_credits across every account on purpose — the same argument as " +
      "dashboard/costs/page.tsx::CostsPage above. The `userId: string` is a field of its own result rows.",
  ],
  [
    "src/lib/discord/signatures.ts::verifyState",
    "Queries no table — the QUERIES detector is matching Buffer.from(json) " +
      "and Buffer.from(a), not a Supabase .from(). verifyState compares the " +
      "state's embedded user id against opts.userId in constant time " +
      "(sameText(p.u, opts.userId)), which IS the ownership check — the " +
      "same explicit-compare shape route-mechanisms.mjs names for routes.",
  ],
  [
    "src/lib/images/image-access.ts::showImages",
    "Its query is to storage, for paths read off rows the caller already selected with .eq(\"user_id\", user.id); " +
      "userId is the owner folder every one of those paths must start with (readVariants), so a path that is not the owner's is never signed.",
  ],
]);

const files = [];
(function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.tsx?$/.test(p)) files.push(p);
  }
})("src");
check(`the scan found source files (${files.length})`, files.length >= 300, String(files.length));

// COMMENTS ARE NOT CODE. A file explaining that it must filter on user_id
// would otherwise read as if it does.
const FN = /(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(|(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(/g;
const TAKES_USER_ID = /\b(userId|ownerId)\s*:\s*string/;
const QUERIES = /\.from\(/;
// USES IT: as a read filter, as a match, or as the owner column of a write.
const USES_IT =
  /\.eq\(\s*["'](user_id|owner_id)["']\s*,\s*(params\.)?(userId|ownerId|user\.id)/;
const STAMPS_IT = /\buser_id:\s*(params\.)?(userId|ownerId|user\.id)/;

const offenders = [];
let scanned = 0;
for (const file of files) {
  const src = stripComments(readFileSync(file, "utf8"));
  if (!QUERIES.test(src)) continue;
  const marks = [...src.matchAll(FN)].map((m) => ({ name: m[1] || m[2], at: m.index }));
  for (let i = 0; i < marks.length; i++) {
    const body = src.slice(marks[i].at, marks[i + 1]?.at ?? src.length);
    if (!QUERIES.test(body) || !TAKES_USER_ID.test(body)) continue;
    scanned++;
    if (USES_IT.test(body) || STAMPS_IT.test(body)) continue;
    const key = `${file}::${marks[i].name}`;
    if (ALLOWED.has(key)) continue;
    offenders.push(key);
  }
}
// A FLOOR ON THE SCAN. "No offenders" is trivially true of a scan that
// walked no functions — which is exactly what a broken regex produces.
check(`functions taking a userId and querying Supabase (${scanned})`, scanned >= 20, String(scanned));
check(
  "every one of them uses it as a filter or an owner column",
  offenders.length === 0,
  offenders.join("\n        ") + "\n        Add .eq(\"user_id\", userId), or allowlist it in this file WITH A REASON."
);

console.log("\n== the allowlist is real, and stays honest ==");
// AN ENTRY FOR A FUNCTION THAT NO LONGER EXISTS is a licence nobody is
// using, and it hides the moment its reasoning stopped applying.
const stale = [...ALLOWED.keys()].filter((key) => {
  const [file, fn] = key.split("::");
  try {
    return !new RegExp(`\\b${fn}\\b`).test(readFileSync(file, "utf8"));
  } catch {
    return true;
  }
});
check("no allowlist entry names a function that is gone", stale.length === 0, stale.join(", "));
check(
  "every allowlist entry gives a reason, not an assurance",
  [...ALLOWED.values()].every((why) => why.length > 60),
  [...ALLOWED.entries()].filter(([, w]) => w.length <= 60).map(([k]) => k).join(", ")
);

console.log("\n== the OTHER shape: functions scoped by the CALLER'S client ==");
// THE GAP THIS SECTION CLOSES, and it is the same bug the header
// describes rather than a new one.
//
// Everything above is about a function that TAKES a userId and must use
// it. There is a second shape: a function that takes a SUPABASE CLIENT
// and no userId, queries a user-owned table with no user_id filter, and
// is correct only because the caller's client carries RLS. lib/user-
// context.ts's own header records what happens when that stops being
// true — "two job handlers began passing the SERVICE-ROLE client, for
// which RLS does not apply at all, and every row of every user was in
// scope."
//
// That was fixed for user-context.ts. It was not fixed as a CLASS: nine
// query sites across seven functions still have this shape, and two of
// them are called with the admin client today. Both are safe, for a
// reason that was written nowhere and checked by nothing — which is the
// definition of a partial fix.
{
  // Tables that carry a user_id, read from the migrations rather than
  // listed here, so a new one is covered the day it exists.
  const sql = readdirSync("supabase/migrations")
    .filter((f) => f.endsWith(".sql"))
    .map((f) => readFileSync(join("supabase/migrations", f), "utf8"))
    .join("\n");
  const owned = new Set();
  for (const m of sql.matchAll(
    /create table (?:if not exists )?(?:public\.)?([a-z_0-9]+)\s*\(((?:(?!create table)[\s\S])*?)\n\);/gi
  )) {
    if (/\buser_id\b/.test(m[2])) owned.add(m[1]);
  }
  check(`user-owned tables found in the schema (${owned.size})`, owned.size >= 50, String(owned.size));

  // WHICH FUNCTIONS DEPEND ON THE CALLER'S CLIENT.
  const dependents = new Map();
  for (const file of files) {
    const src = stripComments(readFileSync(file, "utf8"));
    for (const m of src.matchAll(/export (?:async )?function (\w+)\(([\s\S]{0,400}?)\)[\s\S]{0,60}?\{/g)) {
      const [, name, params] = m;
      if (!/supabase|client/i.test(params)) continue;
      // A userId parameter puts it under the rule above instead.
      if (/userId|user_id|userID/.test(params)) continue;
      const body = src.slice(m.index, m.index + 1400);
      for (const t of body.matchAll(/\.from\(\s*["'`]([a-z_0-9]+)["'`]\s*\)([\s\S]{0,400}?);/g)) {
        const [, table, tail] = t;
        if (!owned.has(table)) continue;
        if (/\.eq\(\s*["'`]user_id/.test(tail)) continue;
        if (/^\s*\.(insert|upsert)\(/.test(tail) && /user_id\s*:/.test(tail)) continue;
        dependents.set(name, { file, table });
      }
    }
  }
  // A FLOOR. "None of them is called with an admin client" is trivially
  // true of a scan that found no functions.
  check(
    `functions scoped by the caller's client (${dependents.size})`,
    dependents.size >= 5,
    [...dependents.keys()].join(", ")
  );

  // PASSING THE ADMIN CLIENT TO ONE OF THEM IS A DECISION, and it has to
  // be written down. Both of today's are addressed by an id that came
  // from an RLS-scoped read — a capability, not a guess — which is the
  // same argument the allowlist above uses and is just as invisible
  // without being stated.
  const ADMIN_CALLERS_ARGUED = {
    "tellQuiet@src/app/api/cron/lead-reminders/route.ts":
      "The run is the scheduler's and has no session. It asks for every contact that has gone quiet, whoever's it is, and that is the job; each row carries its user_id, the rows are put together by it, and a person is told only of their own, through a switch and a pause that are read for that account.",
    "authenticateDevice@src/app/api/iowork/device/poll/route.ts":
      "The caller has no session — it is the desktop app — so there is no user client to pass. authenticateDevice looks the device up by the SHA-256 of the bearer token it was sent, an equality on a unique column, and returns that one device or null; iowork_devices has no RLS insert/update for clients, so only the service role can stamp last_seen_at.",
    "authenticateDevice@src/app/api/iowork/device/step/route.ts":
      "The same lookup as the poll route: the desktop app has no session, the device is found by the SHA-256 of its own token, and the command that follows is matched by id AND that device's id.",
    "authenticateDevice@src/app/api/iowork/device/make/route.ts":
      "The same lookup as the poll route: the desktop app has no session, the device is found by the SHA-256 of its own token, and the command that follows is matched by id AND that device's id.",
    "authenticateDevice@src/app/api/iowork/device/ask/route.ts":
      "The same lookup as the poll route: the desktop app has no session, the device is found by the SHA-256 of its own token, and the one row written carries that device's id and its own account's.",
    "authenticateDevice@src/app/api/iowork/device/research/route.ts":
      "The same lookup as the poll route: the desktop app has no session, the device is found by the SHA-256 of its own token, and the command that follows is matched by id AND that device's id.",
    "authenticateDevice@src/app/api/iowork/device/result/route.ts":
      "The same lookup as the poll route: the desktop app has no session, the device is found by the SHA-256 of its own token, and the update that follows matches only that device's rows.",
    "updateMissionPlanSteps@src/app/api/cron/scheduled-runs/route.ts":
      "run.mission_id comes from a scheduled_agent_runs row, and api/mission/schedule-step creates those only after loading the mission through the USER'S client (RLS finds no stranger's id) and stamps user_id: user.id itself. The cron therefore addresses a mission its own owner scheduled.",
    "trySubmitAsBatch@src/app/api/cron/agent-runs/route.ts":
      "Takes the agent and the user it already loaded from user_agents, and writes agent_runs rows for that agent alone. The id is not attacker-supplied: this route reads no request body.",
    "collectAgentBatches@src/app/api/cron/agent-batches/route.ts":
      "Sweeps agent_runs in status 'queued' across all accounts on purpose — collecting Anthropic Batch results is a cross-account job by definition, and it settles each run against the account that owns it.",
    "derivedDataHealth@src/app/api/health/route.ts":
      "Counts search_index across every account on purpose: the question it exists to answer is whether the index has ANY rows at all, and a caller-scoped client would answer it about one person. Nothing identifying leaves the function — it returns three integers and a verdict, never a user_id, a title or an href — and it sits beside navFreshness, which reads nav_events the same way for the same reason.",
    // Deferred account deletion (directive 39 Κομμάτι 3). pending_deletions
    // is deny-all, so these helpers take the service-role client by type
    // (lib/account/pending-deletion.ts) — a session client would see no
    // rows at all. What scopes each call is written here.
    // (cancelDeletion is not here: since 2026-11-04 its update is scoped
    // with .eq("user_id", ownerId), the account the emailed link resolves
    // to, so the rule above judges it like any other.)
    "getActionableDeletions@src/app/api/cron/execute-deletions/route.ts":
      "Sweeps pending_deletions across every account on purpose — carrying out each deletion whose 30-day grace has ended is a cross-account job by definition, behind CRON_SECRET, at most 50 rows a run. Only rows not cancelled, with an account still attached and delete_after in the past are returned, and the route reads no request body.",
    "claimExecution@src/app/api/cron/execute-deletions/route.ts":
      "Keyed by row.id from getActionableDeletions in the same run, before anything of that account is erased, and conditional on the row being uncancelled with an account still attached. The id is never from a request: the cron route reads no body and takes no parameter.",
    "releaseExecution@src/app/api/cron/execute-deletions/route.ts":
      "Keyed by row.id from getActionableDeletions in the same run, only after a step of that account's erase failed, and only while the row still has its account (user_id not null). The id is never from a request: the cron route reads no body and takes no parameter.",
    "modesByFlowIds@src/app/api/cron/automation-flows/route.ts":
      "Reads every due automation's mode in the same tick that already swept automation_flows across every account on purpose (step 3, the cron's own header) — the SAME cross-account shape collectAgentBatches above is argued under, for the same reason: there is no one caller to scope a client to. It answers only id and mode, keyed by flow ids the cron already holds from that earlier, equally cross-account read; nothing identifying a stranger's account reaches this function or leaves it.",
    "loadProjectDetail@src/lib/team/project.ts":
      "A project that somebody put in their team's space, read for another of the team, whose own client may not see it. Its number is the one in the team's own row (team_items), found by the owner_id of a team that the route has just found the person in, and `read` asks again that the project is of the one who put it there (shared_by); inside, every row is filtered to the project's owner.",
    "loadProjectDetail@src/app/shared/[token]/page.tsx":
      "There is no session here to scope a caller's client to — this is Projects Κομμάτι 7's public share page, reached by the token alone. byToken.id is not attacker-supplied: it is read ONE line above from projects.share_token, an unguessable value randomBytes(24) generates server-side in api/projects/[id]/share's own POST, and a token that does not resolve already returned before this call. So the id this hands loadProjectDetail is exactly the one capability the token proves, the same argument the cron entries above make for an id read first through the user's own client.",
    // FS1 live voice: closeLiveSession updates voice_live_sessions, a
    // deny-all table. The admin client is required because the table has
    // no policies; every call addresses only the session row it already
    // loaded by (id, user_id) or, in the sweep, by ended_at IS NULL.
    "closeLiveSession@src/app/api/cron/voice-live-sweep/route.ts":
      "The sweep reads stale sessions across every account on purpose (ended_at IS NULL AND paid_until < cutoff) — the same cross-account cron shape as collectAgentBatches. The admin client is required because voice_live_sessions is deny-all; nothing identifying a stranger's account leaves the function beyond what was already in the row the cron read.",
    "closeLiveSession@src/app/api/voice/live/end/route.ts":
      "Keyed by the session's id from a row the route loaded one line up through .eq('id', body.id).eq('user_id', user.id) — the user_id is the authenticated session's own, so the id cannot name another account's row. The admin client is required because voice_live_sessions is deny-all.",
    "closeLiveSession@src/app/api/voice/live/start/route.ts":
      "Closes any open call the SAME user has, loaded by .eq('user_id', user.id).is('ended_at', null). The user_id is the authenticated session's own, so the query cannot find another account's row. The admin client is required because voice_live_sessions is deny-all.",
    "closeLiveSession@src/app/api/voice/live/tick/route.ts":
      "Closes a call that has exceeded its cap or whose billing failed, on a row loaded by .eq('id', body.id).eq('user_id', user.id) — the user_id is the authenticated session's own, so the id cannot name another account's row. The admin client is required because voice_live_sessions is deny-all.",
    // Ionexa Payments: refreshPaymentsAccount reads payments_accounts, a
    // deny-all table. The admin client is required because it has no policies.
    "refreshPaymentsAccount@src/app/api/payments/connect/route.ts":
      "Reads the authenticated user's own payments_accounts row by user_id (getPaymentsAccount scopes by user.id), and writes back its Stripe status from a fresh accounts.retrieve. The admin client is required because payments_accounts is deny-all — a session client would see nothing.",
    // Ionexa Payments coupons: deactivateCoupon deletes the Stripe coupon
    // and marks the row inactive. The admin client is required because
    // payments_coupons is deny-all.
    "deactivateCoupon@src/app/api/payments/coupons/route.ts":
      "The route verifies ownership before this call: it loads all coupons by user.id (listCoupons), finds the one matching the request id, checks coupon.user_id !== user.id, and returns 404 on mismatch. The admin client is required because payments_coupons is deny-all — a session client would see nothing.",
    // saveAgentTools@src/app/api/agents/tools/route.ts: removed 2026-11-12.
    // The route now has an explicit ownership check (.eq("user_id", user.id))
    // before calling saveAgentTools, so the scanner sees the explicit_compare
    // pattern and the entry is no longer needed here.
  };

  const violations = [];
  let callSites = 0;
  for (const [name, where] of dependents) {
    for (const file of files) {
      const src = stripComments(readFileSync(file, "utf8"));
      // The call, and its first argument — either positional or the
      // property in an options object.
      for (const c of src.matchAll(new RegExp("\\b" + name + "\\(\\s*\\{?\\s*([A-Za-z_$][\\w$.]*)", "g"))) {
        if (file === where.file && /export (async )?function/.test(src.slice(Math.max(0, c.index - 40), c.index))) continue;
        callSites++;
        const arg = c[1];
        if (!/^admin$|^adminClient$|createAdminClient/.test(arg)) continue;
        const key = `${name}@${file}`;
        if (!(key in ADMIN_CALLERS_ARGUED)) {
          violations.push(`${key} passes ${arg} — a service-role client, for which RLS does not apply`);
        }
      }
    }
  }
  check(`the call sites were found (${callSites})`, callSites >= 5, String(callSites));
  check(
    "no unargued call site hands one of them a service-role client",
    violations.length === 0,
    violations.join("\n        ")
  );
  // AND THE ALLOWLIST STAYS HONEST, same rule as the one above it.
  const stale = Object.keys(ADMIN_CALLERS_ARGUED).filter((k) => !dependents.has(k.split("@")[0]));
  check("no argued entry names a function that no longer has this shape", stale.length === 0, stale.join(", "));
  check(
    "every argued entry gives a reason, not an assurance",
    Object.values(ADMIN_CALLERS_ARGUED).every((r) => r.length > 60 && !/^(safe|fine|ok)\b/i.test(r))
  );
}

console.log("\n== the three that started this stay fixed ==");
for (const f of [
  "src/lib/chat/mentor-context.ts",
  "src/lib/chat/product-mentor-context.ts",
  "src/lib/chat/trading-mentor-context.ts",
  "src/lib/ai/deep-dive-load.ts",
]) {
  const src = stripComments(readFileSync(f, "utf8"));
  check(
    `${f.split("/").pop()}: scopes its scan to the user`,
    /\.eq\("user_id", userId\)/.test(src),
    "this scan feeds a model prompt — RLS is the caller's property, not this query's"
  );
}

console.log(`\n${failures.length === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
