#!/usr/bin/env node
/*
 * AUTOMATIONS SAY WHAT THEY DO (2026-12-24).
 *
 * The automation editor offered about thirty box kinds that the runner
 * passes the text straight through — an SMTP box that sends nothing, an
 * SSH box that connects nowhere — and reported each such step as done,
 * while the canvas drew them as ready under the comment "No SOON badges —
 * all nodes are presented as production-ready". It also drew a "You're
 * editing" dot that was always on with nobody else there, three node
 * tabs with no click handler, and its own chrome in English on every
 * screen.
 *
 * This holds lib/automations/not-built.ts against the runner BOTH ways:
 * every listed kind really has no handling of its own, and every kind the
 * runner only passes through is listed (or is real behind its switch).
 * Then the runner's two outcomes, the canvas's menu and mark, and the
 * English that was removed.
 *
 * Run: node scripts/tests/automations-honest.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`);
  }
}
const read = (p) => readFileSync(p, "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

const { NOT_BUILT_KINDS } = await loadTs("src/lib/automations/not-built.ts");
const { REAL_TRANSFORM_KINDS } = await loadTs("src/lib/automations/transforms.ts");
const { STEP_NOTES } = await loadTs("src/lib/automations/run-steps.ts");
const runner = code(read("src/lib/automations/runner.ts"));

console.log("== 1. the list against the runner, both ways ==");
const mentions = (k) => (runner.match(new RegExp(`kind === "${k}"`, "g")) ?? []).length;
// The pass-through block: the one `if (... box.kind === ...)` whose body
// pushes NOT_BUILT_KINDS' outcome. Its kinds are the population.
const block = /if \(((?:box\.kind === "[a-z_]+"\s*\|\|\s*)+box\.kind === "[a-z_]+")\) \{\s*steps\.push\(NOT_BUILT_KINDS\.has\(box\.kind\)/.exec(runner);
check("the runner has one pass-through block, and it reads the list", Boolean(block));
const passThrough = block ? [...block[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]) : [];
check(`it names ${passThrough.length} kinds`, passThrough.length >= 20, passThrough.join(" "));
const unlisted = passThrough.filter((k) => !NOT_BUILT_KINDS.has(k) && !REAL_TRANSFORM_KINDS.has(k) && k !== "switch");
check("every kind the runner only passes through is on the list (or real behind its switch)", unlisted.length === 0, unlisted.join(", "));
const realButListed = [...NOT_BUILT_KINDS].filter((k) => k !== "code" && mentions(k) > 1);
check("no listed kind has handling of its own elsewhere in the runner", realButListed.length === 0, realButListed.map((k) => `${k}:${mentions(k)}`).join(", "));
check("switch, limit, sort, remove_duplicates and set are NOT listed (real behind automation-real-logic)",
  ["switch", "limit", "sort", "remove_duplicates", "set"].every((k) => !NOT_BUILT_KINDS.has(k)));
check("code is listed: nothing here runs a person's code", NOT_BUILT_KINDS.has("code"));

console.log("\n== 2. what a run records for them ==");
check("not_built is a step note the history reads", STEP_NOTES.includes("not_built"));
check("a not-built box is recorded as skipped, not_built — never ok",
  /steps\.push\(NOT_BUILT_KINDS\.has\(box\.kind\) \? \{ box: box\.id, status: "skipped", note: "not_built" \}/.test(runner));
check("the code box too", /if \(box\.kind === "code"\) \{\s*steps\.push\(\{ box: box\.id, status: "skipped", note: "not_built" \}\);/.test(runner));
check("no step anywhere still claims ai_done for code", !/kind === "code"[\s\S]{0,200}note: "ai_done"/.test(runner));

console.log("\n== 3. the canvas ==");
const canvas = code(read("src/components/automations/flow-canvas.tsx"));
check("the canvas's «soon» set IS the shared list", /const SOON_KINDS: ReadonlySet<Box\["kind"\]> = NOT_BUILT_KINDS;/.test(canvas));
check("the add menu leaves the listed kinds out, and drops an empty heading",
  /\.map\(\(c\) => \(\{ \.\.\.c, kinds: c\.kinds\.filter\(\(k\) => !NOT_BUILT_KINDS\.has\(k\)\) \}\)\)\s*\.filter\(\(c\) => c\.kinds\.length > 0\)/.test(canvas));
check("a listed box already in a flow carries the mark", /\{isSoon && \(\s*<span data-testid="node-soon"/.test(canvas));
check("a not-built step's chip says so", /else if \(notBuilt\) bits\.push\(t\("notes\.not_built"\)\)/.test(canvas));

console.log("\n== 4. what was decoration, and the English ==");
const shell = code(read("src/components/automations/automation-shell.tsx"));
check("no «You're editing» dot", !/You're editing/.test(shell));
check("no Settings / Output / Docs tabs without a handler", !/\["Settings", "Output", "Docs"\]/.test(shell));
check("the test button says it tests the whole flow", /t\("canvas\.testWhole"\)/.test(shell) && !/Test this node/.test(shell));
const boxes = code(read("src/components/automations/flow-boxes.tsx"));
const english = [
  [shell, ["Total Runs", "Success Rate", "Avg Duration", "Execution History", "Executing…", "Running…", "📌 Pinned", "⏸ Disabled", "Add tag:", "+ tag</button>", '"Editor" : "Executions"', "data from previous step"]],
  [canvas, ['label: "Triggers"', 'label: "Edit"', 'label: "Delete"', '"Pin Data"', 'bits.push("skipped")', '"item" : "items"', 'node{boxes.length']],
  [boxes, ['"Error handler configured"', '"Loop started"', '"Route 0"', '"Fallback"']],
];
const left = english.flatMap(([src, words]) => words.filter((w) => src.includes(w)));
check("the chrome that was English on every screen is gone from the code", left.length === 0, left.join(" | "));
const el = JSON.parse(read("messages/el.json")).dashboard.automations;
check("...and is in the Greek file", ["tabEditor", "statTotal", "testWhole", "soon", "boxCount"].every((k) => typeof el.canvas?.[k] === "string") && typeof el.notes?.not_built === "string");
check("above the canvas, each connection the flow still needs, with the press that connects it (the routes' own rule)",
  /\{connectionsNeeded\(shown\.boxes\)\.filter\(\(need\) => !connected\[need\]\)\.map\(\(need\) => \(\s*<p key=\{need\} data-testid="flow-needs"/.test(shell) && /<Link href=\{CONNECT_AT\[need\]/.test(shell));
check("the average duration divides by the runs it adds up", /const avgMs = timed\.reduce\([\s\S]{0,140}\/ \(timed\.length \|\| 1\);/.test(shell));

console.log(`\n${failed ? "FAILURES" : "ALL PASS"}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
