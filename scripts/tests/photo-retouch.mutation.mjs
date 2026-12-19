#!/usr/bin/env node
/*
 * CAN photo-retouch.test.mjs SEE A RETOUCH THAT CHANGES THE ORIGINAL,
 * CLEARS THE SUBJECT, CALLS A BUSY BACKGROUND PLAIN, OR SENDS THE PHOTO?
 *
 * Run: node scripts/tests/photo-retouch.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/photo-retouch.test.mjs";
const LIB = "src/lib/images/retouch.ts";
const PANEL = "src/components/images/photo-retouch.tsx";
const SHELL = "src/components/images/image-shell.tsx";

const MUTANTS = [
  { name: "an edit changes the original in place", file: LIB, from: "const copy = (p: Pixels): Pixels => ({ data: new Uint8ClampedArray(p.data), width: p.width, height: p.height });", to: "const copy = (p: Pixels): Pixels => p;", expect: "the original is never changed in place" },
  { name: "black and white keeps a tint", file: LIB, from: "    if (style === \"bw\") d[i] = d[i + 1] = d[i + 2] = grey;", to: "    if (style === \"bw\") d[i] = d[i + 1] = grey;", expect: "black and white has no colour" },
  { name: "the median is a mean", file: LIB, from: "        out.data[(y * w + x) * 4 + k] = v[4];", to: "        out.data[(y * w + x) * 4 + k] = v.reduce((a, b) => a + b, 0) / 9;", expect: "a single speck is taken out" },
  { name: "a busy border is taken for a backdrop", file: LIB, from: "  if (keys.length < border.length * 0.6) return { pixels: out, cleared: 0 };", to: "", expect: "a busy background is mostly left alone" },
  { name: "the backdrop colour is cleared everywhere, not only from the border in", file: LIB, from: "      if (!seen[m] && isBackdrop(m * 4)) {", to: "      if (!seen[m]) {", expect: "the subject is kept whole" },
  { name: "the edge is cut hard", file: LIB, from: "      if (touches) d[n * 4 + 3] = 160;", to: "", expect: "its edge is soft, not cut" },
  { name: "a retouch is charged as a photo", file: SHELL, from: '      say("tool", retouchRef.current?.applyWords(text) === "done" ? t("retouch.done") : t("retouch.unknown"));\n      return;', to: '      say("tool", retouchRef.current?.applyWords(text) === "done" ? t("retouch.done") : t("retouch.unknown"));', expect: "a retouch needs no key and no credit" },
  { name: "undo is gone", file: PANEL, from: "onClick={() => setSteps((s) => s.slice(0, -1))}", to: "onClick={() => undefined}", expect: "every step can be undone" },
];

runMutations({ name: "photo-retouch", gate: GATE, targets: [LIB, PANEL, SHELL], mutants: MUTANTS });
