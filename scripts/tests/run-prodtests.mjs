#!/usr/bin/env node
/*
 * EVERY PRODTEST, AND EVERY RED ONE NAMED (2026-12-24).
 *
 * `npm run test:prod` used to be a shell loop with `|| exit 1`. Twice that
 * hid most of the set behind one file: from 2026-10-10 (issue #280) the
 * nightly died at the 11th of 74 files, and in December it died at the
 * first, 3d-tool.prodtest.mjs, every night from at least 2026-12-13 to
 * 2026-12-23, so the files after it were never started. Here a red file
 * is recorded and the run goes on; the summary names each red file and
 * the exit code is 1 if any was red.
 *
 * PRODTEST_SHARD=k/n runs every n-th file starting with the k-th, so the
 * nightly job in .github/workflows/verify.yml can run the set as parallel
 * shards: each file runs its own `next build` (about 77 s on a runner,
 * measured 2026-12-23) and the whole set in one job no longer fits the
 * job's time limit.
 *
 * Run: node scripts/tests/run-prodtests.mjs
 *      PRODTEST_SHARD=2/5 node scripts/tests/run-prodtests.mjs
 */
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const DIR = "scripts/tests";
const all = readdirSync(DIR).filter((f) => f.endsWith(".prodtest.mjs")).sort();

// A floor, like every runner here: an empty glob satisfies "none failed".
// 112 files on 2026-12-24 (`ls scripts/tests/*.prodtest.mjs | wc -l`).
const FLOOR = 105;
if (all.length < FLOOR) {
  console.error(`RED: found ${all.length} prodtests, expected at least ${FLOOR} — the glob is reading fewer files than exist.`);
  process.exit(1);
}

const m = /^(\d+)\/(\d+)$/.exec(process.env.PRODTEST_SHARD ?? "");
const shard = m ? { k: Number(m[1]), n: Number(m[2]) } : null;
if (process.env.PRODTEST_SHARD && (!shard || shard.k < 1 || shard.k > shard.n)) {
  console.error(`PRODTEST_SHARD must look like 2/5, got "${process.env.PRODTEST_SHARD}"`);
  process.exit(1);
}
const mine = shard ? all.filter((_, i) => i % shard.n === shard.k - 1) : all;
console.log(shard ? `Running ${mine.length} of ${all.length} prodtests (shard ${shard.k}/${shard.n})` : `Running ${all.length} prodtests`);

const red = [];
for (const file of mine) {
  console.log(`--- ${path.join(DIR, file)}`);
  const started = Date.now();
  const run = spawnSync(process.execPath, [path.join(DIR, file)], { stdio: "inherit" });
  const seconds = Math.round((Date.now() - started) / 1000);
  if (run.status !== 0) {
    red.push(file);
    console.log(`RED ${file} (${seconds} s, exit ${run.status ?? run.signal})`);
  } else {
    console.log(`OK ${file} (${seconds} s)`);
  }
}

console.log(`\n${mine.length - red.length} of ${mine.length} green`);
if (red.length) {
  console.log("RED:");
  for (const f of red) console.log(`  ${f}`);
}
process.exit(red.length ? 1 : 0);
