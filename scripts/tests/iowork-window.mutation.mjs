#!/usr/bin/env node
/*
 * CAN THE GATE OF THE DESKTOP WINDOW SEE WORDS THAT RUN WITHOUT A PRESS, OR A FILE'S NAME THAT GIVES ORDERS?
 *
 * Run: node scripts/tests/iowork-window.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const PLAN = "src/lib/pilot/ai-plan.ts";
const ASK = "src/app/api/iowork/device/ask/route.ts";
const AGENT = "apps/iowork/agent/src/agent.rs";
const MAIN = "apps/iowork/desktop/src-tauri/src/main.rs";
const UI = "apps/iowork/desktop/ui/app.js";
const HTML = "apps/iowork/desktop/ui/index.html";

const MUTANTS = [
  { name: "a file's name may carry lines of its own", file: PLAN, from: 'n.replace(/[\\r\\n\\t]+/g, " ").trim()', to: "n.trim()", expect: "short, one line each, and bounded" },
  { name: "the names go in without a fence", file: PLAN, from: "${UNTRUSTED_OPEN}\\n${files.join(\"\\n\")}\\n${UNTRUSTED_CLOSE}", to: "${files.join(\"\\n\")}", expect: "fenced as data" },
  { name: "the plan does not say that it needs a press", file: ASK, from: "args: { ...plan.command.args, press: true }", to: "args: plan.command.args", expect: "says that it needs a press" },
  { name: "it is stored for another account", file: ASK, from: "user_id: device.user_id, device_id: device.id, kind", to: "user_id: user.id, device_id: device.id, kind", expect: "this device's and this account's" },
  { name: "the switch is not asked", file: ASK, from: '!(await isFeatureOn("iowork-tool", user))', to: "false", expect: "then its account and its switch" },
  { name: "trust approves what nobody said yes to", file: AGENT, from: "w.id == id && !w.press && ", to: "w.id == id && ", expect: "trust does not reach it" },
  { name: "trust gives it a folder", file: MAIN, from: "w.id == id && !w.press && w.needs_folders()", to: "w.id == id && w.needs_folders()", expect: "nor a folder it asks for" },
  { name: "the computer sends more names than are read", file: MAIN, from: "const MOST_NAMES: usize = 600;", to: "const MOST_NAMES: usize = 6000;", expect: "as many as IONEXA reads" },
  { name: "a press with no command behind it", file: MAIN, from: "ask, folder_counts, undo_here,", to: "ask, folder_counts,", expect: "every press has its command" },
  { name: "an answer is drawn as markup", file: UI, from: "if (text !== undefined) el.textContent = text;", to: "if (text !== undefined) el.innerHTML = text;", expect: "never markup" },
  { name: "a word is missing in one language", file: UI, from: 'undo: "Undo", undone: "Undone",', to: 'undo: "Undo",', expect: "the same words in both languages" },
  { name: "the page asks for a word that is not there", file: HTML, from: 'data-t="fieldNote"', to: 'data-t="fieldHint"', expect: "every word the page asks for exists" },
];

runMutations({ name: "iowork-window", gate: "scripts/tests/iowork-window.test.mjs", targets: [PLAN, ASK, AGENT, MAIN, UI, HTML], mutants: MUTANTS });
