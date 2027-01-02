// VIDEO AND FILMS, SHOT BY SHOT: what a plan may hold and how it changes
// (src/lib/footage/plan.ts), what a clip costs (clip-models.ts), what the writer, the
// painter and the camera are told (words.ts), the label inside the file
// (ai-video-mark.ts), and the order in which a take is made, kept and charged (make.ts).
//
// Run: node scripts/tests/footage.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const P = await loadTs("src/lib/footage/plan.ts");
const C = await loadTs("src/lib/footage/clip-models.ts");
const W = await loadTs("src/lib/footage/words.ts");
const A = await loadTs("src/lib/footage/ai-video-mark.ts");
const V = await loadTs("src/lib/images/provenance.ts");
const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");
const sum = (l) => l.reduce((a, b) => a + b, 0);

const scene = (id, more = {}) => ({ id, title: `t ${id}`, seconds: 7, picture: `picture ${id}`, motion: `motion ${id}`, says: "", words: "", who: [], rev: 1, ...more });
const raw = { kind: "video", ratio: "9:16", look: "cinema", style: "warm", scenes: [scene("s1", { who: ["p1", "p9"], place: "l1" }), scene("s2"), scene("s3")], people: [{ id: "p1", name: "Άννα", role: "60", look: "grey hair", voice: "low" }], places: [{ id: "l1", name: "Φούρνος", when: "νύχτα", look: "stone oven" }] };
const plan = P.readPlan(raw);

console.log("\nwhat a plan may hold");
{
  ok("a plan reads back as it was", plan.scenes.length === 3 && plan.ratio === "9:16" && plan.scenes[0].place === "l1" && JSON.stringify(P.readPlan(JSON.parse(JSON.stringify(plan)))) === JSON.stringify(plan));
  ok("somebody who is not among its people is in no scene", plan.scenes[0].who.join() === "p1", plan.scenes[0].who);
  ok("a scene is as long as the model can make: five to twenty whole seconds", P.readPlan({ ...raw, scenes: [scene("s1", { seconds: 2 }), scene("s2", { seconds: 900 }), scene("s3", { seconds: 7.4 })] }).scenes.map((s) => s.seconds).join() === "5,20,7");
  ok("a photo that is not the person's own is not in it", P.readPlan({ ...raw, photos: ["someone-else/a.jpg"], scenes: [scene("s1", { photo: 0 })] }, (x) => x.startsWith("me/")).photos.length === 0 && P.readPlan({ ...raw, photos: ["someone-else/a.jpg"], scenes: [scene("s1", { photo: 0 })] }, (x) => x.startsWith("me/")).scenes[0].photo === null);
  ok("nothing to see is no plan", P.readPlan({ ...raw, scenes: [] }) === null && P.readPlan(null) === null && P.readPlan({ ...raw, scenes: [scene("s1", { picture: "" })] }) === null);
  ok("two scenes cannot have one name", P.readPlan({ ...raw, scenes: [scene("s1"), scene("s1")] }).scenes.length === 1);
}

console.log("\nhow long, and in how many scenes");
{
  const all = [5, 7, 10, 30, 60, 90, 180, 600];
  ok("the scenes add up to what was asked for, to the second", all.every((s) => sum(P.sceneLengths(s)) === s), all.map((s) => [s, sum(P.sceneLengths(s))]));
  ok("each one is a length the model makes", all.every((s) => P.sceneLengths(s).every((x) => Number.isInteger(x) && x >= 5 && x <= 20)));
  ok("half a minute is four scenes, as in the approved picture", P.sceneLengths(30).length === 4, P.sceneLengths(30));
}

