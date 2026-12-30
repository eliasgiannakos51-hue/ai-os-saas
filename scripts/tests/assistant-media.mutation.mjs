#!/usr/bin/env node
/*
 * THE SAFE MEDIA FILTER, DEFECT BY DEFECT — src/lib/assistant/media.ts.
 * Each mutant re-introduces one way the folder gate could let through what
 * it must not, or mis-order what it keeps, and requires
 * assistant-media.test.mjs to go red on the clause that names it.
 *
 * Run: node scripts/tests/assistant-media.mutation.mjs
 */
import { readFileSync } from "node:fs";
import { writeFileSync } from "./lib/sidecar-write.mjs";
import { execFileSync } from "node:child_process";

const GATE = "scripts/tests/assistant-media.test.mjs";
const FILE = "src/lib/assistant/media.ts";

const MUTANTS = [
  {
    // THE GATE OPENS. isSafeMedia says yes to everything and a ransomware
    // .exe in the folder is treated as a clip — the one outcome this whole
    // file exists to prevent.
    name: "isSafeMedia accepts every name",
    from: "  return mediaKind(name) !== null;",
    to: "  return true;",
    expect: "is NOT media",
  },
  {
    // A DOTFILE IS NOT AN EXTENSION. «.gitignore» has a leading dot and no
    // real suffix; `dot > 0` is what keeps its name from being read as the
    // extension "gitignore". (The disguise case «holiday.jpg.exe» needs no
    // mutant: the allowlist matches the WHOLE tail "jpg.exe" exactly, so the
    // file is dropped however the dot is found — a property, not a defect.)
    name: "a leading dot is treated as the start of an extension",
    from: "dot > 0 ? base.slice(dot + 1)",
    to: "dot >= 0 ? base.slice(dot + 1)",
    expect: "a dotfile with no extension is empty",
  },
  {
    // THE SAME PHOTO TWICE. Without the dedupe a folder synced in two cases
    // (clip.mov, clip.MOV) puts the same shot in the montage twice.
    name: "duplicates are no longer collapsed",
    from: "    if (seen.has(key)) continue;",
    to: "    if (seen.has(key)) void key;",
    expect: "collapses to one",
  },
  {
    // THE CAP IS GONE. A 4,000-photo library is taken whole and the device
    // freezes building it.
    name: "the MAX_MEDIA cap is removed",
    from: "  return { media: safe.slice(0, max), dropped, over };",
    to: "  return { media: safe.slice(0), dropped, over };",
    expect: "no more than",
  },
  {
    // "IMG_10" BEFORE "IMG_2". Lexicographic order scrambles a numbered
    // burst — the most visible way an auto montage can look wrong.
    name: "numeric-aware ordering is switched off",
    from: '  safe.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));',
    to: '  safe.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: false, sensitivity: "base" }));',
    expect: "IMG_2 sorts before",
  },
  {
    // THE COUNT THAT TELLS THE PERSON WHAT WAS LEFT OUT. If dropped never
    // increments, the UI cannot say «άφησα έξω 3 αρχεία που δεν είναι
    // εικόνα/βίντεο» and a silently-ignored file looks like a bug.
    name: "the dropped-file counter never increments",
    from: "    if (!kind) { dropped++; continue; }",
    to: "    if (!kind) { dropped += 0; continue; }",
    expect: "were dropped",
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

console.log("assistant-media mutations\n");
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
