// THE IMAGE TOOL ON THE APPROVED SCREEN: which model makes a picture and what the button
// says it costs (src/lib/images/picture-models.ts), what the model is told
// (picture-words.ts), the words and logo on top (layers.ts) and the label inside the file
// (ai-mark.ts, read back by provenance.ts).
//
// Run: node scripts/tests/image-stage.test.mjs
import { readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import sharp from "sharp";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const M = await loadTs("src/lib/images/picture-models.ts");
const W = await loadTs("src/lib/images/picture-words.ts");
const L = await loadTs("src/lib/images/layers.ts");
const A = await loadTs("src/lib/images/ai-mark.ts");
const P = await loadTs("src/lib/images/provenance.ts");
const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");
const BOTH = { google: true, bfl: true };
const BFL = { google: false, bfl: true };
const GOOGLE = { google: true, bfl: false };
const NONE = { google: false, bfl: false };

console.log("\nwhich model, and the price on the button");
{
  const every = [];
  for (const keys of [BOTH, BFL, GOOGLE]) {
    for (const q of M.PICTURE_QUALITIES) for (const web of [false, true]) every.push([keys, `${q}${web ? " web" : ""}`, M.makeSteps(q, keys, web)]);
    for (const s of M.PICTURE_SIZES) every.push([keys, `final ${s}`, M.finalSteps(s, keys)], [keys, `upscale ${s}`, M.upscaleSteps(s, keys)]);
    every.push([keys, "cutout", M.cutoutSteps(keys)]);
  }
  ok("nobody pays more than the button said: no step that takes another's place costs more", every.every(([, , steps]) => steps.every((s) => s.usd <= steps[0].usd + 1e-9)), every.filter(([, , s]) => s.some((x) => x.usd > s[0].usd)));
  ok("a model is asked only when its key is set", every.every(([keys, , steps]) => steps.every((s) => keys[M.PICTURE_MODELS[s.model].provider])));
  ok("with either key alone every quality and every size can be made", every.every(([, name, steps]) => steps.length > 0 || name === "upscale 1K"), every.filter(([, , s]) => s.length === 0).map(([k, n]) => [k, n]));
  ok("with no key there is nothing to press", M.PICTURE_QUALITIES.every((q) => M.makeSteps(q, NONE).length === 0) && M.finalSteps("4K", NONE).length === 0);
  const usd = (q) => M.stepUsd(M.makeSteps(q, BOTH)[0]);
  ok("a better quality costs more", usd("draft") < usd("normal") && usd("normal") < usd("high") && usd("high") < usd("max"), M.PICTURE_QUALITIES.map(usd));
  ok("only what can look on the web is asked to", every.filter(([, n]) => n.endsWith("web")).every(([, , steps]) => steps.every((s) => s.web && M.PICTURE_MODELS[s.model].webUsd !== undefined)));
  ok("8K from a small picture is two pictures, and both are in the price", Math.abs(M.stepUsd(M.upscaleSteps("8K", GOOGLE)[0]) - (0.3402 + 0.0504)) < 1e-9 && M.upscaleSteps("8K", BFL)[0].double === true);
  const prices = M.picturePrices(BFL, (x) => Math.ceil(x * 100));
  ok("the screen's prices are the routes' prices", prices.make.draft[4] === Math.ceil(0.009 * 4 * 100) && prices.final["4K"] === Math.ceil(0.036 * 100) && prices.upscale["1K"] === null, prices);
  ok("what is not one of them is refused", ![..."x", "DRAFT", null, 2].some(M.isQuality) && !M.isSize("16K") && !M.isCount(3) && M.isCount(4));
}

console.log("\nwhat the model is told");
{
  const base = { description: "Ένα κουλούρι", style: "realistic", index: 0, count: 4, references: 0 };
  const all = [W.makePrompt(base), W.changePrompt("x"), W.areaPrompt("x"), W.backgroundPrompt("x")];
  ok("it never draws letters: they are layers", all.every((p) => /Do not draw any letters, words, numbers, logos, watermarks/.test(p)));
  ok("the person's words are there whole, and last", W.makePrompt(base).endsWith("Ένα κουλούρι") && W.changePrompt("πιο ζεστό φως").endsWith("πιο ζεστό φως"));
  ok("four variations are told to be four", new Set([0, 1, 2, 3].map((index) => W.makePrompt({ ...base, index }))).size === 4);
  ok("the product in the references is the same one", /exactly the same one/.test(W.makePrompt({ ...base, references: 2 })) && !/reference/i.test(W.makePrompt(base)));
  ok("a cut-out is never told a colour or a checkerboard", !/checker|white|solid/i.test(W.CUTOUT_PROMPT));
  ok("an advertisement leaves room for its words", /empty space/.test(W.makePrompt({ ...base, references: 1, ad: true })));
}

console.log("\nwords and a logo on top");
{
  const text = { id: "a", kind: "text", text: "Φρέσκο κάθε πρωί", x: 0.5, y: 0.1, size: 0.08, color: "#FFFFFF", bold: true, plate: false };
  ok("kept and read back", JSON.stringify(L.readLayers([text, { id: "b", kind: "logo", x: 0.9, y: 0.9, size: 0.2 }])) === JSON.stringify([{ ...text, color: "#ffffff" }, { id: "b", kind: "logo", x: 0.9, y: 0.9, size: 0.2 }]));
  for (const bad of [{ ...text, x: 2 }, { ...text, size: 9 }, { ...text, color: "red" }, { ...text, color: "#fff;x" }, { ...text, text: " " }, { ...text, text: "x".repeat(201) }, { ...text, id: "a b" }, { ...text, kind: "html" }, null]) ok(`not a layer: ${JSON.stringify(bad)?.slice(0, 46)}`, L.readLayers([bad]) === null);
  ok("two with one name, or too many, are refused", L.readLayers([text, text]) === null && L.readLayers(Array.from({ length: 13 }, (_, i) => ({ ...text, id: `l${i}` }))) === null);
  const wide = (s) => s.length * 10;
  ok("lines break between words, and a line of the person's own stays", JSON.stringify(L.linesOf("ένα δύο τρία\nτέσσερα", 80, wide)) === '["ένα δύο","τρία","τέσσερα"]', L.linesOf("ένα δύο τρία\nτέσσερα", 80, wide));
  const calls = [];
  const ctx = { save() {}, restore() {}, font: "", fillStyle: "", textAlign: "", textBaseline: "", shadowColor: "", shadowBlur: 0, measureText: (s) => ({ width: s.length * 10 }), fillText: (...a) => calls.push(["text", ...a]), fillRect: (...a) => calls.push(["rect", ...a]), drawImage: (...a) => calls.push(["logo", ...a.slice(1)]) };
  const small = (L.drawLayers(ctx, [text], { width: 400, height: 500 }, null, "Inter"), calls.pop());
  const large = (L.drawLayers(ctx, [text], { width: 4000, height: 5000 }, null, "Inter"), calls.pop());
  ok("it stands in the same place at any size", Math.abs(small[2] / 400 - large[2] / 4000) < 0.001 && Math.abs(small[3] / 500 - large[3] / 5000) < 0.001, [small, large]);
  ok("light letters get a dark ground and dark ones a light one", L.plateFor("#ffffff") === "dark" && L.plateFor("#111111") === "light");
}

console.log("\nmarked as AI-made, inside the file");
{
  const dots = { create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 120, b: 40 } } };
  for (const [name, bytes] of [["png", await sharp(dots).png().toBuffer()], ["jpeg", await sharp(dots).jpeg().toBuffer()]]) {
    const marked = A.markAiMade(bytes);
    ok(`${name}: the reader of such labels says AI made it`, P.readProvenance(marked).verdict === "ai", P.readProvenance(marked));
    ok(`${name}: …and no dot of it changed`, Buffer.compare(await sharp(Buffer.from(marked)).raw().toBuffer(), await sharp(bytes).raw().toBuffer()) === 0);
    ok(`${name}: an edited one says edited`, P.readProvenance(A.markAiMade(bytes, "edited")).verdict === "ai-edited");
    ok(`${name}: without the label it says nothing`, P.readProvenance(bytes).verdict === "unknown");
  }
  const meta = await sharp(Buffer.from(A.markAiMade(await sharp(dots).png().toBuffer()))).metadata();
  ok("another program finds the label where it belongs", Boolean(meta.xmp) && meta.xmp.toString("utf8").includes("trainedAlgorithmicMedia"));
  const png = Buffer.from(A.markAiMade(await sharp(dots).png().toBuffer()));
  const pieces = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) pieces.push([png.toString("latin1", at + 4, at + 8), crc32(png.subarray(at + 4, at + 8 + png.readUInt32BE(at))) === png.readUInt32BE(at + 8 + png.readUInt32BE(at))]);
  ok("every piece of the PNG passes its own check, the label's too", pieces.some(([n]) => n === "iTXt") && pieces.every(([, good]) => good), pieces);
  ok("what is no picture comes back as it was", Buffer.compare(Buffer.from(A.markAiMade(Buffer.from("hello"))), Buffer.from("hello")) === 0);
}

