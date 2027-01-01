#!/usr/bin/env node
/*
 * CAN coding-stage.test.mjs SEE A CHANGE NOBODY ASKED FOR, AND A TEST THAT NEVER RAN CALLED PASSED?
 *
 * Run: node scripts/tests/coding-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const PROJECT = "src/lib/coding/project.ts";
const STAGE = "src/lib/coding/stage.ts";
const RUN = "src/lib/coding/run-tests.ts";
const HUNKS = "src/lib/coding/hunks.ts";

const MUTANTS = [
  { name: "a piece that is there twice changes the first", file: PROJECT, from: '  if (content.indexOf(needle, at + 1) >= 0) return { ok: false, why: "ambiguous" };\n', to: "", expect: "a piece that is there twice is refused" },
  { name: "half of a change is written", file: PROJECT, from: "if (why) { no(why); continue; }", to: "if (why) { no(why); }", expect: "a file is changed whole or not at all" },
  { name: "a key goes into the code", file: PROJECT, from: 'if (looksLikeSecret(content) && !looksLikeSecret(before ?? "")) { no("secret"); continue; }', to: "", expect: "a change that writes one is refused" },
  { name: "a path may climb out", file: PROJECT, from: ' && part !== "." && part !== ".."', to: "", expect: "a path that leaves the project is refused" },
  { name: "a rejected change goes back to the start and loses what was accepted", file: STAGE, from: 'const back = stateOf(f) === "waiting" ? f.kept : f.start;', to: "const back = f.start;", expect: "a later change rejected goes back to what was accepted" },
  { name: "discard keeps what was accepted", file: STAGE, from: "{ ...f, kept: f.start, now: f.start, note: \"\" }", to: "{ ...f, now: f.kept ?? f.start, note: \"\" }", expect: "discard is everything as it came" },
  { name: "a package that is missing counts as a pass", file: RUN, from: "if(!p)throw needs(spec);", to: "if(!p)return new Proxy({},{get:function(){return function(){}}});", expect: "a package it does not have is named" },
  { name: "a file with no test in it is passed over", file: RUN, from: 'R.broken.push({file:path,needs:null,message:"there is no test in it"});', to: "", expect: "a file with no test in it is said" },
  { name: "the frame may ask the network", file: RUN, from: "default-src 'none'; script-src", to: "default-src 'none'; connect-src *; script-src", expect: "the frame has no way out" },
  { name: "one changed line makes the whole file red and green", file: HUNKS, from: "while (head < a.length && head < b.length && a[head] === b[head]) head++;", to: "", expect: "one line in three thousand is one line" },
];

runMutations({ name: "coding-stage", gate: "scripts/tests/coding-stage.test.mjs", targets: [PROJECT, STAGE, RUN, HUNKS], mutants: MUTANTS });
