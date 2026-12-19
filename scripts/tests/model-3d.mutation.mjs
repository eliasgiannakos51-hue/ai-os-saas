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
const VIEWER = "src/components/three-d/model-viewer.tsx";
const ROUTE = "src/app/api/3d/compose/route.ts";

const MUTANTS = [
  { name: "an unknown shape is built", file: PARTS, from: "    if (!(SHAPES as readonly string[]).includes(String(x.shape))) continue;\n", to: "", expect: "an unknown shape is dropped" },
  { name: "the part cap is gone", file: PARTS, from: "parts.length >= MAX_PARTS) continue;", to: "false) continue;", expect: "at most" },
  { name: "a sphere's size counts once, not as a diameter everywhere", file: PARTS, from: "const half = p.shape === \"sphere\" ? [p.size[0] / 2, p.size[0] / 2, p.size[0] / 2]", to: "const half = p.shape === \"sphere\" ? [p.size[0] / 2, p.size[1] / 2, p.size[2] / 2]", expect: "a sphere's size is its diameter" },
  { name: "degrees are used as radians", file: MESH, from: "(deg * Math.PI) / 180", to: "deg", expect: "degrees become radians" },
  { name: "an STL is written in metres", file: VIEWER, from: "        mm.scale.setScalar(1000);\n", to: "", expect: "an STL is in millimetres" },
  { name: "the route runs without its switch", file: ROUTE, from: '  if (!(await isFeatureOn("3d-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });\n', to: "", expect: "the switch is asked" },
];

runMutations({ name: "model-3d", gate: GATE, targets: [PARTS, MESH, VIEWER, ROUTE], mutants: MUTANTS });