console.log("\nthe routes");
{
  const files = { pictures: "src/app/api/images/pictures/route.ts", change: "src/app/api/images/[id]/change/route.ts", brand: "src/app/api/images/brand/route.ts" };
  for (const [name, file] of Object.entries(files)) {
    const text = code(file);
    ok(`${name}: signed in, then the switch, before what was sent is read`, text.indexOf("getUser()") < text.indexOf('isFeatureOn("image-stage"') && (name === "brand" ? text.indexOf("await who()") < text.indexOf("request.json()") : text.indexOf('isFeatureOn("image-stage"') < text.indexOf("request.json()")));
  }
  const change = code(files.change);
  ok("the picture is claimed before it is changed, and let go whatever happens", change.indexOf("claimImage(") < change.indexOf("paidPicture<") && /finally \{\s*await releaseImage\(user\.id, id\);/.test(change));
  const paid = code("src/lib/images/paid-picture.ts");
  const spending = code("src/lib/images/image-access.ts").split("async function spendingAllowed(")[1] ?? "";
  ok("the breaker and the ceiling are asked before a picture is paid for, and the credits are held before it is made", paid.indexOf("await spendingAllowed(") > 0 && paid.indexOf("await spendingAllowed(") < paid.indexOf("await reserveCredits(") && paid.indexOf("await reserveCredits(") < paid.indexOf("await p.run(") && /^[^\n]*\n\s*const breaker = await checkAiCallAllowed\(/.test(spending));
  ok("both stores put the label in", /markAiMade\(result\.data\)/.test(change) && /markAiMade\(one\.data\)/.test(code(files.pictures)));
  ok("a model's answer never lands outside the painted area", /result = await insideOnly\(source\.data, made\.data/.test(change));
  const make = code("src/lib/images/make-picture.ts");
  ok("a picture is fetched only from the provider's own addresses", /url\.protocol === "https:" && \(url\.hostname === "bfl\.ai" \|\| url\.hostname\.endsWith\("\.bfl\.ai"\)\)/.test(make) && /redirect: "error"/.test(make));
  ok("a declined picture is not taken to somebody else", /if \(out\.kind !== "provider"\) return out;/.test(make));
  ok("the tests' own addresses are never read on Vercel", /!process\.env\.VERCEL && \/\^http:\\\/\\\/127/.test(make));
}
process.exit(end() > 0 ? 1 : 0);