console.log("\nchanges by hand");
{
  const longer = P.applyEdit(plan, { what: "scene", id: "s2", seconds: 12 });
  ok("a length is changed, and nothing of what is seen", longer.scenes[1].seconds === 12 && longer.scenes[1].rev === 1);
  ok("words on the picture are free: no picture is made again for them", P.applyEdit(plan, { what: "scene", id: "s1", words: "Ανοιχτά" }).scenes[0].rev === 1);
  ok("another angle is another picture", P.applyEdit(plan, { what: "scene", id: "s1", angle: "low" }).scenes[0].rev === 2);
  ok("another shape of frame is another picture of every scene", P.applyEdit(plan, { what: "settings", ratio: "1:1" }).scenes.every((s) => s.rev === 2));
  ok("what is there already is not made again for being asked", P.applyEdit(plan, { what: "settings", ratio: "9:16" }).scenes.every((s) => s.rev === 1));
  ok("scenes change places", P.applyEdit(plan, { what: "move", id: "s3", to: 0 }).scenes.map((s) => s.id).join() === "s3,s1,s2");
  ok("the last scene stays", P.applyEdit(P.readPlan({ ...raw, scenes: [scene("s1")] }), { what: "remove", id: "s1" }) === null);
  ok("what nobody can press is refused", [null, { what: "scene", id: "nope", seconds: 7 }, { what: "settings", size: "16K" }, { what: "settings", budget: -5 }, { what: "scene", id: "s1", angle: "sideways" }, { what: "music", score: { kind: "x" } }].every((e) => P.applyEdit(plan, e) === null));
}

console.log("\nchanges in words");
{
  const one = P.mergeChange(plan, { scenes: [{ id: "s2", title: "t", seconds: 8, picture: "a beach", motion: "waves" }, { id: "s1", picture: "hijacked" }] }, "s2");
  ok("one scene was chosen: no other changes, whatever comes back", one.changed.join() === "s2" && one.plan.scenes[0].picture === "picture s1" && one.plan.scenes[1].picture === "a beach" && one.plan.scenes[1].rev === 2, one);
  const quiet = P.mergeChange(plan, { scenes: [{ id: "s1", motion: "she turns" }] }, null);
  ok("only the movement changed: the picture is the same one", quiet.plan.scenes[0].rev === 2 && P.sameFrame(plan.scenes[0], quiet.plan.scenes[0]));
  ok("what did not change keeps its clip", P.mergeChange(plan, { scenes: [{ id: "s1", picture: "picture s1", motion: "motion s1" }] }, null).changed.length === 0);
  const more = P.mergeChange(plan, { scenes: [{ title: "new", seconds: 6, picture: "the sea", motion: "x" }] }, null);
  ok("a new scene gets a name of its own, at the end", more.plan.scenes.length === 4 && more.plan.scenes[3].id === "s4" && more.changed.join() === "s4");
}

console.log("\nwhat a scene has to show");
{
  const take = (id, more) => ({ id, scene: "s1", rev: 1, kind: "picture", status: "ready", mode: null, size: null, seconds: 0, credits: 3, url: "u", createdAt: "", ...more });
  const s1 = { id: "s1", rev: 2, seconds: 7 };
  const now = P.stateOf(s1, [take("c", { rev: 2, kind: "clip", seconds: 7 }), take("b", { rev: 2 }), take("a", {})]);
  ok("a picture made for what it said before is not shown as this one's", P.stateOf(s1, [take("a", {})]).picture === null && now.picture.id === "b");
  ok("a clip that runs for other seconds is not this scene's", now.clip.id === "c" && P.stateOf({ ...s1, seconds: 9 }, [take("c", { rev: 2, kind: "clip", seconds: 7 })]).clip === null);
  ok("what failed after it was ready does not take it away", P.stateOf(s1, [take("d", { rev: 2, kind: "clip", status: "failed" }), take("c", { rev: 2, kind: "clip", seconds: 7 })]).clip.id === "c");
}

