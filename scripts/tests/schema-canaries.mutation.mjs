#!/usr/bin/env node
/*
 * CAN schema-canaries.test.mjs SEE THE PROBE START LYING AGAIN?
 *
 * This probe has been wrong in production twice, in the same direction
 * both times: it named six functions as missing while all six were
 * working. The first version called each function with no arguments and
 * read "could not find the function ... in the schema cache" as absence —
 * the words PostgREST also uses for a present function called wrongly.
 * The second kept the call and tried to separate the two by the `hint`;
 * production went on listing the same six with the schema cache already
 * reloaded and ⌘K visibly returning rows.
 *
 * The cost of that is not noise. The four columns that were genuinely
 * missing on 2026-09-04 — three cancel_requested_at and
 * user_websites.generation_notes, the second of which was failing every
 * website generation at its final save — arrived in the middle of six
 * false ones and were found by hand.
 *
 * So each mutation below is one way back to that: guessing instead of
 * asking, treating "could not ask" as "missing", counting canaries that
 * were skipped, or calling a function to find out whether it exists.
 *
 * Run: node scripts/tests/schema-canaries.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/schema-canaries.test.mjs";
const ROUTE = "src/app/api/health/route.ts";
const CANARIES = "src/lib/health/schema-canaries.ts";
const canaryOf = (table, migration) => `  {\n    kind: "table",\n    table: "${table}",\n    migration: "${migration}",\n`;
/** The newest migration whose one canary is a table. On one line and by itself, because lib/mutant-list.mjs evaluates a suite's one-line constants to read its anchors. */
const NEWEST = ((src) => [...src.matchAll(/ {2}\{\n {4}kind: "table",\n {4}table: "(\w+)",\n {4}migration: "([^"]+)",\n/g)].map((m) => ({ table: m[1], migration: m[2] })).filter((c) => src.split(`migration: "${c.migration}"`).length === 2).sort((a, b) => a.migration.localeCompare(b.migration)).at(-1))(process.getBuiltinModule("node:fs").readFileSync(CANARIES, "utf8"));
const TARGETS = [GATE, ROUTE, CANARIES];

const MUTANTS = [
  {
    // 1. "COULD NOT ASK" BECOMES "MISSING" — the exact production defect,
    // rebuilt on the new shape: an unavailable root would name every
    // function canary.
    name: "an unreachable API root reports every function as missing",
    file: ROUTE,
    from: "            if (!apiFunctions) return;\n            if (!apiFunctions.has(c.fn as string)) {",
    to: "            if (!apiFunctions?.has(c.fn as string)) {",
    expect: "a canary is missing only when the list came back and does not name it",
  },
  {
    // 2. A NON-OK ROOT IS READ AS AN ANSWER. A 500 from the API would be
    // parsed as though it were the document.
    name: "a failed request for the function list is parsed anyway",
    file: ROUTE,
    from: "    if (!res.ok) return null;",
    to: "    if (!res.ok && res.status === 599) return null;",
    expect: "an unreachable or non-OK root is 'could not ask', not 'missing'",
  },
  {
    // 3. AN EMPTY DOCUMENT IS TREATED AS "NO FUNCTIONS EXIST" — which
    // names every canary, from a document that was simply the wrong one.
    name: "a document naming no functions is treated as a database with none",
    file: ROUTE,
    from: "    return names.size > 0 ? names : null;",
    to: "    return names;",
    expect: "...and so is a document that names no functions at all",
  },
  {
    // 4. THE SWEEP STOPS SAYING WHICH HAPPENED, so a reader cannot tell a
    // clean sweep from one that skipped the functions.
    name: "the sweep always claims the functions were listed",
    file: ROUTE,
    from: '      functions: functionsListed ? "listed" : "unchecked",',
    to: '      functions: "listed",',
    expect: "the sweep reports which of the two happened",
  },
  {
    // 5. THE COUNT INCLUDES CANARIES THAT WERE SKIPPED — "checked: 16" for
    // a sweep that looked at six.
    name: "skipped function canaries are counted as checked",
    file: ROUTE,
    from: "      checked: functionsListed ? SCHEMA_CANARIES.length : SCHEMA_CANARIES.length - functionCanaries,",
    to: "      checked: SCHEMA_CANARIES.length,",
    expect: "...and counts only what it actually looked at",
  },
  {
    // 6. THE FUNCTION IS CALLED TO SEE IF IT IS THERE. settle_reservation
    // is not something to poke; and this is where both earlier versions
    // started.
    name: "the probe goes back to calling each function to see if it exists",
    file: ROUTE,
    from: "            if (!apiFunctions) return;",
    to: "            if (!apiFunctions) { await admin.rpc(c.fn as string, {}); return; }",
    expect: "no canary function is called to find out whether it exists",
  },
  {
    // 7. THE GATE ITSELF STOPS READING THE ROUTE — every check above then
    // tests an empty string, which is how a gate goes quietly green.
    name: "the gate reads a file that is not the route",
    file: GATE,
    from: 'const route = stripComments(readFileSync("src/app/api/health/route.ts", "utf8"));',
    to: 'const route = stripComments(readFileSync("package.json", "utf8"));',
    expect: "the function list comes from the API's own root document",
  },
  {
    // 8. THE DEFECT OF 2026-09-11, PUT BACK. Three migrations landed in
    // the window with no canary and three screens went dark while
    // /api/health reported schema ok, missing: []. Section 3 is the
    // direction that was missing; this proves it is load-bearing.
    //
    // THE MUTATION IS A DELETION, and it used to be a re-pointing — the
    // `projects` canary aimed at the baseline migration instead. That
    // version went red, so it counted as caught, but on the WRONG LINE:
    // a canary naming a migration that does not define its object trips
    // the consistency clause in section 1 first, and section 3 was never
    // reached. It was a mutant for one check wearing the name of
    // another. A migration losing its canary is a DELETED entry, which
    // is also how it really happened.
    //
    // RE-ANCHORED 2026-10-05: three security migrations pushed the posts
    // and projects files out of the newest-12 window, so the deleted
    // canary is now the meetings one, the newest file with a table.
    // RE-ANCHORED 2026-10-07: the Image tool's migration (package 19)
    // pushed meetings out in turn. The canary taken away is now the
    // generated_images one, the newest file of all; still a deletion.
    // THE NEWEST ONE THERE IS, found and not named (NEWEST above): a name written here
    // left the window of the newest twelve six times, and each time the mutant was missed.
    name: "a migration in the window loses its canary — the state all three new screens were in",
    file: CANARIES,
    from: canaryOf(NEWEST.table, NEWEST.migration),
    to: canaryOf(NEWEST.table, "20261208000000_iowork_chats.sql"),
    expect: NEWEST.migration,
  },
  {
    // 8b. AND THE CLAUSE THE OLD MUTANT WAS ACTUALLY DRIVING, kept —
    // because it is a real defect of its own. A canary pointed at a
    // migration that does not define its object is a canary that will
    // never fire for the file it claims to watch.
    name: "a canary names a migration that does not define the object",
    file: CANARIES,
    from: '    migration: "20261001000000_projects.sql",',
    to: '    migration: "20260803000000_baseline_schema.sql",',
    expect: "defines function prune_orphan_project_links",
  },
  {
    // 9. The excuse used as a shortcut. NOT_PROBEABLE exists for files
    // that add nothing a probe can see; pointed at a file that DOES add
    // something, it is a way to make section 3 green by declaring the
    // question uninteresting.
    // The newest one again:
    // an excuse for a file outside the window is red on the window clause.
    name: "a migration that really does add a table is excused as unprobeable",
    file: GATE,
    from: 'const NOT_PROBEABLE = {',
    to: `const NOT_PROBEABLE = {\n  "${NEWEST.migration}": "excused by a mutation, with a reason long enough to clear the length check",`,
    expect: "it really adds nothing canaried",
  },
  {
    // 10. And the same list going stale the other way: an excuse for a
    // file that has since slid out of the window, left behind to be
    // read as coverage.
    name: "an exemption outlives the window it was written for",
    file: GATE,
    from: 'const NOT_PROBEABLE = {',
    to: 'const NOT_PROBEABLE = {\n  "20260803000000_baseline_schema.sql": "a stale excuse for a file that left the window long ago, long enough to clear the length check",',
    expect: "is still in the window",
  },
];

runMutations({ name: "schema-canaries", gate: GATE, targets: TARGETS, mutants: MUTANTS });
