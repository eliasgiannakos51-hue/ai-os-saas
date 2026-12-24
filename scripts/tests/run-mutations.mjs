// Runs every *.mutation.mjs suite and reports how many go red.
//
// WHY THIS FILE EXISTS AT ALL. There were thirty mutation suites in
// scripts/tests and not one npm script ran any of them. `npm run
// test:integration` globs `*.test.mjs`; `*.mutation.mjs` matches nothing in
// any script in package.json. So the suites that check whether the GATES
// can fail were themselves never run — which is the same failure shape they
// exist to catch, one level up.
//
// WHY IT IS NOT A ONE-LINE `for f in ...; do node $f || exit 1; done`.
// Two reasons, both measured rather than guessed:
//
//   1. THE SUITES MUTATE THE REAL WORKING TREE. Every one of them does
//      `writeFileSync(file, mutated)` on a tracked source file and restores
//      it in a `finally`. A suite killed by a timeout, or one that throws
//      outside that block, leaves the mutation on disk. Observed: a run of
//      ai-providers.mutation.mjs left
//
//          -  if (perPurpose.order.length > 0) {
//          +  if (false) {
//
//      in src/lib/ai/providers/registry.ts. Every suite that ran afterwards
//      then reported "BASELINE IS RED" and exited 1 — four suites reported
//      red for one poisoned file, and none of the four had anything wrong
//      with it. Worse, `if (false)` was sitting in the working tree, one
//      `git add -A` away from production.
//
//      So the tree is checked with `git status --porcelain` after each
//      suite, and a suite that leaves a tracked file dirty is named and the
//      file is restored before the next one starts. A poisoned tree is
//      reported as its own failure, not as the next suite's.
//
//   2. `|| exit 1` STOPS AT THE FIRST RED. Each suite takes 10-100 seconds;
//      thirty of them is over fifteen minutes. Learning about one failure
//      per fifteen-minute run is not a gate anyone will run twice. All of
//      them run, and the summary at the end is the answer.
//
// SHAPE: a suite that never ran, counted as a pass
//
//   3. A SUITE THAT PRINTS "SKIPPED" AND EXITS 0 IS NOT A PASS. Measured
//      on 2026-09-05: this runner printed `OK   user-isolation  0s`, then
//      `89 suites · 89 green · 0 red`, then `ALL MUTATION SUITES GREEN`,
//      for a run in which user-isolation.mutation.mjs applied none of its
//      nine schema mutants — it needs a real Postgres, found no
//      DATABASE_URL, and said so in one line. Green is now green,
//      skipped is skipped, and the closing line does not say "all green"
//      when anything was skipped. scripts/tests/lib/mutation-outcome.mjs
//      makes that call; scripts/tests/mutation-runner-honesty.test.mjs
//      holds it.
//
// Run: node scripts/tests/run-mutations.mjs
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { classify } from "./lib/mutation-outcome.mjs";

const DIR = "scripts/tests";
const allSuites = readdirSync(DIR)
  .filter((f) => f.endsWith(".mutation.mjs"))
  .sort();

// ONE SHARD OF THE SUITES (2026-12-24): MUTATION_SHARD=2/3 runs every third
// suite starting with the second. CI's single mutation step reached its
// 120-minute limit on several runs from 2026-12-19 (runs 51295415662,
// 51022077755); .github/workflows/verify.yml now runs three shards side by
// side. The floor below is still held against EVERY suite found, so a
// shard cannot hide a glob that reads fewer files.
const shardMatch = /^(\d+)\/(\d+)$/.exec(process.env.MUTATION_SHARD ?? "");
const shard = shardMatch ? { k: Number(shardMatch[1]), n: Number(shardMatch[2]) } : null;
if (process.env.MUTATION_SHARD && (!shard || shard.k < 1 || shard.k > shard.n)) {
  console.error(`MUTATION_SHARD must look like 2/3, got "${process.env.MUTATION_SHARD}"`);
  process.exit(1);
}
const suites = shard ? allSuites.filter((_, i) => i % shard.n === shard.k - 1) : allSuites;

if (suites.length === 0) {
  console.error("No *.mutation.mjs suites found — this runner is pointed at nothing.");
  process.exit(1);
}

