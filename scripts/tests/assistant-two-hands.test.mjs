/*
 * HOLDING THE CORE — src/lib/assistant/two-hands.ts (the owner's third
 * video, 2026-12-31): two pinching hands stretch it, one turns it, and letting
 * go leaves it where it is.
 *
 * Run: node scripts/tests/assistant-two-hands.test.mjs
 */
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const H = await loadTs("src/lib/assistant/two-hands.ts");
const hand = (x, y, pinch = true) => ({ point: { x, y }, pinch, openPalm: false, twoFingers: false });
const on = () => true, off = () => false;
let s = { hold: { kind: "none" }, pose: H.REST };
const step = (hands, where = on) => { s = H.holdCore(s.hold, s.pose, hands, where); return s; };
step([hand(0.4, 0.5), hand(0.6, 0.5)]);
check("taking hold with two hands moves nothing by itself", s.pose.scale === 1 && s.hold.kind === "stretch");
step([hand(0.3, 0.5), hand(0.7, 0.5)]);
check("twice as far apart is twice as big", Math.abs(s.pose.scale - 2) < 1e-9, String(s.pose.scale));
step([hand(0, 0.5), hand(1, 0.5)]);
check("and never past its limit", s.pose.scale === H.SCALE.max);
step([hand(0.49, 0.5), hand(0.51, 0.5)]);
check("nor under it", s.pose.scale === H.SCALE.min);
step([hand(0.35, 0.5), hand(0.65, 0.5)]);
const size = s.pose.scale;
step([hand(0.65, 0.5)]);
check("letting go with one hand keeps the size and does not start a turn", s.pose.scale === size && s.hold.kind === "none");
step([]);
step([hand(0.5, 0.5)]);
step([hand(0.6, 0.4)]);
check("one pinch on the core turns it, size untouched", s.pose.yaw > 0.4 && s.pose.pitch < -0.3 && s.pose.scale === size, JSON.stringify(s.pose));
step([hand(0.6, -5)]);
check("it never tips over", Math.abs(s.pose.pitch) <= 1.4);
const kept = s.pose;
step([]);
step([hand(0.2, 0.2)], off);
step([hand(0.9, 0.9)], off);
check("a pinch that began elsewhere does not touch it", s.pose === kept && s.hold.kind === "none");
step([hand(0.3, 0.3, false), hand(0.8, 0.8, false)]);
check("open hands do not hold it", s.pose === kept);

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
