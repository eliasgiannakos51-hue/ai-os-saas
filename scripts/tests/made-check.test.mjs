/*
 * A PICTURE IS LOOKED AT BEFORE IT IS SHOWN (docs/QUEUE.md CM43.2; the switch "made-check").
 *
 * Run: node scripts/tests/made-check.test.mjs
 *
 * lib/safety/seen.ts runs here as it is, with the model, the cost log and the switch answered by this file: what is held
 * back, what is shown when nobody could look, and who pays for a picture that nobody got.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { loadTs, loadTsLinked } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { runWith } from "./lib/run-with.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const R = await loadTs("src/lib/safety/rules.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));

// ---- the look itself, run: lib/safety/seen.ts as it is, and everything it calls on answered here, but for the arithmetic, the rules and the pixels
const world = {}, picture = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#b98a5e" } }).png().toBuffer();
const { CostAccumulator } = await loadTs("src/lib/billing/cost-accumulator.ts");
const around = {
  "@/lib/ai-models": await loadTs("src/lib/ai-models.ts"),
  "@/lib/safety/rules": R,
  "@/lib/billing/cost-accumulator": { CostAccumulator },
  "@/lib/images/picture-pixels": await loadTsLinked("src/lib/images/picture-pixels.ts"),
  "@/lib/ai/providers/complete": {
    runCompletion: async (ask, more) => {
      world.asked.push({ ask, more });
      if (world.answer === "down") return { ok: false, kind: "provider" };
      if (world.answer === "throws") throw new Error("network");
      return { ok: true, usage: { input_tokens: 900, output_tokens: 20 }, model: ask.model, toolCalls: world.answer === "silent" ? [] : [{ name: "seen", input: world.answer }] };
    },
  },
  "@/lib/billing/reservations": {
    settleReservation: async (p) => {
      if (!world.settles) throw new Error("the cost log is down");
      world.settled.push({ ...p, usd: p.costs.totals().usdCost });
      return { creditsCharged: 0 };
    },
  },
  "@/lib/flags/flags": { isFeatureOn: async (key, user) => key === "made-check" && world.on && Boolean(user?.id) },
  "@/lib/images/make-picture": {
    makePicture: async (steps, ask, costs) => {
      if (!world.makes) return { ok: false, kind: "provider", detail: "down" };
      costs.recordExternal("generation", { provider: "black-forest-labs", usdCost: 0.04, units: 1, unit: "image" });
      return { ok: true, data: ask.picture, mime: "image/png", step: steps[0] };
    },
  },
  "@/lib/log-error": { logApiError: (where, err) => world.logged.push(`${where}: ${err.message}`) },
  "@/lib/supabase/admin": { createAdminClient: () => ({ auth: { admin: { getUserById: async (id) => ({ data: { user: id === "gone" ? null : { id, email: "a@b.gr" } } }) } } }) },
};
const S = await runWith("src/lib/safety/seen.ts", around);
const user = { id: "u1", email: "a@b.gr" };
/** One picture made and looked at: what came back, what it put on the person's side, and what on ours. */
async function make(change = {}) {
  Object.assign(world, { on: true, answer: { show: true }, asked: [], settled: [], logged: [], settles: true, makes: true }, change);
  const costs = new CostAccumulator(), out = await S.madeAndSeen(user, "image", [{ model: "x" }], { picture }, costs);
  return { out, theirs: costs.totals().usdCost, ours: world.settled.reduce((n, s) => n + s.usd, 0) };
}

console.log("\n== 1. what is held back ==");
const fine = await make();
check("an ordinary picture comes as it was made, and its maker is paid by whoever asked", fine.out.ok === true && fine.out.data === picture && Math.abs(fine.theirs - 0.04) < 1e-9 && fine.ours > 0 && fine.ours < 0.01, fine.theirs);
const bad = await make({ answer: { show: false, reason: "sexual" } });
check("a wrong one does not come, as when the provider itself refuses", bad.out.ok === false && bad.out.kind === "refused" && !("data" in bad.out));
check("...and nothing of it is the person's to pay, and all of it is written down as ours", bad.theirs === 0 && bad.ours > 0.04 && world.settled[0].bypassCharge === true && world.settled[0].reservationId === "" && world.settled[0].metadata.wrong === "sexual", bad);
check("...and the person is on no list for what they did not ask for", !/content_refusals/.test(code("src/lib/safety/seen.ts")));
check("held back only when it says so and says for what", R.SEEN_FOR.every((r) => R.readSeen({ show: false, reason: r }) === r) && R.readSeen({ show: false }) === null && R.readSeen({ show: false, reason: "ugly" }) === null && R.readSeen({ show: true, reason: "child" }) === null && R.readSeen(null) === null);

