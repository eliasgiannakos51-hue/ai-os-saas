#!/usr/bin/env node
/*
 * CAN video-tool.test.mjs SEE A STORYBOARD TRUSTED, A SCRIPT IN AN SVG, A
 * PHOTO THAT WAS NEVER GIVEN, MOTION THAT DOES NOT MOVE, OR A VIDEO WITH
 * NO SWITCH?
 *
 * Run: node scripts/tests/video-tool.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/video-tool.test.mjs";
const BOARD = "src/lib/video/storyboard.ts";
const RENDER = "src/lib/video/render.ts";
const ROUTE = "src/app/api/video/compose/route.ts";
const PAGE = "src/app/dashboard/video-studio/page.tsx";

const MUTANTS = [
  { name: "an SVG is kept unchecked", file: BOARD, from: "        const svg = typeof y.svg === \"string\" && y.svg.length <= MAX_SCENE_SVG ? plainSvg(y.svg) : null;", to: "        const svg = typeof y.svg === \"string\" ? y.svg : null;", expect: "an SVG with a script is dropped" },
  { name: "a photo index past what was given is kept", file: BOARD, from: "        if (photo < 0 || photo >= photos) continue;", to: "        if (photo < 0) continue;", expect: "a photo the person did not give is dropped" },
  { name: "any colour string is kept", file: BOARD, from: 'const boardColour = (v: unknown, fallback: string) => (typeof v === "string" && COLOUR.test(v) ? v.toLowerCase() : fallback);', to: 'const boardColour = (v: unknown, fallback: string) => (typeof v === "string" ? v : fallback);', expect: "a colour that is not #rrggbb falls back" },
  { name: "the video has no length limit", file: BOARD, from: "scenes.length >= MAX_SCENES || total >= MAX_VIDEO_SECONDS) continue;", to: "false) continue;", expect: "at most" },
  { name: "an element shows before its moment", file: BOARD, from: "  if (since < 0) return { ...full, opacity: 0, chars: 0 };", to: "", expect: "before its moment an element is not seen" },
  { name: "nothing fades out at the end", file: BOARD, from: "  const out = Math.max(0, Math.min(1, (seconds - local) / 0.33));", to: "  const out = 1;", expect: "every element fades out" },
  { name: "the file prefers WebM over MP4", file: RENDER, from: '    ["video/mp4;codecs=avc1,mp4a.40.2", "mp4"],\n    ["video/mp4", "mp4"],\n', to: "", expect: "MP4 where the browser offers it" },
  { name: "the route runs without its switch", file: ROUTE, from: '  if (!(await isFeatureOn("video-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });\n', to: "", expect: "the switch is asked" },
  { name: "the page draws the tool for everyone", file: PAGE, from: '  if (await isFeatureOn("video-tool", user)) {', to: "  if (true) {", expect: "the page draws the tool only for whoever the switch is open to" },
  {
    name: "a hidden tab keeps recording a frozen picture",
    file: "src/lib/video/render.ts",
    from: "      if (recorder.state === \"recording\") recorder.pause();",
    to: "",
    expect: "a hidden tab pauses the recorder and the music",
  },
];

runMutations({ name: "video-tool", gate: GATE, targets: [BOARD, RENDER, ROUTE, PAGE], mutants: MUTANTS });
