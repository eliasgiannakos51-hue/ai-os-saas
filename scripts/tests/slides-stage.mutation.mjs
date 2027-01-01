#!/usr/bin/env node
/*
 * CAN slides-stage.test.mjs SEE A DECK THAT LOSES A SLIDE, SOMEBODY ELSE'S
 * PHOTO, LETTERS TOO PALE TO READ, OR WORDS OFF THE SLIDE?
 *
 * Run: node scripts/tests/slides-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const HAND = "src/lib/presentations/by-hand.ts";
const THEMES = "src/lib/presentations/themes.ts";
const LAYOUT = "src/lib/presentations/layout.ts";

const MUTANTS = [
  { name: "a deck that lost a slide is saved", file: HAND, from: 'if (deck.slides.length !== sent) return { ok: false, reason: "lost_slides" };', to: "", expect: "a deck that would lose a slide on the way is refused" },
  { name: "somebody else's photo is kept", file: HAND, from: "!s.image.path.startsWith(`${userId}/`)", to: "!s.image.path.includes(`/`)", expect: "somebody else's photo is taken off" },
  { name: "the open slide changes under a move", file: HAND, from: "if (from < at && to >= at) return at - 1;", to: "if (from < at && to > at) return at - 1;", expect: "whatever moves where, the slide that was open stays open" },
  { name: "small print too pale to read", file: THEMES, from: 'muted: "75664F"', to: 'muted: "B5A890"', expect: "warm: headings, text and small print against the ground" },
  { name: "letters never get smaller", file: LAYOUT, from: "for (let size = max; size > min; size -= 0.5) {", to: "for (let size = max; size > max; size -= 0.5) {", expect: "a few words take the largest letters" },
  { name: "the switch off leaves the colours on", file: HAND, from: "void _worn;\n  return bare;", to: "void _worn;\n  return deck;", expect: "switch on: every deck has colours" },
];

runMutations({ name: "slides-stage", gate: "scripts/tests/slides-stage.test.mjs", targets: [HAND, THEMES, LAYOUT], mutants: MUTANTS });
