// A 3D MODEL WITHOUT A 3D PROVIDER (2026-12-19, the owner's list of 510).
// readModel and modelBounds run here. The meshes and the GLB / USDZ / STL
// exports were run in headless Chrome on 2026-12-19: a 10-part chair gave
// a 118 KB GLB ("glTF" magic), a 333 KB USDZ and a 3,640-triangle STL,
// and rendered recognisably. The wiring is read with comments stripped.
//
// Run: node scripts/tests/model-3d.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
};
const code = (p) => stripComments(readFileSync(p, "utf8"));
const P = await loadTs("src/lib/three-d/parts.ts");

console.log("== 1. parts are re-read, never trusted ==");
{
  const m = P.readModel({ title: "Chair <x>", reply: "ok", parts: [
    { shape: "box", size: [0.45, 0.05, 999], position: [0, 0.45, -500], rotation: [0, 720, 0], colour: "brown", metal: 7, name: "seat<script>" },
    { shape: "teapot", size: [1, 1, 1], position: [0, 0, 0] },
    { shape: "sphere", size: [0.1], position: [0, 1, 0], colour: "#C0C0C0" },
  ] });
  ok("an unknown shape is dropped", m.parts.length === 2);
  ok("sizes, positions and turns are clamped", m.parts[0].size[2] === 100 && m.parts[0].position[2] === -100 && m.parts[0].rotation[1] === 360);
  ok("a colour that is not #rrggbb is grey; a good one is kept", m.parts[0].colour === "#cccccc" && m.parts[1].colour === "#c0c0c0");
  ok("material values stay in 0-1", m.parts[0].metal === 1);
  ok("names and the title carry no markup", !/[<>]/.test(m.parts[0].name) && !/[<>]/.test(m.title));
  ok("a missing size number takes a small default, not zero", m.parts[1].size[1] === 0.1);
  ok("nothing buildable is no model", P.readModel({ parts: [] }) === null && P.readModel({ parts: [{ shape: "pyramid" }] }) === null && P.readModel(null) === null);
  const many = P.readModel({ parts: Array.from({ length: P.MAX_PARTS + 20 }, () => ({ shape: "box", size: [0.1, 0.1, 0.1], position: [0, 0, 0] })) });
  ok(`at most ${P.MAX_PARTS} parts`, many.parts.length === P.MAX_PARTS);
}

console.log("== 2. the size it says ==");
{
  const m = P.readModel({ parts: [
    { shape: "box", size: [0.4, 0.05, 0.4], position: [0, 0.45, 0] },
    { shape: "sphere", size: [0.2], position: [0.5, 1, 0] },
  ] });
  const b = P.modelBounds(m);
  ok("the box of a box and a sphere", Math.abs(b.min[0] + 0.2) < 1e-9 && Math.abs(b.max[0] - 0.6) < 1e-9 && Math.abs(b.max[1] - 1.1) < 1e-9 && Math.abs(b.min[1] - 0.425) < 1e-9);
  ok("a sphere's size is its diameter in every direction", Math.abs(b.max[2] - 0.2) < 1e-9);
}

