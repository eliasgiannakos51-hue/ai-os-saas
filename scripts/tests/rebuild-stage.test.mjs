// REBUILD ON ITS APPROVED SCREEN: what an app does, in phases (src/lib/rebuild/functions.ts),
// that the second phase adds and takes nothing away, that going back takes with it what was
// added, what the trial of an app says (src/lib/rebuild/try-out.ts), and that the hand that
// tries it stands inside the seal.
//
// Run: node scripts/tests/rebuild-stage.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const F = await loadTs("src/lib/rebuild/functions.ts");
const T = await loadTs("src/lib/rebuild/try-out.ts");
const P = await loadTs("src/lib/rebuild/rebuild-plan.ts");
const L = await loadTs("src/lib/rebuild/rebuild-features.ts");
const H = await loadTs("src/lib/rebuild/rebuild-html.ts");
const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");
const fn = (label, on = true) => ({ label, note: `${label}!`, on });

console.log("\nin phases");
{
  const list = F.inPhases([fn("α"), fn("β", false), fn("γ"), fn("δ"), fn("ε"), fn("ζ"), fn("η")]);
  ok("the first four that were ticked now, the others next, the rest later", list.map((f) => `${f.label}${f.phase}`).join() === "α1,β0,γ1,δ1,ε1,ζ2,η2" && list.every((f) => !f.done), list);
  ok("a phase is what is not made of it yet", F.pending(list, 2).join() === "5,6" && F.pending(F.madeNow(list, [5]), 2).join() === "6");
  const later = F.madeNow(list, [1]);
  ok("one of «later» that was made is no longer later", later[1].done && later[1].phase === 2 && !later[5].done);
  const words = F.addWords(list, [5, 6]);
  ok("what is asked names them, and says that the rest stays", words.includes("- ζ: ζ!") && words.includes("- η: η!") && !words.includes("α!") && /now stays/.test(words), words);
  const read = F.readFunctions([{ label: "  Κράτηση \n online ", note: "x".repeat(300), phase: 7, done: "yes" }, { label: "κράτηση online" }, null, { label: "" }, ...Array.from({ length: 30 }, (_, i) => ({ label: `f${i}`, phase: 1, done: true }))]);
  ok("what is read back is bounded, one of each, and no phase is made up", read.length === F.MAX_FUNCTIONS && read[0].label === "Κράτηση online" && read[0].note.length === F.MAX_NOTE_CHARS && read[0].phase === 0 && read[0].done === false && read[1].label === "f0", read.slice(0, 2));
}

console.log("\nback, and forward again");
{
  const made = F.madeNow(F.inPhases([fn("α"), fn("β"), fn("γ"), fn("δ"), fn("ε"), fn("ζ, με κόμμα")]), [0, 1, 2, 3, 4]);
  const notes = ["ε", "build"];
  const before = F.afterRestore(made, notes, 1);
  ok("an earlier version has not what was added after it", before[4].done === false && before.slice(0, 4).every((f) => f.done), before);
  ok("and going forward brings it back", F.afterRestore(before, ["restore", "ε", "build"], 1)[4].done === true);
  ok("words changed in between take nothing away", F.afterRestore(made, ["πιο μεγάλα κουμπιά", "ε", "build"], 1)[4].done === true);
}

console.log("\nthe plan keeps them");
{
  const boxes = P.REBUILD_BOX_KINDS.map((kind) => ({ kind, text: kind })), functions = F.inPhases([fn("α"), fn("β", false)]);
  const plan = P.readPlan({ title: "Τ", boxes, functions });
  ok("read back with its functions, and a changed box leaves them", plan.functions.length === 2 && P.withBox(plan, "look", "μπλε").functions.length === 2);
  ok("a plan of before has none, and is a plan", P.readPlan({ title: "Τ", boxes }).functions === undefined);
  const parsed = L.parseFeatures({ features: ["Κράτηση", "κράτηση", "Email", 5, "Πίνακας"], notes: ["Ποιες μέρες", "διπλό", "Στον πελάτη", "x", 7] });
  ok("each note stays with its own label", parsed.features.join() === "Κράτηση,Email,Πίνακας" && parsed.notes.join("|") === "Ποιες μέρες|Στον πελάτη|", parsed);
  ok("labels alone are enough", L.parseFeatures({ features: ["Α"] }).notes.join() === "");
}

