#!/usr/bin/env node
/*
 * CAN games-stage.test.mjs SEE A PICTURE THAT BRINGS CODE WITH IT, AND A BROKEN GAME CALLED READY?
 *
 * Run: node scripts/tests/games-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const ART = "src/lib/games/game-art.ts";
const PLAY = "src/lib/games/play-test.ts";
const HTML = "src/lib/games/game-html.ts";

const MUTANTS = [
  { name: "any data: address is a picture", file: ART, from: "!DATA.test(r.data) || !side(r.width)", to: '!r.data.startsWith("data:") || !side(r.width)', expect: "not a page, not a drawing with code in it" },
  { name: "a stored row is believed", file: ART, from: "/^pic[1-9]$/.test(a.name) && ", to: "", expect: "a stored row that is not one is read as none" },
  { name: "the pictures stand before the seal", file: HTML, from: 'content="${GAME_CSP}">${first}`;', to: 'content="${GAME_CSP}">`;', expect: "the seal is first, the pictures after it" },
  { name: "a round of another test is heard", file: PLAY, from: "r.ionexaPlay !== true || r.token !== token", to: "r.ionexaPlay !== true", expect: "only a round of this very test is heard" },
  { name: "a game that hangs is clean", file: PLAY, from: "errors.length === 0 && hung === 0 && !blank", to: "errors.length === 0 && !blank", expect: "a round that never answered is a game that hangs" },
  { name: "no rounds at all is a pass", file: PLAY, from: "!blank && rounds.length > 0", to: "!blank", expect: "no rounds at all is not a pass" },
];

runMutations({ name: "games-stage", gate: "scripts/tests/games-stage.test.mjs", targets: [ART, PLAY, HTML], mutants: MUTANTS });
