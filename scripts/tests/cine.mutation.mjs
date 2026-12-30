#!/usr/bin/env node
/*
 * THE AUTO EDIT'S BRAIN, DEFECT BY DEFECT — src/lib/editing/cine.ts. Each
 * mutant re-introduces one way the edit would read as a cheap automatic cut,
 * or the beat detection would stop hearing the music, and requires
 * cine.test.mjs to go red on the clause that names it.
 *
 * Run: node scripts/tests/cine.mutation.mjs
 */
import { readFileSync } from "node:fs";
import { writeFileSync } from "./lib/sidecar-write.mjs";
import { execFileSync } from "node:child_process";

const GATE = "scripts/tests/cine.test.mjs";
const FILE = "src/lib/editing/cine.ts";

const MUTANTS = [
  {
    // ONSET DETECTION HEARS LOUDNESS, NOT HITS. Without the half-wave
    // rectification, a falling edge reads as an onset too, so a long note's
    // fade is cut on as if it were a drum hit.
    name: "onset flux stops rectifying (a falling edge counts as an onset)",
    from: "flux.push(Math.max(0, energy[i] - energy[i - 1]))",
    to: "flux.push(energy[i] - energy[i - 1])",
    expect: "half-wave-rectified",
  },
  {
    // A-B-A-B. Let a clip follow itself and the edit reads as the mechanical
    // round-robin every beat-sync editor warns about.
    name: "clip order allows the same clip twice in a row",
    from: "    for (let c = 0; c < clips; c++) if (c !== prev) cand.push(c);",
    to: "    for (let c = 0; c < clips; c++) if (c >= 0) cand.push(c);",
    expect: "never repeats",
  },
  {
    // THE FLASHY CUT ON A QUIET BEAT. Drop the strength test and every cut
    // is "strong", so the flash lands on filler beats, not the real hits.
    name: "strong cuts stop requiring a high-energy beat",
    from: "    return bd <= 0.12 && best >= strongThresh;",
    to: "    return bd <= 0.12;",
    expect: "high-energy beat",
  },
  {
    // UN-NORMALISED STRENGTH. Without dividing by the loudest onset, the
    // strength is a raw flux value, so "how strong, 0..1" stops meaning
    // anything and the loudest hit is no longer 1.
    name: "beat strength is left un-normalised",
    from: "      beats.push({ t: Number(t.toFixed(3)), strength: Number((flux[i] / max).toFixed(3)) });",
    to: "      beats.push({ t: Number(t.toFixed(3)), strength: Number((flux[i]).toFixed(3)) });",
    expect: "highest strength",
  },
  {
    // THE HUD RING STOPS FILLING. Pin it to 0 and the Apple-Watch ring never
    // shows the edit's progress.
    name: "the HUD progress ring never fills",
    from: "  const ring = plan.seconds > 0 ? Math.min(1, Math.max(0, t / plan.seconds)) : 0;",
    to: "  const ring = plan.seconds > 0 ? 0 : 0;",
    expect: "ring is empty at the start and full at the end",
  },
  {
    // THE BEAT NEVER THROBS. Kill the pulse and the HUD sits dead on the beat.
    name: "the HUD beat pulse is flattened to nothing",
    from: "  const pulse = Math.max(0, 1 - into / (span * 0.6));",
    to: "  const pulse = Math.max(0, 0);",
    expect: "beat pulse",
  },
];

function runGate() {
  try {
    execFileSync(process.execPath, [GATE], { encoding: "utf8", stdio: "pipe" });
    return { green: true, failed: [] };
  } catch (e) {
    const out = String(e.stdout ?? "") + String(e.stderr ?? "");
    const failed = [...out.matchAll(/^ {2}FAIL {2}(.+)$/gm)].map((m) => m[1].trim());
    return { green: false, failed: failed.length ? failed : ["(exited non-zero with no FAIL line)"] };
  }
}

console.log("cine mutations\n");
const original = readFileSync(FILE, "utf8");
const restore = () => writeFileSync(FILE, original);

let caught = 0;
const missed = [];
try {
  const base = runGate();
  console.log(`baseline: ${GATE.replace("scripts/tests/", "")} is ${base.green ? "GREEN" : "RED"} on the unmutated tree`);
  if (!base.green) { console.log(`\nBASELINE IS RED:\n  ${base.failed.join("\n  ")}`); process.exit(1); }
  for (const m of MUTANTS) {
    if (!original.includes(m.from)) { missed.push({ ...m, why: "target no longer in the file" }); console.log(`  STALE   ${m.name}`); continue; }
    writeFileSync(FILE, original.replace(m.from, m.to));
    let result;
    try { result = runGate(); } finally { restore(); }
    if (result.green) { missed.push({ ...m, why: "gate stayed green" }); console.log(`  MISSED  ${m.name}`); continue; }
    if (!result.failed.some((f) => f.includes(m.expect))) { missed.push({ ...m, why: `wanted "${m.expect}" but red on: ${result.failed.slice(0, 2).join(" | ")}` }); console.log(`  WRONG   ${m.name} (wanted "${m.expect}")`); continue; }
    caught++;
    console.log(`  CAUGHT  ${m.name}`);
  }
} finally {
  restore();
}

const after = runGate();
console.log(after.green ? "\nbaseline: green again on the restored tree" : "\nBASELINE IS RED — a mutation was not restored.");
console.log(`\n${caught} of ${MUTANTS.length} mutations caught.`);
if (missed.length > 0 || !after.green) {
  if (missed.length) { console.log("\nHOLES:"); for (const m of missed) console.log(`  - ${m.name}\n    ${m.why}`); }
  process.exit(1);
}
