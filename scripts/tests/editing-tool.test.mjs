// Editing — "18. EDITING: ΛΕΙΤΟΥΡΓΙΚΟ, ΜΕ ΜΗΧΑΝΗ REMOTION" (owner,
// 2026-10-30), Κομμάτι 2 ONLY.
//
// The owner's own stop-gate sits right after this piece: "ΜΟΝΟ ΕΔΩ:
// στιγμιότυπο και σταματάς μέχρι να γράψω «εγκρίνω»." So this file holds
// the screen ONLY — a tools rail (Zoom, Graphics), both inert — behind the
// new "editing-tool" switch, independent of all-tools.ts's own `ready`
// flag (which stays false until every piece of the directive passes, the
// same rule Apps' own screen-only piece followed).
//
// Run: node scripts/tests/editing-tool.test.mjs
import { readFileSync } from "node:fs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? "\n        " + detail : ""}`);
  }
}

const shell = readFileSync("src/components/editing/editing-shell.tsx", "utf8");
const page = readFileSync("src/app/dashboard/editing/page.tsx", "utf8");
const flags = readFileSync("src/lib/flags/flags.ts", "utf8");
const allTools = readFileSync("src/lib/nav/all-tools.ts", "utf8");
const en = JSON.parse(readFileSync("messages/en.json", "utf8"));
const ed = en.dashboard.editing;

console.log("== 1. the switch — a new one, independent of `ready` ==");
check("'editing-tool' is declared in FLAGS", /"editing-tool":/.test(flags));
check("the page reads it, not `ready`", /isFeatureOn\("editing-tool", user\)/.test(page));
check("anyone it is not open to gets the Coming Soon screen", /isFeatureOn\("editing-tool", user\)\)\)\s*\{\s*return \(\s*<div[\s\S]{0,200}<ComingSoonShell/.test(page));
check("the real shell is behind that same check, not a separate one", /<EditingShell cineAuto=\{cineAuto\}[^/]*\/>/.test(page) && (page.match(/isFeatureOn\("editing-tool", user\)/g) ?? []).length === 1);
// Ready since 2026-12-19 (clips on the device work), live only for whoever "editing-tool" is open to.
check("all-tools.ts: editing is ready and follows its switch", /name: "editing", group: "make", href: "\/dashboard\/editing", ready: true, switch: "editing-tool"/.test(allTools));
check("...and its waitingFor text no longer promises the old ffmpeg decision", !/waitingFor:[\s\S]{0,300}ffmpeg/.test(allTools.match(/name: "editing"[\s\S]{0,400}\},/)?.[0] ?? ""));

