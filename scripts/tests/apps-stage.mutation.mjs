#!/usr/bin/env node
/*
 * CAN THE GATE OF APPS' SCREEN SEE ENTRIES KEPT THAT NOBODY ASKED TO KEEP, OR A STRANGER'S WORDS THAT BECOME A FORMULA?
 *
 * Run: node scripts/tests/apps-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const LOOK = "src/lib/apps/app-look.ts";
const PLAN = "src/lib/apps/app-plan.ts";
const DATA = "src/lib/apps/app-data.ts";
const SEEN = "src/lib/apps/app-public.ts";
const BOOK = "src/lib/apps/app-workbook.ts";
const HAND = "src/lib/apps/try-app.ts";
const STAGE = "src/components/app-builder/app-stage.tsx";
const FACE = "src/components/app-builder/app-face.tsx";
const ONE = "src/app/api/apps/[id]/route.ts";
const ROWS = "src/app/api/apps/[id]/records/route.ts";

const MUTANTS = [
  { name: "a look that cannot be read", file: LOOK, from: 'soft: "#7a6653"', to: 'soft: "#c9b8a6"', expect: "every ink is read on what it lies on" },
  { name: "any word is a look", file: LOOK, from: 'typeof v === "string" && Object.prototype.hasOwnProperty.call(APP_LOOKS, v)', to: 'typeof v === "string"', expect: "the plan may pick one, and only one of them" },
  { name: "strangers see it in no look", file: SEEN, from: "...(definition.look ? { look: definition.look } : {})", to: "", expect: "what strangers see is in the same look" },
  { name: "the model is not told which screen", file: PLAN, from: "...(about ? [`The person is looking", to: "...(false ? [`The person is looking", expect: "it says which screen is looked at" },
  { name: "one more screen is asked for as a change", file: PLAN, from: '...(adding ? ["They ask for ONE MORE', to: '...(false ? ["They ask for ONE MORE', expect: "one more is asked for as one more" },
  { name: "what went is not said", file: PLAN, from: ": [c.label];\n  });", to: ": [];\n  });", expect: "what it took away is said by name" },
  { name: "the oldest steps are kept and the newest lost", file: PLAN, from: "[{ definition, note: clip(note, 120), at }, ...readSteps(raw)]", to: "[...readSteps(raw), { definition, note: clip(note, 120), at }]", expect: "the last ten, newest first" },
  { name: "a trial takes anything", file: DATA, from: "      const checked = readRecord(c, values);\n      if (!checked.ok) return { ok: false, field: checked.field, reason: checked.reason };\n      rows.set", to: "      const checked = { data: values as RecordData };\n      rows.set", expect: "the checks are the real ones" },
  { name: "a stranger's words may be a formula", file: BOOK, from: 'cell, c.fields[i].type !== "number")', to: "cell, false)", expect: "what somebody typed is words" },
  { name: "entries are kept before anybody says so", file: STAGE, from: "openId && approved ? routeData(`/api/apps/${openId}/records`) : memoryData()", to: "openId ? routeData(`/api/apps/${openId}/records`) : memoryData()", expect: "nothing is kept until the person says so" },
  { name: "the hand looks for a part that is not there", file: FACE, from: 'data-app="again"', to: 'data-app="anew"', expect: "the hand finds every part it looks for" },
  { name: "a look is charged", file: ONE, from: 'return keep({ ...definition, look: body.look }, "look", 0);', to: 'return keep({ ...definition, look: body.look }, "look", 1);', expect: "a look and a step back are not" },
  { name: "what was there before is not kept", file: ONE, from: "versions: withStep(row.versions, definition, note,", to: "versions: withStep([], definition, note,", expect: "each keeps what was there before it" },
  { name: "the numbers are of everybody's rows", file: ROWS, from: '{ count: "exact", head: true }).eq("app_id", app.id).eq("user_id", user.id).eq("collection", c.key)', to: '{ count: "exact", head: true }).eq("app_id", app.id).eq("collection", c.key)', expect: "of the person's own rows" },
];

runMutations({ name: "apps-stage", gate: "scripts/tests/apps-stage.test.mjs", targets: [LOOK, PLAN, DATA, SEEN, BOOK, HAND, STAGE, FACE, ONE, ROWS], mutants: MUTANTS });
