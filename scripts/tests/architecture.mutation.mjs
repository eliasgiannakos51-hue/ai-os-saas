#!/usr/bin/env node
/*
 * THE GUIDE, MADE WRONG ON PURPOSE (scripts/tests/architecture.test.mjs).
 *
 * Run: node scripts/tests/architecture.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GUIDE = "docs/ARCHITECTURE.md", CRONS = "vercel.json", ENV = "src/lib/env-check.ts";

const MUTANTS = [
  { name: "a system is left out of the guide", file: GUIDE, from: "`client-link`, `reports`", to: "`reports`", expect: "every folder of src/lib has its line" },
  { name: "a folder that is gone is still named", file: GUIDE, from: "| Μοντέλα | `ai`, `evals` |", to: "| Μοντέλα | `ai`, `evals`, `oracle` |", expect: "no folder is named that is not there" },
  { name: "a job runs and the guide does not know it", file: GUIDE, from: "| `/api/cron/footage` |", to: "| `/api/cron/nothing` |", expect: "every job that runs by itself is in the table" },
  { name: "a job is taken off the schedule and the guide still has it", file: CRONS, from: '"path": "/api/cron/nav-retention"', to: '"path": "/api/cron/morning"', expect: "no job is in the table that does not run" },
  { name: "the code asks for a new key and the guide is silent", file: ENV, from: 'name: "DEEPGRAM_API_KEY"', to: 'name: "NEW_PROVIDER_KEY"', expect: "every variable that the code asks for is named" },
  { name: "a value is written beside its name", file: GUIDE, from: "`BETA_INVITE_CODE` ", to: "`BETA_INVITE_CODE=letmein` ", expect: "no value stands beside a variable" },
  { name: "a path that leads nowhere", file: GUIDE, from: "`src/lib/rate-limit.ts`", to: "`src/lib/" + "no-such-file.ts`", expect: "every path in it exists" },
];

runMutations({ name: "architecture", gate: "scripts/tests/architecture.test.mjs", targets: [GUIDE, CRONS, ENV], mutants: MUTANTS });
