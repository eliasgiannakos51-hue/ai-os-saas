// Run: node scripts/tests/sheets-build.test.mjs
// What the model sends for a sheet is kept to real cells (src/lib/sheets/build.ts),
// and the screen wires it (src/components/sheets/sheets-shell.tsx). The
// formulas and the Excel file are RUN by scripts/tests/sheets-engine.itest.mjs.
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }
const b = await loadTs("src/lib/sheets/build.ts");

console.log("== 1. the model's answer is kept to real cells ==");
const r = b.readBuild({ reply: "Έτοιμο", cells: [{ ref: "a1", value: "Όνομα" }, { ref: "B2", value: 450 }, { ref: "AA1", value: "x" }, { ref: "B10001", value: "x" }, { ref: "../etc", value: "x" }, { ref: "C3", value: { evil: 1 } }] });
check("lower-case references are read, numbers become text, everything outside A–Z × 10.000 is dropped", JSON.stringify(r.cells) === JSON.stringify({ A1: "Όνομα", B2: "450" }), JSON.stringify(r));
check("an answer with nothing usable is null", b.readBuild({ cells: [] }) === null && b.readBuild("x") === null);
check("the sheet sent to the model is one cell per line, in reading order", b.sheetForPrompt({ B2: "=A2*2", A2: "5", A1: "x" }) === "A1 x\nA2 5\nB2 =A2*2");
check("the prompt asks for formulas, never typed totals", /EVERYTHING COMPUTED IS A FORMULA/.test(b.buildSheetSystemPrompt("el")));

const route = readFileSync("src/app/api/sheets/build/route.ts", "utf8");
check("the route answers only when Sheets is open to the person", /if \(!\(await isFeatureOn\("sheets-tool", user\)\)\) return/.test(route));
check("…holds before the model and settles on what was used, as sheet_build", /reserveCredits\(user\.id, estimate\.reserveCredits, "sheet_build"/.test(route) && /feature: "sheet_build"/.test(route));
check("…keeps the answer to real cells", /const built = readBuild\(/.test(route));
console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
