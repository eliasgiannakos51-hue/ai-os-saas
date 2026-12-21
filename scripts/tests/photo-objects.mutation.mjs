#!/usr/bin/env node
/*
 * CAN photo-objects.test.mjs SEE A FILL THAT COPIES FROM THE OBJECT ITSELF,
 * ONE THAT IS NOT REPEATABLE, ONE THAT TAKES ANY PATCH,
 * AN OBJECT DRAWN AT THE WRONG SIZE, OR A STROKE THAT IS NEVER LIMITED?
 * Each mutant brings one back.
 *
 * Run: node scripts/tests/photo-objects.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/photo-objects.test.mjs";
const LIB = "src/lib/images/objects.ts";
const PAGE = "src/components/images/photo-retouch.tsx";
const WORDS = "src/lib/images/retouch.ts";

const MUTANTS = [
  {
    name: "the fill copies from patches that still hold the object",
    file: LIB,
    from: "for (let x = R; x < w - R; x++) if (paintedIn(x - R, y - R, x + R, y + R) === 0) sources.push(y * w + x);",
    to: "for (let x = R; x < w - R; x++) sources.push(y * w + x);",
    expect: "no pixel of the figure is left",
  },
  {
    name: "the search is not seeded, so the same stroke gives a different picture",
    file: LIB,
    from: "  const random = rng(seed);",
    to: "  const random = Math.random;",
    expect: "the same stroke gives the same picture",
  },
  {
    name: "the search keeps its first random patch",
    file: LIB,
    from: "      if (c < bestCost) {",
    to: "      if (c < 0) {",
    expect: "the filled area is close to the true beach",
  },
  {
    name: "the object is drawn at its own size, not the size asked",
    file: LIB,
    from: "  const scale = width / obj.width;",
    to: "  const scale = 1;",
    expect: "it is drawn at the width asked",
  },
  {
    name: "a stroke of any size is filled",
    file: PAGE,
    from: '    if (painted > MAX_FILL_PIXELS) return onSay(t("objects.tooLarge"));\n',
    to: "",
    expect: "a stroke too large for the device is refused",
  },
  {
    name: "«σβήσε» is not read as a request to erase",
    file: WORDS,
    from: '  if (/σβήσ|σβησ|αφαίρεσ|βγάλ|εξαφάνισ|erase|remove|get rid/.test(t)) return { kind: "erase" };\n',
    to: "",
    expect: "«σβήσε τον άνθρωπο» opens the brush",
  },
];

await runMutations({ name: "photo-objects", gate: GATE, targets: [LIB, PAGE, WORDS], mutants: MUTANTS });
