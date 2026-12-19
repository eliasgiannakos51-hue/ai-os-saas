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

console.log(failures.length ? `\nFAILURES: ${pass} passed, ${failures.length} failed` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length === 0 ? 0 : 1);
