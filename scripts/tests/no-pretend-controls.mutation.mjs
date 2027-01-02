#!/usr/bin/env node
/*
 * A SCREEN THAT PRETENDS, PUT BACK ON PURPOSE (scripts/tests/no-pretend-controls.test.mjs).
 *
 * Run: node scripts/tests/no-pretend-controls.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const AUTO = "src/components/automations/automation-shell.tsx", MEETING = "src/components/meetings/meeting-stage.tsx", ANALYZE = "src/components/analyze/analyze-shell.tsx";

const MUTANTS = [
  { name: "a box to tick that writes nothing down", file: AUTO, from: '                <p className="text-[13px] text-muted">{t("notify.weTell")}', to: '                <input type="checkbox" onChange={() => { /* to be saved some day */ }} />\n                <p className="text-[13px] text-muted">{t("notify.weTell")}', expect: "no handler is empty" },
  { name: "a stop that stops nothing", file: MEETING, from: "        onLengthChange={setLength}\n", to: "        onLengthChange={setLength}\n        onStop={() => {}}\n", expect: "no handler is empty" },
  { name: "a form drawn where only the check can see it", file: AUTO, from: '              <section aria-labelledby="flow-settings-title"', to: '              {/* kept for the gate */}\n              <div hidden></div>\n              <section aria-labelledby="flow-settings-title"', expect: "nothing is drawn in a hidden box for the sake of a check" },
  { name: "an exception that is not there any more", file: ANALYZE, from: "onOpen={() => {}} />", to: "onOpen={(c) => setOpenPage({ turnId: turn.id, citation: c })} />", expect: "...and every exception is still there" },
];

runMutations({ name: "no-pretend-controls", gate: "scripts/tests/no-pretend-controls.test.mjs", targets: [AUTO, MEETING, ANALYZE], mutants: MUTANTS });
