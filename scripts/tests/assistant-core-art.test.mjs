/*
 * THE CORE — src/lib/assistant/core/core-art.ts (2026-12-31), run against a
 * recording canvas, so what is held is what is drawn. The screens that show it
 * are looked at in a real browser by scripts/tests/assistant.prodtest.mjs.
 *
 * Run: node scripts/tests/assistant-core-art.test.mjs
 */
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const C = await loadTs("src/lib/assistant/core/core-art.ts");
const T = await loadTs("src/lib/assistant/theme.ts");
function canvas() {
  const calls = [], strokes = [], state = {};
  const ctx = new Proxy(state, {
    get(_, k) {
      if (k === "createRadialGradient") return () => ({ addColorStop() {} });
      if (k in state) return state[k];
      return (...a) => { calls.push([String(k), a]); if (k === "stroke") strokes.push(String(state.strokeStyle)); };
    },
    set(_, k, v) { state[k] = v; return true; },
  });
  return { ctx, calls, strokes, n: (k) => calls.filter((c) => c[0] === k).length };
}
const base = { dt: 0.05, phase: "idle", level: 0, working: false, pose: { scale: 1, yaw: 0, pitch: 0 }, held: false, sinceWake: Infinity, sinceDone: Infinity, sinceError: Infinity };
/** The last of `frames` frames drawn with these facts. */
function paint(kind, facts, { frames = 40, light = false } = {}) {
  const art = new C.CoreArt(kind, light);
  let c;
  for (let i = 0; i < frames; i++) { c = canvas(); art.draw(c.ctx, 800, 600, { ...base, ...facts }, T.PALETTES.cyan); }
  return c;
}
const reach = (c) => Math.max(...c.calls.filter((x) => x[0] === "arc").map((x) => Math.hypot(x[1][0], x[1][1]) + x[1][2]));

check("the busier it is, the more energy", ["idle", "listening", "speaking", "thinking"].map((p) => C.energyOf(p, false)).every((v, i, a) => i === 0 || v > a[i - 1]) && C.energyOf("idle", true) === 1);
for (const kind of ["reactor", "pearl"]) {
  const idle = paint(kind, {}), talk = paint(kind, { phase: "speaking", level: 0.9 }), work = paint(kind, { working: true });
  check(`${kind}: every frame starts from a clean canvas`, idle.calls[1][0] === "clearRect" && idle.calls[1][1].join() === "0,0,800,600");
  check(`${kind}: its middle is the canvas's middle`, idle.calls.find((x) => x[0] === "translate")[1].join() === "400,300");
  check(`${kind}: a voice adds its ring, silence has none`, talk.n("closePath") === 2 && idle.n("closePath") === 0);
  check(`${kind}: work adds an arc`, work.n("arc") > idle.n("arc") - 1 && work.strokes.some((s) => s.startsWith("rgba(255,255,255,0.")));
  check(`${kind}: two hands make it bigger`, reach(paint(kind, { pose: { scale: 2, yaw: 0, pitch: 0 } })) > reach(idle) * 1.6);
  const held = paint(kind, { held: true });
  check(`${kind}: held, it changes colour`, held.strokes.join() !== idle.strokes.join() && held.strokes.some((s) => { const [r, , b] = s.match(/\d+/g).map(Number); return r > b; }), held.strokes[0]);
  const woke = paint(kind, { sinceWake: 0.3 });
  check(`${kind}: hearing its name sends out a ring`, woke.n("arc") === idle.n("arc") + 1);
}
check("a phone draws the same shape with fewer strokes", paint("reactor", {}, { light: true }).n("stroke") < paint("reactor", {}).n("stroke") * 0.75);
const lifted = (() => { const c = canvas(); new C.CoreArt("reactor").draw(c.ctx, 800, 600, base, T.PALETTES.cyan, 0.08); return c; })();
check("lifted, it floats above the middle", lifted.calls.find((x) => x[0] === "translate")[1][1] === 252);
const slept = (() => { const art = new C.CoreArt("reactor"); let c; for (const dt of [0.02, 3600]) { c = canvas(); art.draw(c.ctx, 800, 600, { ...base, dt }, T.PALETTES.cyan); } return c; })();
check("a tab that slept an hour draws an ordinary frame", slept.calls.flatMap((c) => c[1]).every((v) => typeof v !== "number" || Number.isFinite(v)));

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
