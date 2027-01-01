/*
 * THE PERSON'S PICTURES IN A GAME, ITS PARTS, AND THE HAND THAT PLAYS IT
 * (src/lib/games/game-art.ts, game-plan.ts partMessage, play-test.ts).
 *
 * Run: node scripts/tests/games-stage.test.mjs
 *
 * The hand itself is played in a real frame by
 * scripts/tests/games-stage.prodtest.mjs; here are its verdicts and what may
 * travel inside a game's file.
 */
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const A = await loadTs("src/lib/games/game-art.ts");
const P = await loadTs("src/lib/games/play-test.ts");
const G = await loadTs("src/lib/games/game-plan.ts");
const { sealGame, GAME_CSP } = await loadTs("src/lib/games/game-html.ts");
const { ok, end } = tally();
const data = "data:image/png;base64,iVBORw0KGgo=";
const pic = (more = {}) => ({ label: "καλάθι.png", width: 320, height: 160, data, ...more });

console.log("\n== what may be a picture ==");
const first = A.acceptArt(pic(), []);
ok("a small picture is taken, and its name is given here", first?.name === "pic1" && first.label === "καλάθι.png" && A.acceptArt(pic({ name: "window" }), []).name === "pic1");
ok("a name that was freed is used again, two never share one", A.acceptArt(pic(), [{ ...first, name: "pic2" }]).name === "pic1" && A.acceptArt(pic(), [first]).name === "pic2");
ok("not a page, not a drawing with code in it, not an address, not one too large", [pic({ data: "data:text/html;base64,AAAA" }), pic({ data: "data:image/svg+xml;base64,AAAA" }), pic({ data: "https://evil.example/a.png" }), pic({ data: `${data}"><script>` }), pic({ data: `data:image/png;base64,${"A".repeat(A.MAX_ART_CHARS)}` }), pic({ width: 5000 }), pic({ height: 0 }), null].every((p) => A.acceptArt(p, []) === null));
ok("four at most", A.acceptArt(pic(), [1, 2, 3, 4].map((n) => ({ ...first, name: `pic${n}` }))) === null);
ok("a stored row that is not one is read as none", A.readArt("x").length === 0 && A.readArt([{ name: "constructor", data }, { name: "pic1", data: "javascript:1" }, first]).length === 1);

console.log("\n== in the game's file ==");
const sealed = sealGame("<!DOCTYPE html><html><body><script>play()</script></body></html>", A.artScript([{ ...first, label: "</script><script>alert(1)</script>" }]));
ok("the seal is first, the pictures after it, the game's own code last", sealed.indexOf(GAME_CSP) < sealed.indexOf("window.GAME_ART") && sealed.indexOf("window.GAME_ART") < sealed.indexOf("play()") && sealed.startsWith("<!DOCTYPE html><meta"));
ok("nothing of a file's name is written into it", !sealed.includes("alert(1)"));
ok("no pictures, no change: the file is the one of before", sealGame("<html></html>") === sealGame("<html></html>", A.artScript([])));
const rule = A.artRule([first]);
ok("the model is told the name and the size and not one byte", rule.includes("GAME_ART.pic1 (320x160") && !rule.includes("base64") && A.artRule([]) === "");

console.log("\n== one part ==");
const plan = { title: "α", boxes: G.GAME_BOX_KINDS.map((kind) => ({ kind, text: `το ${kind}` })) };
const part = G.partMessage(plan, "levels", "<html>ΠΑΙΧΝΙΔΙ</html>", "πέντε πίστες", "el", rule);
ok("the part, the game and the words all go, and no other part does", part.includes("its levels") && part.includes("το levels") && !part.includes("το rules") && part.includes("ΠΑΙΧΝΙΔΙ") && part.includes("πέντε πίστες") && part.includes("GAME_ART.pic1"));
ok("what the person wrote is fenced as data", part.indexOf("UNTRUSTED") < part.indexOf("πέντε πίστες"));

console.log("\n== what the hand says ==");
const good = { errors: [], drawn: true, frameMs: 1 };
const token = "t1";
const say = (more) => ({ ionexaPlay: true, token, errors: [], drawn: true, frameMs: 1, ...more });
ok("only a round of this very test is heard", P.readRound(say(), token) !== null && P.readRound(say({ token: "t2" }), token) === null && P.readRound("hello", token) === null && P.readRound({ token, drawn: true }, token) === null);
ok("what a game says is data: cut, counted, never anything but words", (() => { const r = P.readRound(say({ errors: ["x".repeat(900), 7, { a: 1 }, "x".repeat(900), "β", "γ", "δ", "ε", "ζ"] }), token); return r.errors.length === 5 && r.errors[0].length === 200 && r.errors.every((e) => typeof e === "string"); })());
ok("twenty clean rounds are clean", P.verdictOf(Array(20).fill(good)).ok);
ok("one error in one of twenty is an error", !P.verdictOf([...Array(19).fill(good), { ...good, errors: ["boom"] }]).ok);
ok("a round that never answered is a game that hangs", (() => { const v = P.verdictOf([good, null]); return !v.ok && v.hung === 1; })());
ok("nothing drawn in any round is a blank game; in one of them it is not", P.verdictOf(Array(3).fill({ ...good, drawn: false })).blank && !P.verdictOf([good, { ...good, drawn: false }]).blank);
ok("no rounds at all is not a pass", !P.verdictOf([]).ok);
const words = P.repairWords(P.verdictOf([{ ...good, errors: ["boom ".repeat(200)] }, null]));
ok("what is asked to be put right says what happened, and fits the change it is sent as", words.includes("boom") && words.includes("1 of 2") && words.length <= G.MAX_INSTRUCTION_CHARS);
ok("the hand is a script that parses, and each round plays another way", (() => { const js = (seed) => P.playScript(token, seed).replace(/^<script>|<\/script>$/g, ""); new Function(js(1)); return js(1) !== js(2) && !js(1).includes("</script"); })());
process.exit(end() > 0 ? 1 : 0);