console.log("== 3. the route, the viewer, the shell ==");
{
  const route = code("src/app/api/3d/compose/route.ts");
  const at = (s) => route.indexOf(s);
  ok("the switch is asked", /isFeatureOn\("3d-tool", user\)/.test(route));
  ok("the hold before the model, the charge after", at('reserveCredits(user.id, estimate.reserveCredits, "model_3d"') > 0 && at("reserveCredits(") < at("runCompletion(") && at("runCompletion(") < at("settleReservation("));
  ok("what comes back is read by readModel; unreadable is not returned", /const model = readModel\(outcome\.toolCalls\.find\(\(c\) => c\.name === MODEL_TOOL\.name\)\?\.input\);/.test(route) && /if \(!model\) return NextResponse\.json\(\{ ok: false, code: "unusable"/.test(route));
  ok("a failed call releases the hold", /if \(!outcome\.ok\) \{\s*await releaseReservation\(user\.id, reservationId\);/.test(route));
  const mesh = code("src/lib/three-d/mesh.ts");
  ok("every shape has its own geometry", P.SHAPES.every((s) => mesh.includes(`"${s}"`) || s === "capsule") && /new THREE\.CapsuleGeometry/.test(mesh));
  ok("degrees become radians", /\(deg \* Math\.PI\) \/ 180/.test(mesh));
  const viewer = code("src/components/three-d/model-viewer.tsx");
  ok("GLB, USDZ and STL are made on the device from the same group", /new GLTFExporter\(\)\.parseAsync\(group, \{ binary: true \}\)/.test(viewer) && /new USDZExporter\(\)\.parseAsync\(group\)/.test(viewer) && /new STLExporter\(\)\.parse\(mm, \{ binary: true \}\)/.test(viewer));
  ok("an STL is in millimetres", /mm\.scale\.setScalar\(1000\)/.test(viewer));
  ok("the viewer cleans up after itself", /renderer\.dispose\(\)/.test(viewer) && /o\.geometry\.dispose\(\)/.test(viewer));
  const shell = code("src/components/three-d/three-d-shell.tsx");
  ok("the next message changes the same model", /body: JSON\.stringify\(\{ said, model, locale \}\)/.test(shell));
  ok("three.js loads only when a model is shown", /dynamic\(\(\) => import\("@\/components\/three-d\/model-viewer"\)/.test(shell));
  ok("the price is shown before a paid press", /<CostEstimateHint credits=\{estimate\.estimatedCredits\} \/>/.test(shell));
  ok("the tile follows the 3D switch", /name: "threeD", group: "make", href: "\/dashboard\/3d", ready: true, switch: "3d-tool"/.test(readFileSync("src/lib/nav/all-tools.ts", "utf8")));
}

console.log("\n== 4. motion, video, surfaces and VR (2026-12-21: 126/337, 336, 439) ==");
{
  const TX = await loadTs("src/lib/three-d/textures.ts");
  const one = (part) => P.readModel({ title: "t", reply: "", parts: [{ shape: "box", size: [1, 1, 1], position: [0, 0.5, 0], ...part }] })?.parts[0];
  const spun = one({ motion: { kind: "spin", axis: "z", speed: 0.25 } });
  ok("a spin the model wrote is kept", spun?.motion?.kind === "spin" && spun.motion.axis === "z" && spun.motion.speed === 0.25);
  ok("a motion the viewer cannot play is dropped", one({ motion: { kind: "walk", axis: "y", speed: 1 } })?.motion === undefined);
  ok("a blur of a speed is held to 3 a second, a crawl to 0.05", one({ motion: { kind: "spin", axis: "y", speed: 900 } }).motion.speed === 3 && one({ motion: { kind: "spin", axis: "y", speed: 0 } }).motion.speed === 0.05);
  ok("a swing is held to 90 degrees each way", one({ motion: { kind: "swing", axis: "x", speed: 1, amount: 400 } }).motion.amount === 90);
  ok("an unknown axis is y", one({ motion: { kind: "bob", axis: "w", speed: 1, amount: 0.1 } }).motion.axis === "y");
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  ok("a quarter-turn-a-second spin is half a turn at 2 s", close(P.motionAt({ kind: "spin", axis: "y", speed: 0.25, amount: 0 }, 2).turn, Math.PI));
  const sw = { kind: "swing", axis: "z", speed: 1, amount: 30 };
  ok("a 30° swing reaches 30° a quarter-cycle in, and comes back through 0", close(P.motionAt(sw, 0.25).turn, Math.PI / 6) && close(P.motionAt(sw, 0.5).turn, 0));
  ok("a bob lifts, it does not turn", close(P.motionAt({ kind: "bob", axis: "y", speed: 1, amount: 0.2 }, 0.25).lift, 0.2) && P.motionAt({ kind: "bob", axis: "y", speed: 1, amount: 0.2 }, 0.25).turn === 0);
  ok("a still part does not move", P.motionAt(undefined, 3).turn === 0 && P.motionAt(undefined, 3).lift === 0);
  const slow = P.readModel({ title: "t", reply: "", parts: [{ shape: "box", size: [1, 1, 1], position: [0, 0, 0], motion: { kind: "spin", axis: "y", speed: 0.1 } }] });
  ok(`a video lasts the slowest part's whole turn, at most 12 s (${P.loopSeconds(slow)})`, P.loopSeconds(slow) === 10);
  ok("a still model's video is one 6-second turn of the camera", P.loopSeconds(P.readModel({ title: "t", reply: "", parts: [{ shape: "box", size: [1, 1, 1], position: [0, 0, 0] }] })) === 6);
  ok("a surface the model wrote is kept, one it made up is not", one({ surface: "brick" })?.surface === "brick" && one({ surface: "plutonium" })?.surface === undefined);
  // Every surface is a real pattern: tiles without a seam, not flat, not blown out.
  let tiling = 0;
  for (const kind of P.SURFACES) {
    const N = TX.SURFACE_SIZE;
    const px = TX.surfacePixels(kind, "#808080");
    let min = 255, max = 0;
    for (let i = 0; i < px.length; i += 4) { min = Math.min(min, px[i]); max = Math.max(max, px[i]); }
    // The tile's last column against its first, as it meets the next copy, beside the mean step
    // between neighbouring columns inside it: a seam is a step far bigger than the pattern's own.
    let edge = 0, inner = 0;
    for (let y = 0; y < N; y++) {
      edge += Math.abs(px[(y * N + N - 1) * 4] - px[y * N * 4]);
      for (let x = 1; x < N; x++) inner += Math.abs(px[(y * N + x) * 4] - px[(y * N + x - 1) * 4]);
    }
    inner /= N - 1;
    if (max - min >= 12 && edge <= inner * 2 + N * 2) tiling++;
    else ok(`${kind} is a pattern that tiles (range ${max - min}, seam ${edge}, a step inside ${inner.toFixed(0)})`, false);
  }
  ok(`all ${P.SURFACES.length} surfaces are patterns that tile (${tiling})`, tiling === P.SURFACES.length && tiling === 10);
  const red = TX.surfacePixels("brick", "#a0522d", 64), grey = TX.surfacePixels("brick", "#888888", 64);
  let differ = 0;
  for (let i = 0; i < red.length; i += 4) if (red[i] !== grey[i]) differ++;
  ok("the same brick in another colour is another wall, and the mortar stays light", differ > 64 * 32 && TX.surfaceAt("brick", 0.5, 0.0) === TX.JOINT);
  const mesh = code("src/lib/three-d/mesh.ts");
  ok("a surface goes on the part as its map, repeating", /material\.map = map;/.test(mesh) && /map\.wrapS = map\.wrapT = THREE\.RepeatWrapping/.test(mesh));
  ok("each part keeps its resting pose for the motion to add to", /mesh\.userData\.rest = \{ rotation: mesh\.rotation\.clone\(\), position: mesh\.position\.clone\(\), motion: p\.motion \}/.test(mesh));
  const viewer = code("src/components/three-d/model-viewer.tsx");
  ok("the viewer moves each part by motionAt, the path held above", /const \{ turn, lift \} = motionAt\(m\.motion, seconds\);/.test(viewer));
  ok("the video is the canvas recorded while the camera goes once round", /new MediaRecorder\(stream, \{ mimeType: type/.test(viewer) && /const a = angle0 \+ \(2 \* Math\.PI \* s\) \/ seconds;/.test(viewer));
  ok("the video is not black: it gets a background while filming", /scene\.background = new THREE\.Color\(/.test(viewer));
  ok("a browser that cannot record says so", /setVideoNote\(t\("videoUnsupported"\)\)/.test(viewer));
  ok("VR is offered only where the headset says it can", /isSessionSupported\("immersive-vr"\)\.then\(\(ok\) => setVr\(ok \? "yes" : "no"\)\)/.test(viewer) && /vr === "yes" \?/.test(viewer));
  ok("a session left open is closed with the viewer", /void session\?\.end\(\);/.test(viewer));
  ok("the model is told it can move and cover parts", /surface: \{ type: "string", enum: \[\.\.\.SURFACES\]/.test(code("src/lib/three-d/parts.ts")) && /motion: \{\s*type: "object"/.test(code("src/lib/three-d/parts.ts")));
}

console.log(failures.length ? `\nFAILURES: ${pass} passed, ${failures.length} failed` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length === 0 ? 0 : 1);