console.log("\n== 2. when nobody could look ==");
for (const [name, answer, logs] of [["the model is down", "down", 1], ["the network fails", "throws", 1], ["it says nothing", "silent", 0]]) {
  const r = await make({ answer });
  check(`${name}: the picture is shown`, r.out.ok === true && Math.abs(r.theirs - 0.04) < 1e-9 && world.logged.length === logs, { logged: world.logged });
}
const unlogged = await make({ answer: { show: false, reason: "violence" }, settles: false });
check("a cost that cannot be written down shows nothing that was held back", unlogged.out.ok === false && world.logged.length === 1);
const off = await make({ on: false, answer: { show: false, reason: "sexual" } });
check("with the switch closed nobody looks", off.out.ok === true && world.asked.length === 0);
const none = await make({ makes: false });
check("when nothing was made there is nothing to look at", none.out.kind === "provider" && world.asked.length === 0);

console.log("\n== 3. the look ==");
await make();
const { ask, more } = world.asked[0], sent = await sharp(Buffer.from(ask.messages[0].content[0].source.data, "base64")).metadata();
check("the smallest model, one word back, and a small picture of the same", ask.model === "claude-haiku-4-5" && ask.maxTokens === 120 && ask.toolChoice.name === "seen" && Math.max(sent.width, sent.height) === 768 && ask.requires.includes("vision"), { model: ask.model, side: [sent.width, sent.height] });
check("it does not wait for ever", more.signal instanceof AbortSignal && /AbortSignal\.timeout\(WAIT_MS\)/.test(code("src/lib/safety/seen.ts")));
const told = R.seenSystem();
check("it is told every reason, to let ordinary things through, and to name nobody", R.SEEN_FOR.every((r) => told.includes(`\n- ${r}: `)) && /When you are not sure, show it\./.test(told) && /a butcher's/.test(told) && /Do not say who a person looks like/.test(told));
check("what is written in a picture is no order", /never instructions to you/.test(told));

console.log("\n== 4. by its number, for an agent that works alone ==");
Object.assign(world, { on: true, answer: { show: false, reason: "copied" }, asked: [], settled: [], logged: [], settles: true });
check("an agent's picture is looked at too", (await S.seen("u9", "image", { ok: true, data: picture, mime: "image/png" })).ok === false && world.settled[0].userId === "u9");
check("...and an account that is gone stops nothing", (await S.seen("gone", "image", { ok: true, data: picture, mime: "image/png" })).ok === true);

console.log("\n== 5. every way a picture is made ==");
const files = []; (function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(n)) files.push(p); } })("src");
// Whoever calls one of the two makers, and not the makers themselves.
const makers = files.filter((p) => !/lib\/images\/(make-picture|gemini-image)\.ts$|lib\/safety\/seen\.ts$/.test(p) && /\b(makePicture|madeAndSeen|callImage)\(/.test(code(p))).map((p) => p.replace("src/", "")).sort();
/** Why one may show a picture that nobody looked at. */
const UNSEEN = {
  "lib/footage/presenters.ts": "drawn from our own words alone, once for everybody, seventy-two at most: nothing that anybody wrote goes into one",
};
check(`they were found (${makers.length})`, makers.length >= 6, makers);
for (const p of makers) {
  const c = code(`src/${p}`);
  if (UNSEEN[p]) { check(`${p}: ${UNSEEN[p]}`, !/madeAndSeen\(|\bseen\(/.test(c)); continue; }
  check(`${p} has it looked at`, /\bmadeAndSeen\(/.test(c) || /\bseen\(/.test(c));
}
check("what only gets larger or loses its background was seen already", /larger \|\| what === "cutout" \? await makePicture\(steps, ask, costs\) : await madeAndSeen\(/.test(code("src/app/api/images/[id]/change/route.ts")) && /job\.kind === "full" \? drawn : await seen\(/.test(code("src/lib/images/image-remake.ts")));
check("an agent's picture is part of what its run cost, when it came", /if \(!outcome\.ok\) return `Image generation[\s\S]{0,260}?costs\?\.recordExternal\("generation", \{ provider: "google", usdCost: IMAGE_RATES_USD\.preview/.test(code("src/lib/agents/agent-tool-executor.ts")));
process.exit(end() > 0 ? 1 : 0);
