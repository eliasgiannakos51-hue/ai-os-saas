#!/usr/bin/env node
/*
 * CAN model-3d.test.mjs SEE A MODEL TRUSTED, A SIZE WRONG, AN STL IN
 * METRES, OR A ROUTE WITH NO SWITCH?
 *
 * Run: node scripts/tests/model-3d.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/model-3d.test.mjs";
const PARTS = "src/lib/three-d/parts.ts";
const MESH = "src/lib/three-d/mesh.ts";
const TEXTURES = "src/lib/three-d/textures.ts";
const VIEWER = "src/components/three-d/model-viewer.tsx";
const ROUTE = "src/app/api/3d/compose/route.ts";

const MUTANTS = [
  { name: "an unknown shape is built", file: PARTS, from: "    if (!(SHAPES as readonly string[]).includes(String(x.shape))) continue;\n", to: "", expect: "an unknown shape is dropped" },
  { name: "the part cap is gone", file: PARTS, from: "parts.length >= MAX_PARTS) continue;", to: "false) continue;", expect: "at most" },
  { name: "a sphere's size counts once, not as a diameter everywhere", file: PARTS, from: "const half = p.shape === \"sphere\" ? [p.size[0] / 2, p.size[0] / 2, p.size[0] / 2]", to: "const half = p.shape === \"sphere\" ? [p.size[0] / 2, p.size[1] / 2, p.size[2] / 2]", expect: "a sphere's size is its diameter" },
  { name: "degrees are used as radians", file: MESH, from: "(deg * Math.PI) / 180", to: "deg", expect: "degrees become radians" },
  { name: "an STL is written in metres", file: VIEWER, from: "        mm.scale.setScalar(1000);\n", to: "", expect: "an STL is in millimetres" },
  { name: "the route runs without its switch", file: ROUTE, from: '  if (!(await isFeatureOn("3d-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });\n', to: "", expect: "the switch is asked" },
  // 2026-12-21: motion, surfaces, video, VR.
  { name: "the noise does not wrap, so a surface shows a seam at every tile", file: TEXTURES, from: "  const at = (a: number, b: number) => hash(((a % period) + period) % period, ((b % period) + period) % period, seed);", to: "  const at = (a: number, b: number) => hash(a, b, seed);", expect: "is a pattern that tiles" },
  { name: "a spin turns at twice the speed written", file: PARTS, from: "  if (motion.kind === \"spin\") return { turn: phase, lift: 0 };", to: "  if (motion.kind === \"spin\") return { turn: 2 * phase, lift: 0 };", expect: "half a turn at 2 s" },
  { name: "any speed the model writes is played", file: PARTS, from: "      speed: Number.isFinite(speed) ? Math.min(3, Math.max(0.05, speed)) : 0.25,", to: "      speed: Number.isFinite(speed) ? speed : 0.25,", expect: "a blur of a speed is held" },
  { name: "a made-up motion is kept", file: PARTS, from: "  if (!(MOTIONS as readonly string[]).includes(String(m.kind))) return {};\n", to: "", expect: "a motion the viewer cannot play is dropped" },
  { name: "the mortar takes the brick's colour", file: TEXTURES, from: "      if (inX < 0.04 || inX > 0.96 || inY < 0.08 || inY > 0.92) return JOINT;", to: "      if (inX < 0.04 || inX > 0.96 || inY < 0.08 || inY > 0.92) return 1.2;", expect: "the mortar stays light" },
  { name: "the video is filmed on a see-through, black background", file: VIEWER, from: "      scene.background = new THREE.Color(VIDEO_BACKDROP);\n", to: "", expect: "the video is not black" },
  { name: "VR is offered everywhere", file: VIEWER, from: 'setVr(ok ? "yes" : "no")', to: 'setVr("yes")', expect: "VR is offered only where the headset says it can" },
];

runMutations({ name: "model-3d", gate: GATE, targets: [PARTS, MESH, VIEWER, ROUTE, TEXTURES], mutants: MUTANTS });
