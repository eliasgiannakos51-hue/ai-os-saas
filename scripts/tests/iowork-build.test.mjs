/*
 * THE IOWORK APP COMES OUT, OR SOMEBODY IS TOLD (2026-12-31). For two days the
 * Windows build stopped at the hand tracker's script and the Mac app was not
 * published either: the owner's «τα χέρια δεν δουλεύουν» on his Mac was an app
 * from before the hands. The script runs on three systems and only two can be
 * tried here, so what broke on the third is held by reading it.
 *
 * Run: node scripts/tests/iowork-build.test.mjs
 */
import { readFileSync } from "node:fs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}
const script = readFileSync("apps/iowork/desktop/scripts/fetch-hand-tracker.mjs", "utf8").replace(/^\s*\/\/.*$/gm, "");
check("npm is started through a shell on Windows, where it is a .cmd file", /execFileSync\("npm", \[[^\]]*\], \{[^}]*shell: process\.platform === "win32"/.test(script));
check("…with nothing from outside in the command", !/process\.(argv|env)/.test(script));
check("tar is given the file's name, not a path with a drive letter", /execFileSync\("tar", \["xzf", name\], \{ cwd: work \}\)/.test(script));
check("what came is compared with the published checksum before it is opened", script.indexOf("got !== INTEGRITY") > 0 && script.indexOf("got !== INTEGRITY") < script.indexOf('execFileSync("tar"') && /INTEGRITY = "sha512-[A-Za-z0-9+/]{86}=="/.test(script));

const flow = readFileSync(".github/workflows/iowork-desktop.yml", "utf8").replace(/^\s*#.*$/gm, "");
const report = flow.slice(flow.indexOf("\n  report:"));
check("a job looks at the end of every build, red or green", /needs: \[build, publish\]/.test(report) && /if: always\(\)/.test(report) && /issues: write/.test(report));
check("it opens one issue when nothing was published, and closes it when something is", /gh issue create --title "\$TITLE"/.test(report) && /gh issue close "\$open"/.test(report) && /PUBLISHED: \$\{\{ needs\.publish\.result == 'success' \}\}/.test(report));

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