// A floor, for the same reason every gate in this directory has one: an
// empty list satisfies "none of them failed". It was 30 when there were
// 30 suites, and stayed 30 while the directory grew to 90 \u2014 a floor set
// to the size of the problem three times ago would not have noticed
// sixty files disappearing. 100 today against a real 102, deliberately
// under it so deleting one suite on purpose does not need a build fix in
// the same commit — and raised with each batch of new ones, because the
// point is that the gap stays small.
// mutation-runner-honesty.test.mjs holds the gap at ten or less, which is
// what made this a build failure rather than a number nobody revisited:
// two new suites (check-site-spelling, billing-coverage) took the real
// count to 102 against a floor last raised at 96. 105 was set against a
// real 107 when role-grants joined them; 113 against a real 115 after the
// seven V5 #10 suites; 114 against a real 116; 115 against a real 117
// after anthropic-reconcile; 117 against a real 119 with mutation-anchors
// and baselines; 118 against a real 120 with count-claims; 119 against a
// real 121, with route-refusals.
//
// 131 today against a real 131, and the gap is the point: the floor sat at
// 119 while the directory grew to 131, so it was ten behind before
// search-index-locale and rpc-canaries took it over the allowed slack and
// baselines.test.mjs failed the build. Twelve suites were added between
// those two numbers without anybody coming back here, which is the same
// habit docs/v5-list.md was four items stale from — see the CLAUDE.md rule
// on updating the record in the commit that moves it.
//
// 143 today against a real 143, raised in the same commit as the eleven
// V5 #9 suites that took it there (cron-auth, credit-function-privileges,
// purchased-credits and its marker and upgrade, pricing-margin-bug,
// margin-report, plan-economics, pricing-truth, guard-witnesses,
// security-posture). Read off the run, not reasoned about, per the
// entries above.
//
// 151 today against a real 151, the same day, with the eight category-2
// suites (accent-search, chat-memory, chat-favorites, locale-formatting,
// language-reachable, layout-unification, navigation-cost, help-articles).
//
// 152 with ai-memory.mutation.mjs, which drives both of Universal
// Memory's gates.
//
// 152 -> 163 on 2026-09-16, read off the directory rather than estimated:
// eleven suites across three rounds — charge-sees-input, resolve-language,
// truncate, landmarks, route-spend-inventory, upload-reversibility,
// rls-coverage, page-auth-boundary, route-write-bound and the two the last
// merge carried in. mutation-runner-honesty.test.mjs holds this within ten
// of the real count in both directions, so it cannot drift far below.
// 173 -> 174 on 2026-09-18: reservation-lifecycle.mutation.mjs, from the
// sweep of the remaining 23 multi-write routes.
// 174 -> 185 on 2026-09-24: margin-value, ceiling-vs-outcome and
// email-outcome-reported, plus the suites the V6 #1 round carried in.
// 185 -> 196 on 2026-09-30, with connector-safety.mutation.mjs. The
// floor follows the suites that exist; it is a floor, so it rises when
// they do and never falls to accommodate one that was deleted.
// 196 -> 208 on 2026-10-04: the suites of 2026-10-01..04 (job-timeline,
// greeting-name, key-inventory, email-strings, research-timeline,
// ci-step-timeouts, early-redirects and the rest of that round).
// 208 -> 220 on 2026-10-05: the design round's suites and E.2's three
// (router-classify, router-model-table, routing-report).
// 220 -> 231 on 2026-10-05: group 1's suites (#244), the Next 16 round,
// login-failure-alert, pricing-promises, regenerate-cost and chat-rating.
// 231 -> 242 on 2026-10-07: MASTER 16 packages 5–11 (library,
// brand-memory, chat-opens-tools, chat-attachments, site-pages,
// research-slides and the rest of that round). Read off the run.
// 242 -> 243 on 2026-10-07: file-pages (MASTER 16, package 12).
// 243 -> 244 on 2026-10-07: image-studio (MASTER 16, package 19).
// 244 -> 245 on 2026-10-07: google-calendar (MASTER 16, package 31).
// 245 -> 246 on 2026-10-07: automations (MASTER 16, package 30).
// 246 -> 247 on 2026-10-07: flows (MASTER 16, package 36).
// 247 -> 248 on 2026-10-07: first-task (MASTER 16, package 39).
// 248 -> 250 on 2026-10-07: owner-manual and acceptance (MASTER 16,
// package 40).
// 250 -> 261 on 2026-10-09, when the checks branch was stacked on
// packages 13-29: slides-charts, document-writer, posts-images,
// analysis-numbers, meeting-goal, finance-sales, translate,
// voice-conversation, games (MASTER 16), owner-alerts and
// plan-limit-writes (the 17-package check).
// 261 -> 262 on 2026-10-09: erase-storage (#273, account deletion).
// 262 -> 263 on 2026-10-15, merging main after #285: nightly-browser came
// from there, which had raised the same line to 261 on a tree without
// these twelve. NEITHER SIDE'S NUMBER IS THE MERGED TREE'S — this is
// counted from scripts/tests/*.mutation.mjs after the merge, which is
// the only way a conflict in a tally can be resolved.
// 263 -> 271 on 2026-10-15, and FOUR of those eight are an arrear. The
// entry above set 263 by hand while the merged tree already held 267
// files — inside the slack, so nothing went red, and nobody looked.
// This round's four are csv-safety, plan-reset-idempotent,
// team-remove-order and research-monthly-cap. Counted with
// `ls scripts/tests/*.mutation.mjs | wc -l`, before and after, with
// `git stash -u` so the new untracked files are not counted on both
// sides.
// 271 -> 273 on 2026-10-15, SAME DAY, SAME ARREAR AS THE ENTRY ABOVE.
// 271 was counted part-way through that round and two more suites
// (provider-text, flow-languages) landed after it; the slack absorbed
// them, so nothing went red and nobody looked. Twice in one day is the
// argument for counting LAST, after the round's files are all written:
// `ls scripts/tests/*.mutation.mjs | wc -l`, with `git stash -u` so the
// new untracked ones are not counted on both sides.
// 273 -> 284 on 2026-10-31, and TEN of those eleven are an arrear: this
// round's own new suite is chat-chart (#30 Κομμάτι 1) alone — web-sources
// and chat-attachments had their stale anchors FIXED, not suites added
// or removed. The other ten are 3d, telegram, agents, sheets, skills and
// the rest of this session's own rounds, each landing inside the slack
// of 10 while nobody ran this gate to notice the register had not moved
// since 273. Counted with `ls scripts/tests/*.mutation.mjs | wc -l`,
// after the round's files were all written.
// 284 -> 296 on 2026-11-07, on the rebase of the 2026-11-05 accounts
// security round onto this line: five new suites (account-suspension,
// cross-site-writes, entity-links-owner, pwa, share-target). Read off
// the run.
// 308 since 2026-11-11: FS1 live voice (+1), FD2 locale-allowed-staleness
// (+1), and nine more from the prior rounds. Read off the run.
// 308 -> 319 on 2026-12-20: the suites of the 510-list rounds (audio-tool,
// video-tool, model-3d, clip-editor, photo-retouch, app-public,
// learn-contracts and the rest). Counted with `ls scripts/tests/*.mutation.mjs | wc -l`.
const FLOOR = 324;