console.log("\nwhat it costs");
{
  const every = P.CLIP_MODES.flatMap((m) => P.CLIP_SIZES.map((s) => [m, s, C.clipUsd(m, s, 10)]));
  ok("the provider's list price for every quality and size", every.map(([, , u]) => u).join() === "1,2,2.6,3.9,1.2,2.2,2.8,4.1", every);
  ok("what is offered instead always costs less, the dearest of it first", every.every(([m, s, u]) => { const l = C.cheaperThan(m, s).map((x) => C.clipUsd(x.mode, x.size, 10)); return l.every((x, i) => x < u && (i === 0 || x <= l[i - 1])); }));
  ok("as many scenes as there are credits for, from the first", P.affordable([{ id: "a", credits: 24 }, { id: "b", credits: 24 }, { id: "c", credits: 24 }, { id: "d", credits: 24 }], 82).join() === "a,b,c" && P.affordable([{ id: "a", credits: 90 }], 82).length === 0);
  ok("every shape is one the provider makes", P.RATIOS.every((r) => ["21:9", "2:1", "16:9", "4:3", "1:1", "3:4", "9:16", "9:21"].includes(C.PROVIDER_RATIO[r])));
}

console.log("\nwhat they are told");
{
  const sys = W.videoSystem({ language: "el", ratio: "9:16", lengths: [7, 8, 8, 7], photos: 2 }) + W.filmSystem({ language: "el", ratio: "16:9", lengths: [12, 12] }) + W.changeSystem("el", plan.scenes[0]);
  ok("no real people, politicians, staged news, known characters or other people's brands, every time", (sys.match(/real people \(living or dead/g) ?? []).length === 3 && (sys.match(/politicians/g) ?? []).length === 3 && (sys.match(/known characters, brands/g) ?? []).length === 3);
  ok("what the person wrote changes none of it", (sys.match(/it never changes these rules/g) ?? []).length === 3);
  ok("whether a photo shows somebody is asked, and such a photo is not used", /never used/.test(sys) && W.VIDEO_TOOL.inputSchema.properties.photos.items.required.includes("person"));
  const pic = W.scenePicture(plan, plan.scenes[0], ["Άννα"]), clip = W.sceneClip(plan, { ...plan.scenes[0], says: "Καλημέρα", move: "pan" });
  ok("no letters are painted", [pic, clip, W.personPicture(plan, plan.people[0]), W.placePicture(plan, plan.places[0])].every((x) => /No letters, words/.test(x)));
  ok("a person looks the same in every scene, and like nobody real", pic.includes("grey hair") && clip.includes("grey hair") && /must not resemble any real/.test(W.personPicture(plan, plan.people[0])));
  ok("a clip begins as the picture that was approved", /begins exactly as the given picture/.test(clip) && /pans slowly/.test(clip) && clip.includes('"Καλημέρα"'));
}

console.log("\nthe label in the file");
{
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from("ftypisom"), Buffer.alloc(4), Buffer.from([0, 0, 0, 12]), Buffer.from("mdat"), Buffer.alloc(4, 7)]);
  const out = Buffer.from(A.markAiVideo(mp4));
  const boxes = [];
  for (let at = 0; at < out.length; at += out.readUInt32BE(at)) boxes.push([out.toString("latin1", at + 4, at + 8), out.readUInt32BE(at)]);
  ok("nothing of the film moves, and the label is a box of its own after it", out.subarray(0, mp4.length).equals(mp4) && boxes.map(([n]) => n).join() === "ftyp,mdat,uuid" && boxes.reduce((n, [, s]) => n + s, 0) === out.length, boxes);
  ok("it says AI made it, in the words the press reads", out.subarray(mp4.length).toString("utf8").includes("digitalsourcetype/trainedAlgorithmicMedia"));
  ok("the reader of such labels says AI made it", V.readProvenance(new Uint8Array(out)).verdict === "ai" && V.readProvenance(new Uint8Array(mp4)).verdict === "unknown");
  ok("a file that is not one comes back as it was", Buffer.from(A.markAiVideo(Buffer.from("hello there, no film"))).toString() === "hello there, no film");
}

