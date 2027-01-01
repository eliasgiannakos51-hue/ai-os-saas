// PASS and FAIL lines, and how many failed, for the small pure checks of the
// approved tool screens (scripts/tests/slides-stage.test.mjs and the others).
export function tally() {
  let pass = 0;
  const failures = [];
  return {
    ok(name, cond, detail) {
      if (cond) { pass++; console.log(`  PASS  ${name}`); }
      else { failures.push(name); console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`); }
    },
    end() {
      console.log(failures.length ? `\nFAILURES: ${pass} passed, ${failures.length} failed` : `\nALL PASS: ${pass} passed, 0 failed`);
      return failures.length;
    },
  };
}