function trackedDirty() {
  const out = spawnSync("git", ["status", "--porcelain", "--untracked-files=no"], {
    encoding: "utf8",
  });
  if (out.status !== 0) return null; // not a git checkout — skip the guard
  return out.stdout
    .split("\n")
    .map((l) => l.slice(3).trim())
    .filter(Boolean);
}

const before = trackedDirty();
const baseline = new Set(before ?? []);
if (before === null) {
  console.log("  ....  not a git checkout — the poisoned-tree guard is off");
} else if (before.length > 0) {
  console.log(`  ....  ${before.length} file(s) already modified before the run; those are ignored`);
}

console.log(shard ? `Running ${suites.length} of ${allSuites.length} mutation suites (shard ${shard.k}/${shard.n})\n` : `Running ${suites.length} mutation suites\n`);

const results = [];
for (const file of suites) {
  const name = file.replace(/\.mutation\.mjs$/, "");
  const started = Date.now();
  const run = spawnSync(process.execPath, [path.join(DIR, file)], {
    encoding: "utf8",
    // TWENTY-FIVE MINUTES, NOT TEN, and the number was measured rather
    // than guessed. A timeout is here to stop a HUNG suite, not to cap a
    // slow one — and a suite killed by it is reported as red, which is a
    // fact about this runner rather than about the gate it drives.
    //
    // user-isolation.mutation.mjs is the one that reaches it. Its gate
    // impersonates two accounts across 96 tables and, since 2026-09-08,
    // probes each of the ten storage policies separately; one run takes
    // 46s against a local throwaway Postgres, and the suite runs it once
    // per mutant plus twice for the baselines — 14 mutants is about 12
    // minutes. At ten it would have been killed mid-run and called red.
    timeout: 25 * 60 * 1000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const seconds = Math.round((Date.now() - started) / 1000);
  const stdout = run.stdout ?? "";

  // STALE IS NOT THE SAME KIND OF RED AS MISSED, and reporting them in one
  // bucket is how a broken instrument reads as a coverage number.
  //
  // A mutation whose `from` string no longer appears in the source cannot
  // re-introduce anything. Every suite counts that as a miss and exits
  // non-zero — verified by redirecting one used file constant at an empty
  // file in each of the thirty — but the line the reader sees is "28 of 30
  // mutations caught", which looks like coverage slipping rather than "two
  // of your mutations stopped applying when somebody moved a line".
  //
  // Four suites were in exactly that state and it took running all thirty
  // to notice. Named separately now.

  // The tree, before the next suite gets blamed for this one's leftovers.
  const after = trackedDirty();
  const leaked = (after ?? []).filter((f) => !baseline.has(f));
  if (leaked.length > 0) {
    spawnSync("git", ["checkout", "--", ...leaked], { encoding: "utf8" });
  }

  // green / skipped / red. Why "skipped" is a third answer here and not a
  // shade of green: scripts/tests/lib/mutation-outcome.mjs.
  const { outcome, missed, stale } = classify({ stdout, status: run.status, leaked });
  const ok = outcome !== "red";
  results.push({ name, ok, outcome, code: run.status, seconds, missed, stale, leaked, killed: Boolean(run.error) });
  const flag = outcome === "green" ? "OK " : outcome === "skipped" ? "SKIP" : "RED";
  const note = leaked.length > 0 ? `LEFT ${leaked.length} FILE(S) MUTATED: ${leaked.join(", ")}` : "";
  console.log(
    `${flag}  ${name.padEnd(42)} ${String(seconds).padStart(4)}s  ${missed.length ? `missed=${missed.length}` : ""}${stale.length ? ` STALE=${stale.length}` : ""} ${note}`
  );
  for (const m of missed) console.log(`         MISSED  ${m}`);
  for (const m of stale) console.log(`         STALE   ${m}  <- the anchor is gone; this mutation applies to nothing`);
}

const red = results.filter((r) => r.outcome === "red");
const skippedSuites = results.filter((r) => r.outcome === "skipped");
const green = results.filter((r) => r.outcome === "green");
const leaky = results.filter((r) => r.leaked.length > 0);
const stalest = results.filter((r) => r.stale.length > 0);

console.log(`\n${"=".repeat(70)}`);
console.log(
  `${results.length} suites · ${green.length} green · ${skippedSuites.length} skipped · ${red.length} red`
);
if (red.length > 0) {
  console.log("\nRED:");
  for (const r of red) {
    console.log(
      `  ${r.name}  (exit ${r.code}${r.killed ? ", killed" : ""}${r.missed.length ? `, ${r.missed.length} mutation(s) not caught` : ""})`
    );
  }
}
if (skippedSuites.length > 0) {
  console.log("\nNOT RUN \u2014 these suites printed a skip line and killed nothing:");
  for (const r of skippedSuites) console.log(`  ${r.name}`);
  console.log("  They are NOT counted as green. A skipped suite is not evidence of anything.");
}
if (stalest.length > 0) {
  console.log("\nSTALE ANCHORS — these suites are broken, not the code they guard:");
  for (const r of stalest) {
    console.log(`  ${r.name}: ${r.stale.length} mutation(s) whose target no longer exists`);
    for (const m of r.stale) console.log(`    - ${m}`);
  }
  console.log("  Re-anchor them on the line as it is now, and add a mutation for whatever moved it.");
}
if (leaky.length > 0) {
  console.log("\nLEFT THE WORKING TREE MUTATED (restored by this runner):");
  for (const r of leaky) console.log(`  ${r.name}: ${r.leaked.join(", ")}`);
}

let fail = red.length;
if (allSuites.length < FLOOR || results.length < suites.length) {
  console.log(
    `\nRED: found ${allSuites.length} suites (ran ${results.length} of the ${suites.length} assigned), expected at least ${FLOOR} — the glob is reading fewer files than exist.`
  );
  fail++;
}
console.log(
  fail !== 0
    ? ""
    : skippedSuites.length === 0
      ? "\nALL MUTATION SUITES GREEN"
      : `\nNO SUITE IS RED, but ${skippedSuites.length} of ${results.length} never ran \u2014 this is not "all green".`
);
process.exit(fail === 0 ? 0 : 1);
