#!/usr/bin/env node
/*
 * CAN video-watch.test.mjs SEE A MADE-UP MOMENT SHOWN, A FRAME THAT IS NOT
 * A PICTURE SENT ON, OR A QUESTION TAKEN FOR AN EDIT? Each mutant brings
 * one back.
 *
 * Run: node scripts/tests/video-watch.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/video-watch.test.mjs";
const LIB = "src/lib/editing/watch.ts";
const ROUTE = "src/app/api/editing/watch/route.ts";
const SHELL = "src/components/editing/editing-shell.tsx";

const MUTANTS = [
  {
    name: "a moment outside the video is shown",
    file: LIB,
    from: "    .filter((m) => m.at >= 0 && m.at <= duration + 1 && m.what)",
    to: "    .filter((m) => m.what)",
    expect: "a moment outside the video is dropped as made up",
  },
  {
    name: "any picture passes as a frame",
    file: LIB,
    from: '!o.data.startsWith("/9j/") || ',
    to: "",
    expect: "a PNG is not",
  },
  {
    name: "the turn forgets to say the sound was not heard",
    file: LIB,
    from: "  parts.push(labels.noSound);\n",
    to: "",
    expect: "the turn always says the sound was not heard",
  },
  {
    name: "a question is read as an edit",
    file: SHELL,
    from: "    if (isWatchAsk(text)) return void watch(text);\n",
    to: "",
    expect: "a question goes to watch() before the edit words",
  },
  {
    name: "the request no longer asks for a model that can see",
    file: ROUTE,
    from: 'requires: ["tool_calling", "vision"],',
    to: 'requires: ["tool_calling"],',
    expect: "the request says it needs a model that can see",
  },
];

runMutations({ name: "video-watch", gate: GATE, targets: [LIB, ROUTE, SHELL], mutants: MUTANTS });
