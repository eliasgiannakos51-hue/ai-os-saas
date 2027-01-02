// Cross-conversation chat memory.
//
// The reported symptom was "the chat doesn't remember previous
// conversations". It is not one bug, it is a disagreement between two
// conditions that were never derived from each other:
//
//   read side:  loadRecentMemories(supabase, id, plan.capabilities.chatMemoryLimit)
//   write side: if (isChatMemoryEnabled(user)) extractAndStoreMemory(...)
//
// Free is chatMemoryLimit 0. `.limit(0)` is not "unlimited" — PostgREST
// sends LIMIT 0 and Postgres returns nothing — so the read was always
// empty, while the write kept making a second billed Claude call on every
// message and filling a table nobody would ever read from.
//
// The second half of this file guards the extraction prompt. The crisis
// fix (6ed1bc4) added a NEVER-EXTRACT clause that vetoed the WHOLE
// EXCHANGE, so one sentence about being tired threw away the name and the
// job in the same message. The veto has to be scoped to the content.
//
// Run: node scripts/tests/chat-memory.test.mjs
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail = "") {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? "\n        " + detail : ""}`);
  }
}

const policy = await loadTs("src/lib/chat/memory-policy.ts");
const { chatMemoryActive, isChatMemoryEnabled } = policy;
const { PLANS } = await loadTs("src/lib/billing/plans.ts");

console.log("== 1. the predicate itself ==");
check("plan limit 0 -> memory is OFF, both ways", chatMemoryActive({ userEnabled: true, planLimit: 0 }) === false);
check("plan limit 20 -> ON", chatMemoryActive({ userEnabled: true, planLimit: 20 }) === true);
check("user switched it off -> OFF even on a big plan", chatMemoryActive({ userEnabled: false, planLimit: 100 }) === false);
// A missing/garbage capability must not read as "unlimited".
check("NaN limit -> OFF, not unlimited", chatMemoryActive({ userEnabled: true, planLimit: NaN }) === false);
check("negative limit -> OFF", chatMemoryActive({ userEnabled: true, planLimit: -1 }) === false);
// AND INFINITY, which is the one Number.isFinite is actually FOR. NaN and
// -1 are both rejected by `> 0` on their own, so those two checks pass
// whether the finite guard is there or not — a mutation removing it left
// this section green until 2026-09-12. Infinity is the shape somebody
// would plausibly write to mean "unlimited", and it is the one value that
// reaches `.limit(Infinity)`, which PostgREST cannot send.
check("Infinity limit -> OFF, because .limit(Infinity) is not a query",
  chatMemoryActive({ userEnabled: true, planLimit: Infinity }) === false);
check("memory defaults to on when the user never touched the setting", isChatMemoryEnabled({ user_metadata: {} }) === true);
check("...and off only when explicitly false", isChatMemoryEnabled({ user_metadata: { chat_memory_enabled: false } }) === false);

console.log("\n== 2. the bug scenario is REAL, not hypothetical ==");
const free = PLANS.find((p) => p.slug === "free");
check("the Free plan exists", Boolean(free));
check(
  "Free really is chatMemoryLimit 0 — the value that made the read always empty",
  free.capabilities.chatMemoryLimit === 0,
  `got ${free?.capabilities?.chatMemoryLimit}`
);
check("...so extraction is now skipped for Free too", chatMemoryActive({ userEnabled: true, planLimit: free.capabilities.chatMemoryLimit }) === false);

// The invariant that keeps the two columns honest as plans change: a plan
// that ADVERTISES memory must actually load some.
console.log("\n== 3. no plan advertises memory it cannot load ==");
for (const p of PLANS) {
  if (p.capabilities.aiMemory) {
    check(
      `${p.slug}: aiMemory=true implies chatMemoryLimit > 0`,
      p.capabilities.chatMemoryLimit > 0,
      `${p.slug} advertises AI memory but loads ${p.capabilities.chatMemoryLimit} entries — the feature is off while being sold.`
    );
  }
}
// And the reverse, so a limit is never left stranded on a plan that hides
// the feature: paying to extract memories a plan will not surface is the
// exact waste this file exists to stop.
for (const p of PLANS) {
  if (!p.capabilities.aiMemory) {
    check(
      `${p.slug}: aiMemory=false implies chatMemoryLimit 0`,
      p.capabilities.chatMemoryLimit === 0,
      `${p.slug} hides AI memory but would load ${p.capabilities.chatMemoryLimit}`
    );
  }
}

console.log("\n== 4. the route derives BOTH sides from the one predicate ==");
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const route = strip(readFileSync("src/app/api/chat/route.ts", "utf8"));
check("the route computes memoryActive from chatMemoryActive(...)", /const memoryActive = chatMemoryActive\(/.test(route));
// The plan's own limit — through memoryWindowFor, which gives the owner
// the most any plan keeps and everyone else exactly their plan's
// (src/lib/memory/memory-window.ts) — and that one window on both sides.
check(
  "...passing the plan's own limit in, as the one window both sides use",
  /const memoryWindow = memoryWindowFor\(plan\.capabilities\.chatMemoryLimit, isAdminEmail\(user\.email\)\)/.test(route) &&
    /planLimit: memoryWindow\b/.test(route) &&
    /loadRecentMemories\(supabase, user\.id, memoryWindow\)/.test(route)
);
check("the READ is gated on it", /memoryActive[\s\S]{0,80}loadRecentMemories\(/.test(route));
check("the WRITE is gated on it", /if \(memoryActive\)[\s\S]{0,120}extractAndStoreMemory\(/.test(route));
// The old split condition must be gone, or the two can drift apart again.
check(
  "the write is no longer gated on the user flag alone",
  !/if \(memoryEnabled\)/.test(route),
  "route.ts still has `if (memoryEnabled)` — the write can run on a plan whose read is capped at 0."
);
check("memories still reach the system prompt", /buildMemoryPromptAddition\(memories(, \{ numbered: citeMemories \})?\)/.test(route));

// THE OWNER'S WINDOW, RUN (src/lib/memory/memory-window.ts). Every other
// plan gate opens to ADMIN_EMAILS; memory did not, so an owner whose own
// subscription_tier was free remembered nothing — and package 6 did
// nothing on the account its switch opens to first (2026-10-08,
// scripts/tests/brand-memory.prodtest.mjs). The test account is NOT the
// owner and keeps its plan's window: it is there to see what a customer
// sees.
{
  const win = await loadTs("src/lib/memory/memory-window.ts");
  const most = Math.max(...PLANS.map((p) => p.capabilities.chatMemoryLimit));
  const limitOf = (slug) => PLANS.find((p) => p.slug === slug).capabilities.chatMemoryLimit;
  check("the owner's window is the most any plan keeps", win.OWNER_MEMORY_WINDOW === most && most > 0, String(win.OWNER_MEMORY_WINDOW));
  check("the owner on a free subscription reads and writes that window", win.memoryWindowFor(limitOf("free"), true) === most);
  check("...and on a plan that keeps more, his plan's", win.memoryWindowFor(most + 5, true) === most + 5);
  check("anyone else on Free keeps Free's zero — no second model call, nothing written", win.memoryWindowFor(limitOf("free"), false) === 0 && limitOf("free") === 0);
  check("...and on a paid plan, exactly that plan's window", win.memoryWindowFor(limitOf("growth"), false) === limitOf("growth"));
}

console.log("\n== 5. in-conversation history is a separate mechanism and still there ==");
// (γ) of the brief: remembering WITHIN one conversation never went
// through chat_memory at all — it is the chat_messages replay.
check("history is loaded from chat_messages", /from\("chat_messages"\)/.test(route));
check("...oldest-first before being sent to the model", /historyRows \?\? \[\]\)\.reverse\(\)/.test(route));

console.log("\n== 6. the extraction prompt: scoped veto, not a whole-exchange veto ==");
const memSrc = readFileSync("src/lib/chat/memory.ts", "utf8");
const prompt = memSrc.match(/const EXTRACTION_SYSTEM_PROMPT =([\s\S]*?);\n/)?.[1] ?? "";
check("the prompt was found", prompt.length > 0);
check("it still forbids distress and health outright", /ψυχική δυσφορία/.test(prompt) && /αυτοκτονίας/.test(prompt) && /υγεία/.test(prompt));
// The regression 6ed1bc4 introduced: one sensitive sentence discarded the
// whole message, name and job included.
check(
  "it NO LONGER vetoes the entire exchange",
  !/ό,τι άλλο κι αν περιέχει η ανταλλαγή/.test(prompt),
  "the whole-exchange veto is back: a message that mentions being tired loses the name and the job with it."
);
check("it says explicitly that the ban is on CONTENT, not the exchange", /ΤΟ ΠΕΡΙΕΧΟΜΕΝΟ, ΟΧΙ ολόκληρη την ανταλλαγή/.test(prompt));
check("it carries a worked mixed-content example", /Ηλία/.test(prompt) && /SaaS/.test(prompt));
check("NONE is now reserved for 'nothing non-sensitive left'", /NONE μόνο όταν δεν μένει ΤΙΠΟΤΑ μη-ευαίσθητο/.test(prompt));

console.log("\n== 7. still no crisis-to-logging wiring anywhere in memory ==");
// The same guarantee 6ed1bc4 made: detection code, flags and alerts are
// not how this is handled, and a later edit must not quietly add them.
check("no keyword detection list", !/(SUICIDE|CRISIS_KEYWORDS|distressKeywords)/i.test(memSrc));
// NOT `logApiError\([^)]*extracted`, WHICH IS WHAT THIS WAS. A character
// class excluding `)` stops at the first one, so a log line with any call
// in an earlier argument — `logApiError("x", new Error("debug"), {
// extracted })` — walked straight through it. That exact line was added by
// chat-memory.mutation.mjs on 2026-09-12 and this check stayed green.
//
// Reading each logging call up to its terminating `);` catches it, and
// covers console.* as well, which the old pattern never looked at.
{
  const LOG_CALLS = /(?:logApiError|logApiWarning|console\.(?:log|warn|error|info|debug))\s*\(([\s\S]*?)\);/g;
  // THE FLOOR. `leaks` is asserted EMPTY, so a pattern that matches no
  // logging call at all satisfies it while reading nothing — the shape
  // gate-vacuity.test.mjs exists for. memory.ts does log, on the insert
  // error path, and this says so.
  const logCalls = [...memSrc.matchAll(LOG_CALLS)];
  check(`the log-call scan found calls to check (${logCalls.length})`, logCalls.length >= 1);
  const leaks = logCalls
    .filter((m) => /\bextracted\b|\bmemory_text\b|\bmemoryText\b/.test(m[1]))
    .map((m) => m[0].split("\n")[0].slice(0, 80));
  check("the extracted text is never logged", leaks.length === 0, leaks.join(" | "));

  // And it can still go red, on the exact line that got past the old one.
  const WOULD_LEAK = 'logApiError("chat:extractAndStoreMemory", new Error("debug"), { extracted });';
  check(
    "...and the check catches a log line with a call in an earlier argument",
    [...WOULD_LEAK.matchAll(LOG_CALLS)].some((m) => /\bextracted\b/.test(m[1]))
  );
}
check("no admin alert on extraction", !/notifyAdmin|sendAdminAlert/.test(memSrc));

console.log("\n== 8. the schema file no longer empties chat_memory on a re-run ==");
// THE MEASURED CAUSE of "0 things remembered despite dozens of
// conversations". supabase_schema.sql opened with 39
// `drop table if exists ... cascade` statements, chat_memory among them,
// and re-created each one empty. Against PostgreSQL 16, running that
// file's own chat_memory block: 47 rows -> re-run -> 0 rows. The file
// warned about it in a comment, which is not a safeguard in a project
// whose workflow is "paste the SQL into the Supabase editor".
//
// THIS SECTION USED TO ASSERT THOSE FILES CARRIED NO DROP TABLE, by
// reading them from the repository root. It now asserts something
// stronger, because the repository solved the same problem a different
// and better way while this branch waited: the files are not in the root
// to be pasted. All twenty legacy .sql files were moved to archive/
// behind a README that says not to run them, and the schema that IS run
// lives in supabase/migrations/, where db-migrations.test.mjs holds
// every file to no DROP TABLE, no TRUNCATE and CREATE TABLE IF NOT
// EXISTS.
//
// Rewriting the archived copies to remove their drops would have been
// the wrong fix twice over: it would edit a historical record, and it
// would make archive/README.md — which counts those statements as the
// reason not to run them — untrue.
for (const file of [
  "supabase_schema.sql",
  "supabase_complete_schema.sql",
  "supabase_full_project_backup.sql",
]) {
  check(
    `${file}: not in the root, where it could be pasted into the SQL editor`,
    !existsSync(file),
    "a file with 39 drop-table statements sitting next to package.json is one paste away from an empty database"
  );
  check(
    `${file}: kept in archive/ as the record of how the schema was built`,
    existsSync(`archive/${file}`)
  );
}
{
  // AND THE TABLE ITSELF IS STILL CREATED SOMEWHERE THAT RUNS. Asserting
  // only that the dangerous files are gone would pass just as well if
  // chat_memory had been dropped from the project entirely.
  // SQL COMMENTS STRIPPED FIRST, and it is the rule this repository keeps
  // paying to relearn: a check anchored on text that a comment can
  // satisfy is not a check on the code.
  //
  // It went red on 2026-09-24 against 20261007000000_universal_memory.sql,
  // whose header promises "No DROP TABLE, no TRUNCATE, no unqualified
  // DELETE" — a sentence saying the migration is SAFE matched a pattern
  // hunting for the opposite, because `[^;]*` ran from those words in the
  // prose into the first `chat_memory` in the code below. The gate was
  // reading the promise instead of the statements.
  const migrations = readdirSync("supabase/migrations")
    .filter((f) => f.endsWith(".sql"))
    .map((f) => readFileSync(`supabase/migrations/${f}`, "utf8").replace(/--[^\n]*/g, ""))
    .join("\n");
  check(
    "chat_memory is created by the migration path, IF NOT EXISTS",
    /create table if not exists (?:public\.)?chat_memory\s*\(/i.test(migrations),
    "the table the whole feature depends on must be built by the files that actually run"
  );
  check(
    "and no migration drops it",
    !/drop\s+table[^;]*chat_memory/i.test(migrations)
  );
}

console.log("\n== 9. Settings says WHY it is zero ==");
// "0 things remembered" is the same sentence for three different
// situations — the plan does not include memory, the switch is off, or it
// is on and has simply not learned anything yet. Showing one sentence for
// all three is what made a working feature look broken.
{
  const panel = readFileSync("src/components/settings/chat-memory-settings.tsx", "utf8");
  check("the panel receives the plan's limit", /planLimit/.test(panel));
  check(
    "...and mirrors chatMemoryActive's own condition",
    /Number\.isFinite\(planLimit\) && planLimit > 0/.test(panel),
    "the explanation must not drift from the condition that governs the write"
  );
  for (const key of ["planExcludes", "switchedOff", "nothingYet"]) {
    check(`it explains the "${key}" case`, panel.includes(key));
  }
  check(
    "the toggle is disabled when the plan excludes memory",
    /disabled=\{updating \|\| !planIncludesMemory\}/.test(panel),
    "an ON switch that changes nothing is worse than no switch"
  );

  const page = readFileSync("src/app/dashboard/settings/page.tsx", "utf8");
  check(
    "the settings page actually passes it",
    /planLimit=\{getPlan\(tier\)\?\.capabilities\.chatMemoryLimit/.test(page),
    "the prop exists but nothing supplies it"
  );

  // In every language, or a Greek user reads a raw key.
  const langs = readdirSync("messages").filter((f) => f.endsWith(".json"));
  check(`the langs scan found ${langs.length}`, langs.length >= 10,
    "a filter or loop over an empty list leaves every check below it passing on nothing");
  const missing = [];
  for (const f of langs) {
    const j = JSON.parse(readFileSync(`messages/${f}`, "utf8"));
    for (const key of ["planExcludes", "switchedOff", "nothingYet"]) {
      if (!j?.settings?.chatMemory?.[key]) missing.push(`${f}:${key}`);
    }
  }
  check(`all three strings present in all ${langs.length} locales`, missing.length === 0, missing.join(", "));
}

console.log(`\n${failures.length === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
