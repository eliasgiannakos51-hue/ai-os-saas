#!/usr/bin/env node
/*
 * CAN round-1222.test.mjs SEE EACH PIECE OF 2026-12-22 BROKEN? Each mutant
 * brings back one real defect: labels piled on each other, a fourth map
 * level, a camera photo edited with AI called a camera photo, a
 * generator's own settings ignored, another language's voice, a GIF past
 * its length, a password kept in memory, a save that skips the re-check,
 * a person cut that fails in silence.
 *
 * Run: node scripts/tests/round-1222.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/round-1222.test.mjs";
const LAYOUT = "src/lib/learn/map-layout.ts";
const LESSON = "src/lib/learn/lesson.ts";
const PROV = "src/lib/images/provenance.ts";
const SPEAK = "src/lib/translate/speak.ts";
const GIF = "src/lib/editing/gif.ts";
const IMPORT = "src/lib/memory/import.ts";
const ROUTE = "src/app/api/memory/import/route.ts";
const RETOUCH = "src/components/images/photo-retouch.tsx";

const MUTANTS = [
    { name: "touching labels are left where they fall", file: LAYOUT, from: "    if (hit.length === 0) break;", to: "    break;", expect: "lays out with no label over another" },
    { name: "a fourth level of the map is kept", file: LESSON, from: "    if (depth > MAP_MAX_DEPTH) return [];", to: "    if (depth > MAP_MAX_DEPTH + 1) return [];", expect: "a fourth level is cut" },
    { name: "a camera label outranks an AI edit", file: PROV, from: 'found.has("ai-edited") ? "ai-edited" : found.has("camera") ? "camera"', to: 'found.has("camera") ? "camera" : found.has("ai-edited") ? "ai-edited"', expect: "a camera photo edited with AI reads as edited" },
    { name: "a generator's PNG settings are ignored", file: PROV, from: '    found.add("ai");\n  }', to: "  }", expect: "Stable Diffusion's settings in a PNG read as AI" },
    { name: "any voice will do", file: SPEAK, from: "  return same[0] ?? null;", to: "  return same[0] ?? voices[0] ?? null;", expect: "no voice for the language is none" },
    { name: "a GIF runs as long as the clip", file: GIF, from: "  const end = Math.min(clip.end, clip.start + GIF_MAX_SECONDS);", to: "  const end = clip.end;", expect: "a long clip stops at" },
    { name: "a password line is kept in memory", file: IMPORT, from: "  /(?<![\\p{L}\\p{N}])(?:password|passcode|passwd|pwd|pin|κωδικ|συνθηματικ)/iu,\n", to: "", expect: "secrets, numbers, contacts, duplicates and scraps are dropped" },
    { name: "save writes what the page sent, unchecked", file: ROUTE, from: "      const chosen = readChosen(body.facts);", to: "      const chosen = (Array.isArray(body.facts) ? body.facts : []) as { text: string; kind: \"fact\" | \"preference\" }[];", expect: "save writes only the re-checked lines" },
    { name: "the person cut keeps nothing when no one is found, but says nothing either", file: RETOUCH, from: '        onSay(t("background.noPerson"));\n        return;', to: "        return;", expect: "no person found says so" },
];

await runMutations({ name: "round-1222", gate: GATE, targets: [LAYOUT, LESSON, PROV, SPEAK, GIF, IMPORT, ROUTE, RETOUCH], mutants: MUTANTS });
