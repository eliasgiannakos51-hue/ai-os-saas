#!/usr/bin/env node
/*
 * A CONTROL THAT IS DRAWN DOES SOMETHING (2027-01-02).
 *
 * Run: node scripts/tests/no-pretend-controls.test.mjs
 *
 * For five weeks an automation had three boxes to tick, «Email μετά κάθε εκτέλεση», «μόνο αν αποτύχει», «Telegram», and each of them ran an
 * empty function with a note to write it some day. Somebody ticked one and waited for an email. In the same file the forms that did work
 * stood in a hidden box, with a comment that they were kept for the checks: so the checks stayed green and no person could reach them.
 *
 * Two things are asked of every screen of src: no handler with nothing in it, and nothing drawn for the sake of a check.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const files = (dir) => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(f) ? [p] : []; });
const screens = files("src").map((file) => ({ file, text: readFileSync(file, "utf8") }));

/** `onClick={() => {}}`, with or without a comment in it, and the same with a name for what it is given. */
const EMPTY = /\bon[A-Z][A-Za-z]*=\{\s*(?:async\s*)?\(?[\w\s,:{}]*\)?\s*=>\s*\{\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*\}\s*\}/g;
/** A handler that is handed to a part that will never call it, each with its reason. */
const TO_A_PART = {
  "src/components/analyze/analyze-shell.tsx": { count: 1, why: "CitedPages is given no citations there, only the pages that could not be read, so there is nothing in it to open" },
};
const found = screens.map(({ file, text }) => ({ file, n: (text.match(EMPTY) ?? []).length })).filter((x) => x.n > 0);
ok(`the screens were read (${screens.length})`, screens.length > 400);
ok("no handler is empty: a button that is pressed and a box that is ticked do something", found.every((x) => TO_A_PART[x.file]?.count === x.n), JSON.stringify(found.filter((x) => TO_A_PART[x.file]?.count !== x.n)));
ok("...and every exception is still there", Object.keys(TO_A_PART).every((f) => found.some((x) => x.file === f)), JSON.stringify(Object.keys(TO_A_PART).filter((f) => !found.some((x) => x.file === f))));
ok("the scan sees one when there is one", ["onChange={() => { /* TODO: save */ }}", "onClick={() => {}}", "onSelect={(v) => { }}", "onClick={async () => {\n // later\n }}"].every((s) => new RegExp(EMPTY.source).test(s)) && !new RegExp(EMPTY.source).test("onClick={() => { go(); }}"));
const forTheGate = screens.filter(({ text }) => /\b(?:kept|hidden|here|only|required)\b[^\n]{0,40}\bfor (?:the )?(?:gates?|checks?|tests?)\b|gate-required|gate regex/i.test(text.replace(/(?:^|\n)\s*\*[^\n]*/g, "")) && /<div hidden>/.test(text));
ok("nothing is drawn in a hidden box for the sake of a check", forTheGate.length === 0, forTheGate.map((x) => x.file).join(", "));

process.exit(end() > 0 ? 1 : 0);