console.log("\ntried by itself");
{
  const said = T.readTry({ ionexaTry: true, token: "t", buttons: 14, forms: 3, fields: 6, errors: ["a  b", "a b", 4], blank: false }, "t");
  ok("only this trial's own answer counts", T.readTry({ ionexaTry: true, token: "other", buttons: 1 }, "t") === null && T.readTry("hi", "t") === null && said.buttons === 14 && said.errors.join() === "a b");
  ok("an error is trouble, a hang is trouble, an empty page is trouble, and none of them is none", !T.tryVerdict(said).ok && T.tryVerdict(null).hung && !T.tryVerdict(null).ok && !T.tryVerdict({ ...said, errors: [], blank: true }).ok && T.tryVerdict({ ...said, errors: [] }).ok);
  ok("numbers that are not numbers are none", T.readTry({ ionexaTry: true, token: "t", buttons: "many", forms: -3, fields: NaN }, "t").buttons === 0);
  const words = T.fixWords(T.tryVerdict(said));
  ok("what is asked to be put right is what happened, and nothing else is to change", words.includes("a b") && /Change nothing else/.test(words) && words.length <= 650 && T.fixWords(T.tryVerdict(null)).includes("stopped answering"));
  const hand = T.tryScript("tok<en");
  ok("the hand is one script, with nothing of the page in it", hand.startsWith("<script>") && hand.endsWith("</script>") && hand.match(/<script>/g).length === 1);
  const sealed = H.sealApp("<!doctype html><html><head><script>var app=1</script></head></html>", hand);
  ok("the seal comes first, then the hand, then the app", sealed.indexOf("Content-Security-Policy") > 0 && sealed.indexOf("Content-Security-Policy") < sealed.indexOf("ionexaTry") && sealed.indexOf("ionexaTry") < sealed.indexOf("var app=1"));
  ok("what a person sees and downloads has no hand in it", !/sealApp\([^)]*,/.test(code("src/components/rebuild/rebuild-stage.tsx")) && !/sealApp\([^)]*,/.test(code("src/app/api/rebuild/[id]/download/route.ts")));
  const frame = code("src/components/rebuild/use-try-out.ts");
  ok("it is tried where it is always run: sealed, and out of the page's reach", /setAttribute\("sandbox", APP_SANDBOX\)/.test(frame) && /e\.source === frame\.contentWindow/.test(frame) && /TRY_LIMIT_MS/.test(frame));
}

console.log("\nthe routes");
{
  const one = code("src/app/api/rebuild/[id]/route.ts"), all = code("src/app/api/rebuild/route.ts");
  ok("what is added is written from the plan on the server, never taken from the browser", /addWords\(plan\.functions \?\? \[\], adding\)/.test(one) && /!plan\.functions\[i\]\.done/.test(one));
  ok("nothing says that it is made before it is", /readFunctions\(body\.functions, MAX_FEATURE_CHARS\)\.map\(\(f\) => \(\{ \.\.\.f, done: false \}\)\)/.test(all) && /madeNow\(plan\.functions, pending\(plan\.functions, 1\)\)/.test(one));
  ok("the first phase is planned alone", /functions\.filter\(\(f\) => f\.phase === 1\)/.test(all));
  const page = code("src/app/dashboard/rebuild/page.tsx");
  ok("behind its switch, and the screen of before without it", /const stage = await isFeatureOn\("rebuild-stage", user\);/.test(page) && /\{stage \? <RebuildStage \{\.\.\.given\} \/> : <RebuildShell \{\.\.\.given\} \/>\}/.test(page));
}
process.exit(end() > 0 ? 1 : 0);
