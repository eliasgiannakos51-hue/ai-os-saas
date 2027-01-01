#!/usr/bin/env node
/*
 * CAN research-stage.test.mjs SEE A «FACT» WITH ONE VOICE BEHIND IT?
 *
 * Run: node scripts/tests/research-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const LABELS = "src/lib/research/labels.ts";
const STAGE = "src/lib/research/stage.ts";

const MUTANTS = [
  { name: "one site is enough for a fact", file: LABELS, from: 'return said === "fact" && sites >= 2 ? "fact" : "source";', to: 'return said === "fact" ? "fact" : "source";', expect: "two pages of one site are one voice" },
  { name: "two pages of a site count as two", file: LABELS, from: "new Set(cited.map((n) => hostOf(sources[n - 1].url))).size", to: "cited.length", expect: "two pages of one site are one voice" },
  { name: "a claim with no source is called what one source says", file: LABELS, from: "if (cited.length === 0) return null;", to: "", expect: "a claim with no source is called nothing" },
  { name: "the label lines stay in the text", file: LABELS, from: "      waiting = false;\n      continue;", to: "      waiting = false;", expect: "taken out of the text" },
  { name: "the words of the change are not priced", file: STAGE, from: "+ Math.max(0, instructionChars)", to: "", expect: "the section being changed counts twice" },
];

runMutations({ name: "research-stage", gate: "scripts/tests/research-stage.test.mjs", targets: [LABELS, STAGE], mutants: MUTANTS });
