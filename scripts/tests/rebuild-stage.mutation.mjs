#!/usr/bin/env node
/*
 * CAN THE GATE OF REBUILD'S SCREEN SEE AN APP CALLED TRIED THAT WAS NOT, OR A FUNCTION CALLED MADE THAT IS NOT THERE?
 *
 * Run: node scripts/tests/rebuild-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const PHASES = "src/lib/rebuild/functions.ts";
const TRIAL = "src/lib/rebuild/try-out.ts";
const PLAN = "src/lib/rebuild/rebuild-plan.ts";
const LABELS = "src/lib/rebuild/rebuild-features.ts";
const SEAL = "src/lib/rebuild/rebuild-html.ts";
const FRAME = "src/components/rebuild/use-try-out.ts";
const ONE = "src/app/api/rebuild/[id]/route.ts";
const ALL = "src/app/api/rebuild/route.ts";

const MUTANTS = [
  { name: "everything is in the first phase", file: PHASES, from: "++ticked <= IN_PHASE_ONE ? 1 : 2", to: "++ticked <= 99 ? 1 : 2", expect: "the first four that were ticked now" },
  { name: "what was not ticked is made anyway", file: PHASES, from: "phase: !f.on ? 0 :", to: "phase:", expect: "the rest later" },
  { name: "what is made is asked for again", file: PHASES, from: "f.phase === phase && !f.done ? [i] : []", to: "f.phase === phase ? [i] : []", expect: "what is not made of it yet" },
  { name: "going back leaves what was added", file: PHASES, from: "notes.slice(0, chosen).some((n) => added(n, f.label)) ? { ...f, done: false } : f", to: "f", expect: "an earlier version has not what was added after it" },
  { name: "going forward does not bring it back", file: PHASES, from: "notes.slice(chosen).some((n) => added(n, f.label)) ? { ...f, done: true } : ", to: "", expect: "going forward brings it back" },
  { name: "the plan forgets them", file: PLAN, from: "return functions.length > 0 ? { ...parsed.plan, functions } : parsed.plan;", to: "return parsed.plan;", expect: "read back with its functions" },
  { name: "a note goes to the label beside it", file: LABELS, from: "said[at]", to: "said[features.length - 1]", expect: "each note stays with its own label" },
  { name: "an app that hangs is called ready", file: TRIAL, from: "hung: true, ok: false", to: "hung: true, ok: true", expect: "a hang is trouble" },
  { name: "errors are not trouble", file: TRIAL, from: "ok: report.errors.length === 0 && !report.blank", to: "ok: !report.blank", expect: "an error is trouble" },
  { name: "any page can say that it was tried", file: TRIAL, from: " || r.token !== token", to: "", expect: "only this trial's own answer counts" },
  { name: "the hand stands before the seal", file: SEAL, from: 'content="${APP_CSP}">${before}`', to: 'content="${APP_CSP}">`.replace(/^/, before)', expect: "the seal comes first" },
  { name: "it is tried outside its seal", file: FRAME, from: 'frame.setAttribute("sandbox", APP_SANDBOX);', to: "", expect: "tried where it is always run" },
  { name: "the browser says what is added", file: ONE, from: "addWords(plan.functions ?? [], adding)", to: "instruction", expect: "written from the plan on the server" },
  { name: "the browser says what is made", file: ALL, from: ".map((f) => ({ ...f, done: false }))", to: "", expect: "nothing says that it is made before it is" },
];

runMutations({ name: "rebuild-stage", gate: "scripts/tests/rebuild-stage.test.mjs", targets: [PHASES, TRIAL, PLAN, LABELS, SEAL, FRAME, ONE, ALL], mutants: MUTANTS });