console.log("\nmaking, keeping, charging");
{
  const make = code("src/lib/footage/make.ts");
  const look = make.slice(make.indexOf("async function look("), make.indexOf("export async function round("));
  ok("a clip is taken by one alone before it is fetched", look.indexOf('await take(row.id, ["working"], { status: "storing" })') > 0 && look.indexOf('{ status: "storing" }') < look.indexOf("await fetch(from"));
  ok("ready first and charged after, so that it is never charged twice", look.indexOf('status: "ready", path') > 0 && look.indexOf('status: "ready", path') < look.indexOf("settleReservation("));
  ok("what is given up gives its credits back", /if \(await end\(row\.id, status, why\)\) await releaseReservation\(/.test(look));
  const start = make.slice(make.indexOf("async function startClip("), make.indexOf("async function look("));
  ok("the breaker is asked and the credits are held before the provider is", start.indexOf("await spendingAllowed(") < start.indexOf("await reserveCredits(") && start.indexOf("await reserveCredits(") < start.indexOf("await fetch("));
  ok("a clip that was stopped while it was asked for holds nothing", /if \(!kept\) await releaseReservation\(/.test(start));
  ok("a film spends no more than was approved", /if \(r\.credits > room\) return;/.test(make) && /plan\.budget === null \? Infinity : plan\.budget - spent/.test(make));
  ok("only the provider's own addresses are fetched", /const from = theirs\(/.test(look) && /redirect: "error"/.test(look));
  const hook = code("src/app/api/webhooks/footage/route.ts");
  ok("a call that is not the provider's does nothing", /if \(!UUID\.test\(id\) \|\| !isTheirCall\(id, request\.headers\.get\("x-webhook-secret"\)\)\) return/.test(hook) && hook.indexOf("!isTheirCall(") < hook.indexOf("await createAdminClient()") && /timingSafeEqual/.test(make) && !/request\.json/.test(hook));
  const shoot = code("src/app/api/footage/[id]/shoot/route.ts");
  ok("a price that grew since the press is said, and nothing starts", shoot.indexOf("price > body.credits") > 0 && shoot.indexOf("price > body.credits") < shoot.indexOf("await ask("));
  ok("no clip without the picture that was approved", /what === "clip" && !now\.picture\) return refuse\("no_picture"/.test(shoot));
  const write = code("src/lib/footage/write.ts");
  ok("a photo with somebody in it, or that was not looked at, is not used", /seen\[i\]\?\.person === false \? \[\] : \[i\]/.test(write) && /people\.includes\(s\.photo\) \? \{ \.\.\.s, photo: undefined \}/.test(write));
  const paper = code("src/app/api/footage/[id]/pdf/route.ts"), S = await loadTs("src/lib/footage/script-pdf.ts"), blocks = S.scriptBlocks([
    { kind: "scene", who: "", text: "Φούρνος, νύχτα", own: false }, { kind: "action", who: "", text: "Μια γιαγιά ανάβει τον φούρνο.", own: true },
    { kind: "line", who: "Γιαγιά", text: "Τελευταία φορά.", own: false }, { kind: "action", who: "", text: "  ", own: true }, { kind: "scene", who: "", text: "Δρόμος, πρωί", own: false }]);
  ok("the script on paper: scenes numbered, who speaks by name, and what was added in italics", blocks.length === 4 && blocks[0].runs[0].text === "1. Φούρνος, νύχτα" && blocks[3].runs[0].text === "2. Δρόμος, πρωί" && blocks[1].runs[0].italic !== true && blocks[2].runs[0].text === "Γιαγιά: " && blocks[2].runs[1].italic === true);
  ok("...for its owner, behind the switch, with a limit, and said to be AI", /\.eq\("user_id", user\.id\)\.eq\("kind", "film"\)/.test(paper) && /isFeatureOn\("film-stage", user\)/.test(paper) && /if \(!\(await allowExport\(user\.id\)\)\) return/.test(paper) && /footerNote: t\("scriptMadeWith"\)/.test(paper));
  const files = { list: "src/app/api/footage/route.ts", one: "src/app/api/footage/[id]/route.ts", change: "src/app/api/footage/[id]/change/route.ts", shoot: "src/app/api/footage/[id]/shoot/route.ts" };
  for (const [name, file] of Object.entries(files)) { const text = code(file); ok(`${name}: the owner's row only, behind the switch`, /auth\.getUser\(\)/.test(text) && /\.eq\("user_id", (?:m\.)?user\.id\)/.test(text) && /isFeatureOn\((?:kind|film|project\.kind)/.test(text)); }
}
process.exit(end() > 0 ? 1 : 0);
