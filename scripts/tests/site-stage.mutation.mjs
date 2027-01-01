#!/usr/bin/env node
/*
 * CAN THE GATE OF SITE'S LAST PIECES SEE A PAGE CHANGED THAT WAS ONLY MEANT TO MOVE, OR A DRAFT SHOWN WITHOUT ITS SEAL?
 *
 * Run: node scripts/tests/site-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const MOVES = "src/lib/website-builder/site-motion.ts";
const EYE = "src/lib/website-builder/site-check.ts";
const TOKEN = "src/lib/publishing/preview-link.ts";
const SHOWN = "src/app/preview/[token]/[[...page]]/route.ts";
const MOTION = "src/app/api/websites/[id]/motion/route.ts";
const LINK = "src/app/api/websites/[id]/preview-link/route.ts";
const SHELL = "src/components/website-builder/website-shell.tsx";
const HEADERS = "next.config.mjs";
const FRAME = "src/components/website-builder/use-site-check.ts";

const MUTANTS = [
  { name: "one part pressed moves the whole site", file: MOVES, from: "part === null || part === i ? way : m", to: "way", expect: "one part alone, the one that was pressed" },
  { name: "a second way is added to the first", file: MOVES, from: '.replace(MARK, "")', to: "", expect: "changed again it is changed, not added to" },
  { name: "the old style stays in the page", file: MOVES, from: '  out = out.replace(STYLE, "");\n', to: "", expect: "the page itself is otherwise as it was" },
  { name: "every way's rules are written, used or not", file: MOVES, from: "SITE_MOTIONS.filter((w) => (used as string[]).includes(w))", to: 'SITE_MOTIONS.filter((w) => w !== "none")', expect: "each with its own rules and nobody else's" },
  { name: "it moves for those who asked that it does not", file: MOVES, from: "@media (prefers-reduced-motion:no-preference){", to: "@media all{", expect: "who asked for less movement gets none of it" },
  { name: "any frame may answer for the look", file: EYE, from: " || r.token !== token", to: "", expect: "only this look's own answer" },
  { name: "what was seen on the phone alone is said of both", file: EYE, from: 'where: a && b ? "both" : a ? "phone" : "computer"', to: 'where: "both"', expect: "the same thing on both is said once, and where" },
  { name: "the eye stands behind the page", file: EYE, from: "`${doctype[0]}${eye}${html.slice(doctype[0].length)}`", to: "`${html}${eye}`", expect: "the eye stands first" },
  { name: "the frame gets a door to this origin", file: EYE, from: 'CHECK_SANDBOX = "allow-scripts"', to: 'CHECK_SANDBOX = "allow-scripts allow-same-origin"', expect: "in a frame with no door to this origin" },
  { name: "a link never stops", file: TOKEN, from: " || body.readUInt32BE(16) * 1000 <= now", to: "", expect: "a link is signed, lasts seven days" },
  { name: "a draft that fails the scan is shown", file: SHOWN, from: ".length > 0) return gone();\n    return new Response(html", to: ".length > 999) return gone();\n    return new Response(html", expect: "it is scanned like a published page" },
  { name: "a draft is kept by the edge", file: SHOWN, from: '"Cache-Control": "private, no-store", ', to: "", expect: "kept by no cache and by no search engine" },
  { name: "the app's own headers are laid over the draft's", file: HEADERS, from: "s/|a/|preview/", to: "s/|a/", expect: "the app's own looser headers are kept off it" },
  { name: "anybody's site can be moved", file: MOTION, from: '.eq("id", id).eq("user_id", user.id).maybeSingle()', to: '.eq("id", id).maybeSingle()', expect: "the site is read as the caller's own" },
  { name: "moving it keeps no version", file: MOTION, from: 'from("website_versions").insert(', to: 'from("website_versions").upsert(', expect: "keeps a version" },
  { name: "the link is given without the switch", file: LINK, from: 'isFeatureOn("site-stage", user)', to: 'isFeatureOn("translate", user)', expect: "both behind the switch" },
  { name: "only the chosen part is put right", file: SHELL, from: "const part = wholePage ? null : chosen;", to: "const part = chosen;", expect: "the whole page is what is put right" },
];

runMutations({ name: "site-stage", gate: "scripts/tests/site-stage.test.mjs", targets: [MOVES, EYE, TOKEN, SHOWN, MOTION, LINK, SHELL, FRAME, HEADERS], mutants: MUTANTS });
