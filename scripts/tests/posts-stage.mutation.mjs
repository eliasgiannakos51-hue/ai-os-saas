#!/usr/bin/env node
/*
 * CAN posts-stage.test.mjs SEE A POST THAT GOES OUT WITHOUT BEING APPROVED AS
 * IT READS NOW?
 *
 * Run: node scripts/tests/posts-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const PLAN = "src/lib/posts/plan.ts";

const MUTANTS = [
  { name: "a changed word keeps the approval", file: PLAN, from: "(postClipboardText(next) !== postClipboardText(before) || next.at !== before.at)", to: "next.at !== before.at", expect: "one word changed takes the approval away" },
  { name: "a changed hour keeps the approval", file: PLAN, from: "(postClipboardText(next) !== postClipboardText(before) || next.at !== before.at)", to: "postClipboardText(next) !== postClipboardText(before)", expect: "another hour takes it away" },
  { name: "an hour that has passed is approved", file: PLAN, from: "next.at && Date.parse(next.at) > now.getTime()", to: "next.at", expect: "an hour that has passed cannot be approved" },
  { name: "what was not approved is in the calendar", file: PLAN, from: "if (!p.at || !p.approvedAt) continue;", to: "if (!p.at) continue;", expect: "only what was approved is in it" },
  { name: "swapped hours keep both approvals", file: PLAN, from: "p.platform === a ? unapproved({ ...p, at: second })", to: "p.platform === a ? ({ ...p, at: second })", expect: "...and both must be approved again" },
  { name: "the hashtags are not counted in the length", file: PLAN, from: "const room = spec.maxChars - (hashtags.length > 0 ? hashtags.join(\" \").length + 2 : 0);", to: "const room = spec.maxChars;", expect: "X: words and hashtags together" },
];

runMutations({ name: "posts-stage", gate: "scripts/tests/posts-stage.test.mjs", targets: [PLAN], mutants: MUTANTS });