console.log("\n== 2. the tools rail: Zoom and Graphics, chrome only ==");
check("the rail is there", /data-testid="editing-tools-rail"/.test(shell));
check("Zoom is inert — disabled, no route behind it", /disabled data-testid="editing-tool-zoom"/.test(shell));
check("Graphics is inert too", /disabled data-testid="editing-tool-graphics"/.test(shell));
check("no model/provider call wired to either yet", !/data-testid="editing-tool-(?:zoom|graphics)"[\s\S]{0,400}fetch\(/.test(shell));
// Since 2026-12-21 the shell has ONE request: «τι δείχνει» sends a few frames to api/editing/watch
// (lib/editing/watch.ts). Zoom and Graphics are still wired to nothing.
// 2027-01-03: and a GET of a video or film sent here from its own tool (?footage=), which sends nothing.
check("all the shell sends is the frames for «τι δείχνει», from watch()", (shell.match(/fetch\(/g) ?? []).length === 2 && /fetch\(`\/api\/footage\/\$\{encodeURIComponent\(id\)\}`\)\.then/.test(shell) && /async function watch\([\s\S]{0,1500}fetch\("\/api\/editing\/watch"/.test(shell));
// 2026-12-30: a THIRD rail tool, «Αυτόματο μοντάζ», shown only when its own
// switch "cine-edit" is open — the two originals stay inert chrome.
check("the only other rail tool is the auto edit, behind cineAuto", (shell.match(/data-testid="editing-tool-/g) ?? []).length === 3 && /cineAuto && \(\s*<button[\s\S]{0,200}data-testid="editing-tool-cine"/.test(shell));
check("the auto edit has its own switch, read by the page", /isFeatureOn\("cine-edit", user\)/.test(page) && /"cine-edit":/.test(flags));

console.log("\n== 3. the workspace opens by default, but is never a dead end ==");
check("the workspace is the initial pane, matching a real editor opening straight in", /useState<"workspace" \| null>\("workspace"\)/.test(shell));
check("it can be closed back to the composer", /onCloseWork=\{\(\) => setPane\(null\)\}/.test(shell));
check("...and reopened from a visible option, so the composer is never unreachable on mobile", /data-testid="editing-workspace-open"/.test(shell) && /setPane\("workspace"\)/.test(shell));
check("the empty/composer landing is real, not dead code behind an always-open work panel", /empty=\{\{/.test(shell) && /heading: t\("empty\.heading"\)/.test(shell));
check("the empty examples reuse the Coming Soon ones already written for Editing, not a near-duplicate", /useTranslations\("dashboard\.comingSoon\.examples\.editing"\)/.test(shell));

console.log("\n== 4. still no AI edit — words are read on the device, free (2026-12-19) ==");
// Changed 2026-12-19: the person's own video can now be cut into clips on
// the device (components/editing/clip-editor.tsx). The words in the field
// go to that editor; the AI plan (piece 3+) is still not built.
// Changed 2026-12-21: a question about what the video shows («τι δείχνει»,
// lib/editing/watch.ts isWatchAsk) goes to the paid watch route instead,
// and only that.
check("send() without a video says to add one; with one, hands the words to the clip editor", /if \(!file\) \{\s*say\("tool", t\("clips\.attachFirst"\)\);\s*return;\s*\}/.test(shell) && /clipsRef\.current\?\.applyWords\(text\)/.test(shell));
check("an edit in words never reaches a route: only a question about what it shows does", /if \(isWatchAsk\(text\)\) return void watch\(text\);/.test(shell));

console.log("\n== 5. there is nothing to type into but the shell's own field ==");
check("no second typable field (file pickers would be allowed, none used here)", !/<textarea\b|<input\b(?![^>]*type="(?:checkbox|radio|file)")/.test(shell));

console.log("\n== 6. every new string is translated, never hardcoded ==");
const NEW_KEYS_OK = (m) =>
  typeof m?.notBuilt === "string" &&
  m.notBuilt.length > 0 &&
  typeof m?.placeholder === "string" &&
  m.placeholder.length > 0 &&
  typeof m?.workspaceTitle === "string" &&
  m.workspaceTitle.length > 0 &&
  typeof m?.tools?.zoom === "string" &&
  m.tools.zoom.length > 0 &&
  typeof m?.tools?.graphics === "string" &&
  m.tools.graphics.length > 0 &&
  typeof m?.noMaterial === "string" &&
  m.noMaterial.length > 0 &&
  typeof m?.empty?.heading === "string" &&
  m.empty.heading.length > 0;
check("en: every new dashboard.editing.* string exists", NEW_KEYS_OK(ed));
for (const locale of ["el", "en", "de", "fr", "es", "it", "pt", "ja", "zh", "ar"]) {
  const m = JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).dashboard.editing;
  check(`${locale}: every new dashboard.editing.* string exists`, NEW_KEYS_OK(m));
}
for (const locale of ["el", "en", "de", "fr", "es", "it", "pt", "ja", "zh", "ar"]) {
  const examples = JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).dashboard.comingSoon.examples.editing;
  check(`${locale}: the comingSoon.examples.editing strings this shell reuses are still there`, ["a", "b", "c"].every((k) => typeof examples?.[k] === "string" && examples[k].length > 0));
}

console.log(`\n${failures.length === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
