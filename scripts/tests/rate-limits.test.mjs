#!/usr/bin/env node
/*
 * CAN ONE USER EAT EVERYBODY ELSE'S BUDGET?
 *
 * The product shares one platform-wide AI allowance — MAX_DAILY_AI_CALLS,
 * default 5000 — and the only thing between one account and all of it is
 * the per-user hourly cap in lib/ai-circuit-breaker.ts. That makes the
 * relationship between two numbers a security property:
 *
 *     USER_HOURLY_MAX_CALLS x 24  <  DEFAULT_MAX_DAILY_AI_CALLS
 *
 * If it ever stops holding, one account can exhaust the day for everyone,
 * and nothing else in the system would notice.
 *
 * THE ENFORCEMENT ITSELF IS TESTED AGAINST A REAL DATABASE, in
 * scripts/tests/rate-limit-atomicity.dbtest.mjs, because a rate limiter is
 * the one thing that cannot be tested one call at a time. Measured there:
 * the old read-then-write shape let 30 of 30 concurrent callers past a
 * limit of 5; consume_rate_limit() lets exactly 5. What is checked HERE is
 * everything that does not need a server: the arithmetic, the wiring that
 * decides which identifier a limit is counted against, and the inventory
 * of endpoints a stranger can reach.
 *
 * Run: node scripts/tests/rate-limits.test.mjs
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { stripSqlComments } from "../lib/sql-text.mjs";
import path from "node:path";
import { loadTs } from "./load-ts.mjs";
import { callsThroughImport } from "./lib/one-hop.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  // check() TAKES A BOOLEAN. `check(name, someArray, [])` reads perfectly
  // and is always green — every array is truthy in JavaScript, including
  // the empty one. Two conventions share this name across the gates:
  // check(name, cond, detail) here, check(name, actual, expected)
  // elsewhere, and a call copied between them passes forever while
  // printing its own failure text. See db-inventory.test.mjs, where the
  // same guard was added after the deleted-table regression did exactly
  // that.
  if (typeof cond !== "boolean") {
    failures.push(name);
    console.log(`  FAIL  ${name}\n        check() takes a BOOLEAN; got ${Array.isArray(cond) ? "an array" : typeof cond}`);
    return;
  }
  if (cond) pass++;
  else { failures.push(name); console.log(`  FAIL  ${name}${detail ? "\n        " + detail : ""}`); }
}
const read = (p) => readFileSync(p, "utf8");

console.log("== 1. the budget arithmetic — the number that stops one user taking the day ==");
{
  const breaker = read("src/lib/ai-circuit-breaker.ts");
  const num = (name) => {
    const m = breaker.match(new RegExp(`const ${name} = (\\d+)`));
    return m ? Number(m[1]) : null;
  };
  const hourly = num("USER_HOURLY_MAX_CALLS");
  const identical = num("IDENTICAL_CALL_MAX");
  const daily = num("DEFAULT_MAX_DAILY_AI_CALLS");
  check("the three limits are readable as numbers, not as prose",
    [hourly, identical, daily].every((n) => typeof n === "number" && n > 0),
    `hourly=${hourly} identical=${identical} daily=${daily}`);
  const mostOneUserCanTakeInADay = (hourly ?? 0) * 24;
  console.log(`  ....  one account can reach at most ${hourly} x 24 = ${mostOneUserCanTakeInADay} of the ${daily} shared calls`);
  check(
    `one account cannot exhaust the shared daily budget alone (${mostOneUserCanTakeInADay} < ${daily})`,
    mostOneUserCanTakeInADay < (daily ?? 0),
    "if this fails, one user with a loop denies AI to every other user for the rest of the day"
  );
  // The margin, stated rather than left implicit: how many accounts run
  // flat out for a day does it take. This is not a pass/fail — it is the
  // number the answer to "what breaks at 1000 users" depends on.
  const accountsToExhaust = Math.ceil((daily ?? 0) / mostOneUserCanTakeInADay);
  console.log(`  ....  ${accountsToExhaust} accounts running flat out for 24h would exhaust it`);
  check("that number is at least 2, i.e. the cap is doing something", accountsToExhaust >= 2);
}

console.log("== 2. the limiter is atomic, and the racy path is reachable only as a fallback ==");
{
  const src = read("src/lib/rate-limit.ts");
  check("checkRateLimit calls the database function",
    /admin\.rpc\("consume_rate_limit"/.test(src),
    "a count and an insert across two round trips is enforcement against serial traffic only");
  check("...with the four parameters the migration declares",
    /p_scope:/.test(src) && /p_identifier:/.test(src) && /p_max_attempts:/.test(src) && /p_window_minutes:/.test(src));
  check("a non-boolean answer is not trusted",
    /typeof data === "boolean"/.test(src),
    "a changed signature must not be read as 'allowed'");
  // The old shape still exists as the fallback for an unrun migration.
  // That is deliberate and it must stay UNREACHABLE from anywhere else.
  const legacyCalls = [...src.matchAll(/legacyCheck\(/g)].length;
  check(`legacyCheck is defined once and called only from checkRateLimit (${legacyCalls - 1} call sites)`,
    legacyCalls === 3, "one definition plus exactly two fallback call sites");
  check("...and it is not exported",
    !/export async function legacyCheck/.test(src),
    "the racy path must not be callable from a route");
  check("the fallback is loud",
    /logApiError\("rate-limit", error, \{ scope, stage: "consume_rate_limit" \}\)/.test(src),
    "'the migration is unrun' must not become the permanent state by going unnoticed");
}

console.log("== 3. the migration says what the fallback assumes ==");
{
  // STRIPPED, because a commented-out statement is not a statement. This
  // file searches migration text for `create table`, `enable row level
  // security` and `grant`, and until 2026-09-12 a `--` in front of any of
  // them left every one of those checks green — proved by commenting the
  // line out in the real migration and running this gate.
  // scripts/lib/sql-text.mjs carries the measurement and why the two
  // comment passes run in the order they do.
  const mig = stripSqlComments(read("supabase/migrations/20260919000000_atomic_rate_limit.sql"));
  check("the count and the insert are in ONE function", /insert into public\.rate_limit_log/.test(mig) && /select count\(\*\) into v_count/.test(mig));
  check("serialised per (scope, identifier), not globally",
    /pg_advisory_xact_lock\(hashtextextended\(p_scope \|\| ':' \|\| p_identifier, 0\)\)/.test(mig),
    "a global lock would serialise every user behind every other user");
  check("anon and authenticated are revoked",
    /revoke all on function public\.consume_rate_limit\(text, text, integer, integer\) from anon;/.test(mig) &&
    /revoke all on function public\.consume_rate_limit\(text, text, integer, integer\) from authenticated;/.test(mig),
    "security definer on a table with RLS and no policies: the grant IS the boundary");
  check("service_role is granted", /grant execute on function public\.consume_rate_limit\(text, text, integer, integer\) to service_role;/.test(mig));
}

console.log("== 4. which identifier a limit is counted against ==");
{
  const G = await loadTs("src/lib/get-client-ip.ts");
  const { getClientIp } = G;
  // A PLAIN OBJECT, NOT A Request. The Headers class strips leading and
  // trailing whitespace from every value on the way in, so a test built
  // on `new Request(...)` cannot tell a getClientIp that trims from one
  // that does not — the check reads perfectly and proves nothing. Its own
  // mutation suite caught that: deleting the .trim() left the gate green.
  // getClientIp's whole contract is headers.get(name), so this supplies
  // exactly that and nothing else.
  const req = (headers) => ({ headers: { get: (k) => (k in headers ? headers[k] : null) } });
  // THE VALUES, not the wiring. Every one of these is a bucket key, and a
  // bucket key an attacker can choose is a limit an attacker can skip.
  check("a platform header beats a client-supplied x-forwarded-for",
    getClientIp(req({ "x-forwarded-for": "203.0.113.9", "x-vercel-forwarded-for": "198.51.100.1" })) === "198.51.100.1",
    "if the platform appends rather than overwrites, [0] is the attacker's value");
  check("x-real-ip beats x-forwarded-for too",
    getClientIp(req({ "x-forwarded-for": "203.0.113.9", "x-real-ip": "198.51.100.2" })) === "198.51.100.2");
  check("x-vercel-forwarded-for beats x-real-ip",
    getClientIp(req({ "x-real-ip": "198.51.100.2", "x-vercel-forwarded-for": "198.51.100.3" })) === "198.51.100.3");
  check("x-forwarded-for is still used when it is all there is",
    getClientIp(req({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" })) === "203.0.113.9",
    "degrading to 'unknown' would put every request in one bucket and lock out the first user to mistype");
  check("whitespace is trimmed", getClientIp(req({ "x-real-ip": "  198.51.100.4  " })) === "198.51.100.4");
  check("an empty platform header is not an identifier",
    getClientIp(req({ "x-vercel-forwarded-for": "", "x-real-ip": "198.51.100.5" })) === "198.51.100.5");
  check("an empty x-real-ip is not an identifier either",
    getClientIp(req({ "x-real-ip": "", "x-forwarded-for": "203.0.113.7" })) === "203.0.113.7",
    "an empty identifier would collapse every caller into one bucket");
  check("a whitespace-only header is not an identifier",
    getClientIp(req({ "x-vercel-forwarded-for": "   ", "x-real-ip": "198.51.100.6" })) === "198.51.100.6");
  check("...and neither is a whitespace-only x-real-ip",
    getClientIp(req({ "x-real-ip": "  ", "x-forwarded-for": "203.0.113.8" })) === "203.0.113.8");
  check("nothing at all gives 'unknown', not an empty string",
    getClientIp(req({})) === "unknown",
    "an empty identifier would collapse every caller into one bucket silently");
}

console.log("== 5. every endpoint a stranger can reach has a limit ==");
{
  const API = "src/app/api";
  const routes = [];
  (function walk(dir) {
    for (const e of readdirSync(dir)) {
      const p = path.join(dir, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (e === "route.ts") routes.push(p);
    }
  })(API);
  check(`the scan found routes (${routes.length})`, routes.length >= 100, "an empty scan makes every check below vacuous");

  // ONE PREDICATE, USED TWICE. It was written out twice — once to build
  // the offender list and once to build the floor that proves the list
  // was built over something — and its own mutation suite showed why
  // that is worthless: breaking the first copy left the second intact,
  // so every route looked authenticated and the floor never noticed.
  const isPublic = (f) => {
    const s = read(f);
    return (
      !/auth\.getUser\(\)|requireUser|getAuthedUser|requireAuth/.test(s) &&
      !/checkCronAuth/.test(s) &&
      // A key to the Ionexa API, which is counted where it is asked (the check under this one).
      !/callerOf\(request\)/.test(s) &&
      !/constructEvent|x-telegram-bot-api-secret|STRIPE_WEBHOOK_SECRET/.test(s)
    );
  };
  const publicOnes = routes.filter(isPublic);
  // THE FLOOR, FIRST. If the auth patterns stop matching — a refactor
  // renames requireUser — every route looks authenticated and the check
  // below passes over nothing.
  check(`the scan actually classified some routes as public (${publicOnes.length})`,
    publicOnes.length >= 3,
    "if this drops to 0 the check below is inspecting nothing — the auth patterns stopped matching");
  const open = publicOnes
    .filter((f) => !/checkRateLimit|checkAiCallAllowed/.test(read(f)))
    .map((f) => f.replace(`${API}/`, "").replace("/route.ts", ""));
  check("no unauthenticated endpoint is unlimited", open.length === 0,
    `unlimited and reachable by anyone: ${open.join(", ")}`);
  const caller = /export async function callerOf[\s\S]*$/.exec(read("src/lib/api/keys-store.ts"))?.[0] ?? "";
  check("a key is counted by the minute, and an address that sends wrong ones too", /checkRateLimit\(\{ scope: "api_key"/.test(caller) && /countRateLimitHits\(/.test(caller) && /recordRateLimitHit\(/.test(caller));
}

console.log("== 6. which routes can reach a provider call, and what bounds them ==");
{
  // REACHABILITY, NOT A KEYWORD. The word "anthropic" appears in
  // comments; an import of "@/lib/ai/..." may be for a type. What makes a
  // route an AI-calling route is that some module it imports, or some
  // module THAT imports, constructs the client. So the graph is walked.
  const ROOT = process.cwd();
  const files = [];
  (function walk(dir) {
    for (const e of readdirSync(dir)) {
      const p = path.join(dir, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(p)) files.push(p);
    }
  })("src");

  const deps = new Map();
  for (const f of files) {
    const s = read(f);
    deps.set(
      f,
      [...s.matchAll(/from "(@\/[^"]+)"/g)]
        .map((m) => {
          const base = path.join(ROOT, "src", m[1].slice(2));
          for (const ext of [".ts", ".tsx", "/index.ts", "/index.tsx"]) {
            try { statSync(base + ext); return path.relative(ROOT, base + ext); } catch {}
          }
          return null;
        })
        .filter(Boolean)
    );
  }
  // BOTH DOORS TO A PROVIDER, and the second one is why this had to
  // change. The seed used to be the SDK's spelling alone, so a call
  // site that moves onto runCompletion stops counting as reaching a
  // provider — and this whole section stops looking at the routes
  // behind it. It is not a stale-entry problem: it is a rate-limit
  // gate going blind one file at a time, the same shape
  // token-budgets.test.mjs had (ΛΘ-16). Step 1.4 moves twenty-five
  // more.
  const CONSTRUCTS = /new Anthropic|anthropic\.messages\.create|\brunCompletion\s*\(/;
  check("the seed recognises the SDK door", CONSTRUCTS.test("const r = await anthropic.messages.create({"));
  check("...and the router door", CONSTRUCTS.test("const outcome = await runCompletion({"));
  check("...and not a file that merely mentions the word",
    !CONSTRUCTS.test("// runCompletion is described in this comment"));
  const reaches = new Set(files.filter((f) => CONSTRUCTS.test(read(f))));
  check(`some module reaches a provider call (${reaches.size})`, reaches.size >= 10,
    "if this is 0 the whole section is inspecting nothing");
  for (let changed = true; changed; ) {
    changed = false;
    for (const [f, ds] of deps) {
      if (!reaches.has(f) && ds.some((d) => reaches.has(d))) { reaches.add(f); changed = true; }
    }
  }

  const routes = files.filter((f) => f.endsWith("route.ts") && f.startsWith(path.join("src", "app", "api")));
  const aiRoutes = routes.filter((f) => reaches.has(f));
  check(`routes that can reach a provider call (${aiRoutes.length})`, aiRoutes.length >= 20);

  const label = (f) => f.replace(path.join("src", "app", "api") + path.sep, "").replace(path.sep + "route.ts", "");
  // ...or through a shared step it calls whose own body asks the breaker
  // (scripts/tests/lib/one-hop.mjs; the game routes, lib/games/charge.ts).
  const unguarded = aiRoutes.filter((f) => !/checkAiCallAllowed/.test(read(f)) && callsThroughImport(read(f), /\bcheckAiCallAllowed\s*\(/).length === 0);
  console.log(`  ....  ${aiRoutes.length} routes reach a provider call; ${unguarded.length} without checkAiCallAllowed`);
  for (const f of unguarded) console.log(`        ${label(f)}`);

  // THE LIST IS NAMED, NOT COUNTED. A ceiling on a number lets a new
  // unguarded route in as soon as an old one is guarded. Each of these is
  // here for a reason that was read; anything else is a failure.
  const ALLOWED = new Map([
    [path.join("images", "pictures"), "the pictures ask checkAiCallAllowed two calls down, as [id]/change does (paidPicture, lib/images/paid-picture.ts); what is asked before them, whether the picture may be made at all, has its own end: three hundred an hour for an account (checkRateLimit scope content_check in lib/safety/content-check.ts)"],
    [path.join("images", "[id]", "change"), "asks checkAiCallAllowed two calls down: paidPicture (lib/images/paid-picture.ts) begins with spendingAllowed (lib/images/image-access.ts), and nothing is made before it answers; scripts/tests/image-stage.test.mjs holds that order"],
    ["footage", "the writing goes through chargedStep (lib/billing/charged-step.ts), which asks checkAiCallAllowed first, two calls down in lib/footage/write.ts; each picture and clip asks it again in lib/footage/make.ts (spendingAllowed)"],
    ["editing/cut", "the call is a chargedStep two calls down (lib/editing/cut-write.ts writeCut), which asks checkAiCallAllowed first"],
    ["speech", "the writing is a chargedStep two calls down (lib/footage/speak.ts writeSpeech), which asks checkAiCallAllowed first; text read as it is written reaches no provider here"],
    [path.join("speech", "[id]", "change"), "the same two calls down: changeSpeech is a chargedStep, and speaking the changed line begins with spendingAllowed (lib/images/paid-picture.ts)"],
    [path.join("speech", "[id]", "speak"), "speak (lib/footage/speak.ts) goes through paidPicture, which begins with spendingAllowed (lib/images/image-access.ts), and nothing is spoken before it answers; scripts/tests/speech.test.mjs"],
    [path.join("speech", "[id]", "film"), "each clip asks spendingAllowed in lib/footage/make.ts startClip before the provider is asked; scripts/tests/footage.test.mjs holds that order"],
    [path.join("speech", "[id]"), "GET looks at clips that were asked and held for, and starts a waiting one through the same startClip; the others are the person's own row"],
    [path.join("footage", "[id]", "change"), "the same two calls down: changeFootage in lib/footage/write.ts is a chargedStep"],
    ["cron/footage", "cron: CRON_SECRET; each picture that is made is looked at once (lib/safety/seen.ts, 2027-01-01), after paidPicture or spendingAllowed in lib/footage/make.ts has asked checkAiCallAllowed for the picture itself"],
    ["webhooks/footage", "the provider's own call, by its secret: it says that a clip is ready, and draws nothing; each picture that is made is looked at once (lib/safety/seen.ts, 2027-01-01), after paidPicture or spendingAllowed in lib/footage/make.ts has asked checkAiCallAllowed for the picture itself"],
    [path.join("footage", "[id]"), "GET looks at what was asked and held for, and starts what waits; each picture that is made is looked at once (lib/safety/seen.ts, 2027-01-01), after paidPicture or spendingAllowed in lib/footage/make.ts has asked checkAiCallAllowed for the picture itself"],
    [path.join("footage", "[id]", "shoot"), "each picture that is made is looked at once (lib/safety/seen.ts, 2027-01-01), after paidPicture or spendingAllowed in lib/footage/make.ts has asked checkAiCallAllowed for the picture itself"],
    ["editing/subtitles", "checkRateLimit (subtitles, 60/hour), then paidPicture, which begins with spendingAllowed; it asks lib/footage/make.ts who may use the tool and makes no picture"],
    ["my-stuff/preview", "GET. takes a signed address out of lib/footage/make.ts for a clip that is there; makes no provider call itself"],
    [path.join("team", "comments", "proposal"), "checkRateLimit (team_proposal, 60/hour), then a chargedStep two calls down (lib/team/propose.ts), which asks checkAiCallAllowed first; once for each comment"],
    ["cron/agent-batches", "cron: CRON_SECRET, fires on a schedule, not on demand"],
    ["cron/automation-flows", "cron: CRON_SECRET, fires on a schedule, not on demand; every AI box it runs passes checkAiCallAllowed in lib/automations/runner.ts"],
    ["jobs", "GET. imports reapJob for the stale-job sweep; makes no provider call itself"],
    [path.join("jobs", "[id]"), "GET. same — reapJob only"],
    [path.join("jobs", "[id]", "continue"), "bounded by claimJob: one claim per job, and the job was created through a route that did check"],
    [path.join("research", "[id]", "continue"), "bounded by claimChunk, same shape"],
    [path.join("templates", "offer"), "bounded by checkRateLimit, thirty in an hour for an account, and by what it reads: one automation or one helper that already ran five times, once"],
    [path.join("agents", "[id]", "run"), "checkRateLimit + the agent runner's own checkAiCallAllowed in lib/agents/execute-agent.ts"],
    [path.join("import", "csv", "apply"), "checkRateLimit on the route"],
    [path.join("import", "file"), "checkRateLimit on the route; no model is asked (lib/import/map-columns.ts holds the question of import/csv/analyse)"],
    [path.join("websites", "[id]", "submit-form"), "public: two checkRateLimit scopes, per-IP and per-website"],
    [path.join("iowork", "device", "make"), "device token + checkRateLimit (iowork_device_make, 100/hour per command) + checkDailyPlatformCap; reserved and settled per file on the device's account"],
    [path.join("iowork", "device", "research"), "device token + checkRateLimit (iowork_device_research, 200/hour per command) + checkDailyPlatformCap; reserved and settled per step on the device's account"],
    [path.join("telegram", "webhook"), "Telegram's own secret first, then checkRateLimit (telegram_webhook, 300/hour per chat; telegram_message, 60/hour per account) and checkAiCallAllowed two calls down, in lib/telegram/answer.ts and lib/billing/charged-step.ts"],
    [path.join("voice", "live", "start"), "checkRateLimit on the route (scope voice_live, 20/hr); the call goes to the provider's Realtime API, not to a chat model, and is billed per minute through billLiveMinutes before the session row is created"],
  ]);
  const unexplained = unguarded.map(label).filter((l) => !ALLOWED.has(l));
  check("every route that reaches a provider call is bounded by something named", unexplained.length === 0,
    `no checkAiCallAllowed and no entry in the list above: ${unexplained.join(", ")}`);
  // And the list does not outlive its entries.
  const stale = [...ALLOWED.keys()].filter((l) => !unguarded.map(label).includes(l));
  check("the exception list has no entries that no longer apply", stale.length === 0, `stale: ${stale.join(", ")}`);
}

console.log("== 7. the platform-wide counter now sees every call ==");
{
  // THE GAP THIS SECTION WAS WRITTEN FOR IS CLOSED, and what is checked
  // is the mechanism that closed it rather than the absence of the old
  // symptom. checkDailyPlatformCap reads daily_ai_spend_tracking
  // .total_calls; four modules made real provider calls and never put
  // anything into it, so the one number the platform breaker gates on was
  // low by everything Deep Research and background jobs spend — and
  // neither feature was blocked by it either.
  //
  // Measured against a real Postgres in credit-flow.dbtest.mjs: a
  // research chunk's eight calls now add eight, twenty concurrent callers
  // of four each land eighty, and a negative count cannot lower the
  // total.
  // CLOSED. The four modules made real provider calls and never touched
  // the counter; both runners now record this attempt's calls, once, as a
  // DELTA against the restored accumulator — a job or a chunk resumes
  // with every earlier call already in `costs`, so recording the total
  // would re-count the first chunk on every continuation.
  const RUNNERS = ["src/lib/jobs/run-job.ts", "src/lib/research/run-research.ts"];
  for (const f of RUNNERS) {
    const src = read(f);
    check(`${f.split("/").pop()} records the platform counter`,
      /recordAiCallForDailySpend\(/.test(src), "the breaker's only input");
    check(`  ...as a delta, not the restored total`,
      /callsBeforeThisAttempt|counted\.before/.test(src),
      "the accumulator is restored from the row; the total counts earlier chunks again");
  }
  // The research runner's eleven exits are covered by a `finally`, not by
  // a line before each return — which is how one of them ends up without.
  {
    const runner = read("src/lib/research/run-research.ts");
    check("the research chunk counts on every exit, including a throw",
      /\} finally \{/.test(runner) &&
        /const made = \(counted\.accumulator\?\.callCount \?\? 0\) - counted\.before;/.test(runner),
      "eleven returns; a line before each is a line somebody will miss");
  }
  // And the RPC can take a count at all.
  const mig = read("supabase/migrations/20260921000000_daily_spend_call_count.sql");
  check("the RPC accepts a call count", /p_calls integer default 1/.test(mig));
  check("...clamped so a negative can never lower the day's total",
    /greatest\(coalesce\(p_calls, 1\), 0\)/.test(mig),
    "a way to decrease the counter is a way to hide spend from the breaker");
  check("...and the two-argument version is dropped, not left beside it",
    /drop function if exists public\.increment_daily_ai_spend\(numeric, date\);/.test(mig),
    "two functions with one name is how one of them stops being the one that runs");
  check("checkDailyPlatformCap really does read only that one column",
    /from\("daily_ai_spend_tracking"\)[\s\S]{0,80}select\("total_calls"\)/.test(read("src/lib/ai-circuit-breaker.ts")),
    "if it gains a second input, the gap above is measured against the wrong thing");
}

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.log(`  - ${f}`); process.exit(1); }
