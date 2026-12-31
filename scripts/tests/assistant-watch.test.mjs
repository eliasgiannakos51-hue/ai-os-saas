/*
 * WATCHING — src/lib/assistant/watch.ts (the owner's third video,
 * 2026-12-31). A still picture must cost nothing, and a busy one must have an
 * end: every true from see() is a picture that is sent and paid for.
 *
 * Run: node scripts/tests/assistant-watch.test.mjs
 */
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const W = await loadTs("src/lib/assistant/watch.ts");
const N = W.SMALL.w * W.SMALL.h;
const flat = (v) => new Uint8Array(N).fill(v);
/** The same picture with a share of it another colour. */
const changed = (v, share, to = 200) => { const f = flat(v); for (let i = 0; i < Math.round(N * share); i++) f[i] = to; return f; };
let seed = 7;
const noise = (f, by) => f.map((v) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.max(0, Math.min(255, v + ((seed >> 8) % (2 * by + 1)) - by)); });

check("white is 255, black 0, and green is brighter than blue", (() => { const g = W.grey([255, 255, 255, 255, 0, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]); return g[0] === 255 && g[1] === 0 && g[2] > g[3]; })());
check("a tenth of the picture changed is a tenth", Math.abs(W.differs(flat(20), changed(20, 0.1)) - 0.1) < 0.002 && W.differs(flat(20), flat(20)) === 0);

/** Runs a film, one picture a second; gives the seconds at which it looked. */
const film = (frames, w = new W.Watcher()) => frames.flatMap((f, i) => (w.see(f, i * W.TICK_MS) ? [i] : []));
const hour = Array.from({ length: 3600 }, () => noise(flat(90), 12));
check("an hour of a still picture, with a camera's noise, is not looked at once", film(hour).length === 0);
check("a blinking cursor is not a change", film(Array.from({ length: 200 }, (_, i) => changed(90, i % 2 ? 0.004 : 0))).length === 0);
const window1 = [...Array(5).fill(flat(30)), ...Array(30).fill(changed(30, 0.3))];
check("a window that opens is looked at once, when it has settled", film(window1).join() === "6", film(window1).join());
const video = Array.from({ length: 300 }, (_, i) => flat((i * 60) % 256));
check("a picture that never settles is not looked at", film(video).length === 0, film(video).join());
const steps = Array.from({ length: 200 }, (_, i) => flat(Math.floor(i / 3) % 2 ? 30 : 200));
const looks = film(steps);
check("changes that keep coming are at least a gap apart", looks.length > 3 && looks.every((s, i) => i === 0 || (s - looks[i - 1]) * W.TICK_MS >= W.GAP_MS), looks.join());
const endless = Array.from({ length: 20_000 }, (_, i) => flat(Math.floor(i / 3) % 2 ? 30 : 200));
const w = new W.Watcher();
check(`and there is an end to them: ${W.MOST}`, film(endless, w).length === W.MOST && w.over && w.looks === W.MOST);
check("what changed and changed back while it could not look is no change", film([flat(30), flat(30), ...Array(3).fill(flat(200)), ...Array(20).fill(flat(30))]).length <= 2);

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
