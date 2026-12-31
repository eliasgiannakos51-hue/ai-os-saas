/*
 * THE JARVIS HUD — src/lib/assistant/hud/jarvis-hud.ts (the owner,
 * 2026-12-31: «κάντα τέλεια όπως τα βίντεο»). The rings, the voice bars and
 * the radar sweep around the orb, drawn on a 2D canvas. The rules are pure and
 * the drawing runs here against a recording canvas, so what is held is what
 * actually gets drawn, not what a comment says.
 *
 * Run: node scripts/tests/jarvis-hud.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

const H = await loadTs("src/lib/assistant/hud/jarvis-hud.ts");

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

console.log("== the rings turn faster the busier it is ==");
const s = (p, w = false) => H.ringSpeed(p, w);
check("idle is the slowest", s("idle") < s("speaking") && s("idle") < s("listening") && s("idle") < s("thinking"));
check("thinking is faster than listening and speaking", s("thinking") > s("listening") && s("thinking") > s("speaking"));
check("working on a job is the fastest of all", s("idle", true) >= s("thinking"), `${s("idle", true)} vs ${s("thinking")}`);

console.log("\n== a change of phase never makes the rings jump ==");
{
  let ring = { rot: 0, speed: 0 }, biggest = 0;
  const phases = ["idle", "listening", "thinking", "speaking"];
  for (let i = 0; i < 60 * 240; i++) {
    const next = H.turnRings(ring, phases[Math.floor(i / 600) % 4], i % 1200 > 900, 1 / 60);
    biggest = Math.max(biggest, Math.abs(next.rot - ring.rot));
    ring = next;
  }
  check(`the largest step in four minutes of changes is a small one (${biggest.toFixed(4)} rad)`, biggest > 0 && biggest < 0.02);
  check("the rings do turn", ring.rot > 10, String(ring.rot));
  const woke = H.turnRings({ rot: 1, speed: 0.7 }, "idle", true, 3600);
  check("a tab that slept an hour comes back with one short step", woke.rot - 1 < 0.1, String(woke.rot));
}

console.log("\n== the voice ring only shows when there is a voice ==");
check("hidden at idle and while thinking", H.voiceVisible("idle") === 0 && H.voiceVisible("thinking") === 0);
check("shown while listening and speaking", H.voiceVisible("listening") === 1 && H.voiceVisible("speaking") === 1);

console.log("\n== each voice bar is a fraction of the ring, never past it ==");
let inRange = true, silent = true, moves = false;
for (let i = 0; i < 96; i++) for (const t of [0, 0.4, 1.7, 9.3]) {
  const v = H.barLength(i, 96, t, 1);
  if (!(v >= 0 && v <= 1)) inRange = false;
  if (H.barLength(i, 96, t, 0) !== 0) silent = false;
  if (Math.abs(v - H.barLength(i, 96, t + 0.3, 1)) > 1e-3) moves = true;
}
check("every bar stays inside [0, 1] at full level", inRange);
check("silence draws no bars", silent);
check("the bars move with time", moves);

console.log("\n== colours ==");
check("rgba turns the accent hex into rgba()", /^rgba\(56,189,248,0\.50*\)$/.test(H.rgba("#38bdf8", 0.5)), H.rgba("#38bdf8", 0.5));

console.log("\n== it actually draws ==");
function recorder() {
  const calls = [];
  const grad = { addColorStop() {} };
  const target = {};
  return {
    calls,
    ctx: new Proxy(target, {
      get(_, k) {
        if (k === "createRadialGradient" || k === "createLinearGradient") return () => grad;
        if (k in target) return target[k];
        return (...a) => { calls.push(String(k)); };
      },
      set(_, k, v) { target[k] = v; return true; },
    }),
  };
}
const frame = (phase, level, working = false) => ({ t: 2.5, rot: 0.4, phase, level, working, sinceWake: Infinity, sinceDone: Infinity });
const idle = recorder(); H.drawJarvisHud(idle.ctx, 600, frame("idle", 0));
const talk = recorder(); H.drawJarvisHud(talk.ctx, 600, frame("speaking", 0.9));
const busy = recorder(); H.drawJarvisHud(busy.ctx, 600, frame("thinking", 0, true));
const n = (r, k) => r.calls.filter((c) => c === k).length;
check(`an idle frame strokes the rings (${n(idle, "stroke")} strokes)`, n(idle, "stroke") >= 5);
check(`speaking adds the voice bars (${n(talk, "stroke")} vs ${n(idle, "stroke")} strokes)`, n(talk, "stroke") > n(idle, "stroke") + 20);
check(`a job adds the radar sweep (${n(busy, "fill")} vs ${n(idle, "fill")} fills)`, n(busy, "fill") > n(idle, "fill"));
check("each frame starts from a clean canvas", idle.calls[0] === "clearRect", idle.calls.slice(0, 3).join(","));

console.log("\n== the page uses it ==");
const core = readFileSync("src/components/assistant/jarvis-core.tsx", "utf8");
const shell = readFileSync("src/components/assistant/assistant-shell.tsx", "utf8");
check("the core draws the HUD every frame", /requestAnimationFrame\(frame\)/.test(core) && /drawJarvisHud\(ctx/.test(core));
check("the orb sits inside the HUD", /<OrbCanvas drive=\{drive\} \/>/.test(core));
check("the Assistant page shows the core", /<JarvisCore drive=\{drive\} \/>/.test(shell));
check("...and so does the full screen", /<JarvisCore drive=\{drive\} \/>/.test(readFileSync("src/components/assistant/assistant-immersive.tsx", "utf8")));
check("the page turns the rings step by step, never from the clock", /ring = turnRings\(/.test(core) && /rot: ring\.rot/.test(core));
check("the readouts show real values: clock, credits, computer", /setClock\(new Date\(\)\)/.test(shell) && /liveDevice\(\)/.test(shell) && /credits\.toLocaleString/.test(shell));

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
