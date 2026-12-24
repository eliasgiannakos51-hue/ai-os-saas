#!/usr/bin/env node
/*
 * CAN automations-honest.test.mjs SEE A BOX THAT DOES NOTHING REPORTED AS
 * DONE, OFFERED IN THE MENU, OR DRAWN AS READY — OR THE FAKE DOT BACK?
 * Each mutant puts one of those back.
 *
 * Run: node scripts/tests/automations-honest.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/automations-honest.test.mjs";
const RUNNER = "src/lib/automations/runner.ts";
const LIST = "src/lib/automations/not-built.ts";
const CANVAS = "src/components/automations/flow-canvas.tsx";
const SHELL = "src/components/automations/automation-shell.tsx";

const MUTANTS = [
  {
    name: "a not-built box is reported done again",
    file: RUNNER,
    from: 'steps.push(NOT_BUILT_KINDS.has(box.kind) ? { box: box.id, status: "skipped", note: "not_built" } : { box: box.id, status: "ok", note: "transform_done" });',
    to: 'steps.push(NOT_BUILT_KINDS.has(box.kind) ? { box: box.id, status: "ok", note: "transform_done" } : { box: box.id, status: "ok", note: "transform_done" });',
    expect: "a not-built box is recorded as skipped, not_built — never ok",
  },
  {
    name: "SMTP drops off the list while the runner still only passes it through",
    file: LIST,
    from: '  "smtp_send", "ftp", "ssh",',
    to: '  "ftp", "ssh",',
    expect: "every kind the runner only passes through is on the list (or real behind its switch)",
  },
  {
    name: "a real kind is put on the list",
    file: LIST,
    from: '  "code",\n',
    to: '  "code", "loop",\n',
    expect: "no listed kind has handling of its own elsewhere in the runner",
  },
  {
    name: "the canvas empties its «soon» set again",
    file: CANVAS,
    from: 'const SOON_KINDS: ReadonlySet<Box["kind"]> = NOT_BUILT_KINDS;',
    to: 'const SOON_KINDS: ReadonlySet<Box["kind"]> = new Set<Box["kind"]>([]);',
    expect: "the canvas's «soon» set IS the shared list",
  },
  {
    name: "the add menu offers the boxes that do nothing again",
    file: CANVAS,
    from: '    .map((c) => ({ ...c, kinds: c.kinds.filter((k) => !NOT_BUILT_KINDS.has(k)) }))\n',
    to: '',
    expect: "the add menu leaves the listed kinds out, and drops an empty heading",
  },
  {
    name: "the «You're editing» dot comes back",
    file: SHELL,
    from: '                {/* The "You\'re editing" collaboration dot was removed on',
    to: '                <span>You\'re editing</span>\n                {/* The "You\'re editing" collaboration dot was removed on',
    expect: "no «You're editing» dot",
  },
];

runMutations({ name: "automations-honest", gate: GATE, targets: [RUNNER, LIST, CANVAS, SHELL], mutants: MUTANTS });
