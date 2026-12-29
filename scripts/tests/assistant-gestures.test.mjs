// THE HAND, READ (src/lib/assistant/gestures.ts), on hands built point by point.
//
// The camera is not in this test; the arithmetic that turns 21 points into
// "pinch", "open palm" and "where it points" is, and it decides when a
// click happens and when everything stops.
//
// Run: node scripts/tests/assistant-gestures.test.mjs
import { loadTs } from "./load-ts.mjs";

const G = await loadTs("src/lib/assistant/gestures.ts");

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${detail}`}`); }
}

// A right hand, palm to the camera, at a given scale and place. Each finger
// is base (knuckle) → pip → dip → tip, straight up when out, curled back
// towards the palm when not.
function hand({ cx = 0.5, cy = 0.6, s = 0.2, out = [true, true, true, true], thumb = "out", pinch = false } = {}) {
  const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy }));
  const at = (dx, dy) => ({ x: cx + dx * s, y: cy + dy * s });
  lm[0] = at(0, 0.5); // wrist
  const bases = [-0.3, -0.1, 0.1, 0.3];
  bases.forEach((bx, f) => {
    const i = 5 + f * 4;
    lm[i] = at(bx, -0.05);
    if (out[f]) { lm[i + 1] = at(bx, -0.35); lm[i + 2] = at(bx, -0.55); lm[i + 3] = at(bx, -0.75); }
    else { lm[i + 1] = at(bx, -0.25); lm[i + 2] = at(bx, -0.05); lm[i + 3] = at(bx, 0.1); }
  });
  // thumb 1-4
  lm[1] = at(-0.3, 0.35); lm[2] = at(-0.45, 0.2);
  if (thumb === "out") { lm[3] = at(-0.6, 0.05); lm[4] = at(-0.75, -0.1); }
  else { lm[3] = at(-0.35, 0.1); lm[4] = at(-0.25, 0.0); }
  if (pinch) lm[4] = { x: lm[8].x + 0.02 * s, y: lm[8].y + 0.02 * s };
  return lm;
}

const open = G.readHand(hand());
check("an open hand is an open palm, not a pinch", open && open.openPalm && !open.pinch, JSON.stringify(open));
const fist = G.readHand(hand({ out: [false, false, false, false], thumb: "in" }));
check("a fist is neither", fist && !fist.openPalm && !fist.pinch, JSON.stringify(fist));
const pointing = G.readHand(hand({ out: [true, false, false, false], thumb: "in" }));
check("pointing with one finger is not an open palm", pointing && !pointing.openPalm);
const two = G.readHand(hand({ out: [true, true, false, false], thumb: "in" }));
check("index and middle out is two fingers (scrolling), not a palm or a pinch", two && two.twoFingers && !two.openPalm && !two.pinch, JSON.stringify(two));
check("...and an open hand is not two fingers", !open.twoFingers);
const pinched = G.readHand(hand({ pinch: true }));
check("thumb on the index tip is a pinch", pinched && pinched.pinch && !pinched.openPalm, JSON.stringify(pinched));
check("...at any distance from the camera (a hand a third the size)", G.readHand(hand({ pinch: true, s: 0.07 }))?.pinch === true && G.readHand(hand({ s: 0.07 }))?.openPalm === true);

// hysteresis: a gap between "on" and "off"
const half = hand({ pinch: true });
half[4] = { x: half[8].x + 0.38 * Math.hypot(half[0].x - half[9].x, half[0].y - half[9].y), y: half[8].y };
check("a gap between the two thresholds keeps the last answer", G.readHand(half, true).pinch === true && G.readHand(half, false).pinch === false);

const pt = G.readHand(hand({ cx: 0.3 }));
check("the point is mirrored (the camera sees you the other way round)", Math.abs(pt.point.x - (1 - hand({ cx: 0.3 })[8].x)) < 1e-9);
check("not a hand: too few points, or a NaN", G.readHand([]) === null && G.readHand(hand().map((p, i) => (i === 8 ? { x: NaN, y: 0 } : p))) === null);

const f = new G.PointerFilter(1, 0.15);
const corner = f.next({ x: 0.15, y: 0.85 });
check("the middle of the picture reaches the screen's edges", corner.x === 0 && corner.y === 1);
const smooth = new G.PointerFilter(0.5, 0);
smooth.next({ x: 0, y: 0 });
const moved = smooth.next({ x: 1, y: 1 });
check("a jump is smoothed, not followed at once", moved.x === 0.5 && moved.y === 0.5);

const held = new G.Held(400);
check("held: not yet at 300 ms", held.step(true, 0) === false && held.step(true, 300) === false);
check("held: once at 400 ms, and not again while still held", held.step(true, 400) === true && held.step(true, 900) === false);
check("held: again only after letting go", held.step(false, 1000) === false && held.step(true, 1100) === false && held.step(true, 1500) === true);

// THE MAC APP'S COPY gives the same answers (apps/iowork/desktop/ui/gestures.js).
const J = await import(new URL("../../apps/iowork/desktop/ui/gestures.js", import.meta.url).href);
const variants = [];
for (const s of [0.07, 0.2, 0.35]) for (const cx of [0.2, 0.5, 0.8]) for (const pinch of [false, true])
  for (const out of [[true, true, true, true], [false, false, false, false], [true, false, false, false], [true, true, false, false]])
    for (const thumb of ["out", "in"]) variants.push(hand({ s, cx, pinch, out, thumb }));
const differ = variants.filter((lm) => [false, true].some((w) => JSON.stringify(G.readHand(lm, w)) !== JSON.stringify(J.readHand(lm, w))));
check(`the Mac app's copy reads all ${variants.length * 2} hands the same`, differ.length === 0, `${differ.length} differ`);
const ft = new G.PointerFilter(), fj = new J.PointerFilter();
const pts = [{ x: 0.1, y: 0.9 }, { x: 0.5, y: 0.5 }, { x: 0.93, y: 0.2 }];
check("...and smooths the pointer the same", pts.every((p) => JSON.stringify(ft.next(p)) === JSON.stringify(fj.next(p))));
const ht = new G.Held(400), hj = new J.Held(400);
check("...and holds the palm the same", [[true, 0], [true, 300], [true, 400], [true, 900], [false, 950], [true, 1000], [true, 1400]].every(([on, t]) => ht.step(on, t) === hj.step(on, t)));
for (const name of ["PINCH_ON", "PINCH_OFF"]) check(`...with the same ${name}`, G[name] === J[name]);

console.log(failures.length ? `\nFAILURES: ${failures.length}\n${failures.join("\n")}` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length ? 1 : 0);
