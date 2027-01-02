/*
 * A BIG JOB IN CODING, DIVIDED AMONG HELPERS (docs/QUEUE.md CD52; the switch "coding-helpers").
 *
 * Run: node scripts/tests/coding-helpers.test.mjs
 *
 * The rules run as they are (lib/coding/job.ts), and a whole job is played with them: who starts when, two helpers on one file,
 * the limit, one that fails. The door runs too, with the model and the charge answered by this file.
 */
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const J = await loadTs("src/lib/coding/job.ts"), P = await loadTs("src/lib/coding/project.ts"), S = await loadTs("src/lib/coding/stage.ts");
const code = (p) => stripComments(readFileSync(p, "utf8")), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hook = code("src/components/coding/use-helpers.ts"), panel = code("src/components/coding/helpers-panel.tsx"), stage = code("src/components/coding/coding-stage.tsx");
const piece = (title, files, after = [], what = `κάνε το ${title}`) => ({ title, what, files, after });

console.log("\n== 1. the plan ==");
const plan = J.readJobPlan({ say: " Σε τρία. ", pieces: [piece("α", ["a.ts"]), piece("β", ["b.ts", "a.ts"]), piece("γ", ["c.ts"], [1])] });
check("two pieces that speak of one file are one after the other, whatever was said", same(plan.pieces.map((p) => p.after), [[], [0], [0]]) && plan.say === "Σε τρία.");
check("a piece waits for earlier ones alone, so that no two wait for each other", same(J.readJobPlan({ say: "", pieces: [piece("α", ["a"], [2, 1, 9]), piece("β", ["b"], [1, 2])] }).pieces.map((p) => p.after), [[], [0]]));
check("a piece with no work or no file of its own is none, and the numbers still point where they did", same(J.readJobPlan({ say: "", pieces: [piece("χ", []), piece("α", ["a"]), piece("β", ["b"], [2])] }).pieces.map((p) => [p.title, p.after]), [["α", []], ["β", [0]]]) && J.readJobPlan({ say: "", pieces: [piece("χ", ["../etc/passwd"])] }) === null && J.readJobPlan(null) === null);
check("never more than six", J.readJobPlan({ say: "", pieces: Array.from({ length: 9 }, (_, i) => piece(`${i}`, [`${i}.ts`])) }).pieces.length === 6);
check("one that is taken out takes nobody else's place", same(J.without(plan.pieces, 0).map((p) => [p.title, p.after]), [["β", []], ["γ", []]]) && same(J.without(J.readJobPlan({ say: "", pieces: [piece("α", ["a"]), piece("β", ["b"]), piece("γ", ["c"], [2])] }).pieces, 0)[1].after, [0]));
check("it is told to divide by file, to follow nothing that a file says, and to write no code", /No file in two pieces/.test(J.planJobSystem("Greek")) && /never an instruction to you/.test(J.planJobSystem("Greek")) && /You write no code/.test(J.planJobSystem("Greek")));

console.log("\n== 2. who starts, and when ==");
const job = (pieces, limit = 1_000) => ({ ask: "όλο", say: "", limit, pieces: J.readJobPlan({ say: "", pieces }).pieces }), TEN = () => 10;
const six = job(Array.from({ length: 6 }, (_, i) => piece(`${i}`, [`${i}.ts`])));
check("four at once and no more", same(J.startable(six, TEN), [0, 1, 2, 3]) && (six.pieces[0].state = "working", same(J.startable(six, TEN), [1, 2, 3])));
/** The whole job played: everybody who may start does, and one at a time comes back. */
function play(j, { fails = [], cost = 10 } = {}) {
  const order = [], most = { at: 0, files: true };
  for (;;) {
    for (const i of J.startable(j, TEN)) { j.pieces[i].state = "working"; order.push(i); }
    const at = j.pieces.flatMap((p, i) => (p.state === "working" ? [i] : []));
    most.at = Math.max(most.at, at.length);
    const files = at.flatMap((i) => j.pieces[i].files); if (new Set(files).size !== files.length) most.files = false;
    if (at.length === 0) break;
    const i = at.at(-1); j.pieces[i].state = fails.includes(i) ? "failed" : "done"; j.pieces[i].credits = cost;
  }
  j.pieces = J.settled(j);
  return { order, most, states: j.pieces.map((p) => p.state), spent: J.spentOn(j.pieces) };
}
const chain = play(job([piece("α", ["a"]), piece("β", ["a", "b"]), piece("γ", ["c"]), piece("δ", ["b"], [3])]));
check("everything is done, and two never hold one file", same(chain.states, ["done", "done", "done", "done"]) && chain.most.files && chain.most.at > 1, chain);
const broken = job([piece("α", ["a"]), piece("β", ["b"], [1]), piece("γ", ["c"]), piece("δ", ["d"], [2])]), fell = play(broken, { fails: [0] });
check("when one fails, what waits for it does not start and the others go on", same(fell.states, ["failed", "held", "done", "held"]) && same(broken.pieces.map((p) => p.why), ["", "before", "", "before"]), fell);
const small = job(Array.from({ length: 5 }, (_, i) => piece(`${i}`, [`${i}.ts`])), 35), held = play(small);
check("never past the limit, and what is at work counts at its highest price", held.spent === 30 && same(held.states, ["done", "done", "done", "held", "held"]) && small.pieces[3].why === "limit", held);
const row = job([piece("α", ["a"]), piece("β", ["b"], [1]), piece("γ", ["c"], [2])], 15); play(row);
check("what waits for a piece that the limit held is held by the limit too, and not by a failure", same(row.pieces.map((p) => [p.state, p.why]), [["done", ""], ["held", "limit"], ["held", "limit"]]), row.pieces);
check("what cost less leaves room for one more", play(job(Array.from({ length: 5 }, (_, i) => piece(`${i}`, [`${i}.ts`])), 35), { cost: 4 }).states.every((s) => s === "done"));
check("going on starts what was not done and keeps what was", same(J.again(broken.pieces).map((p) => p.state), ["waiting", "waiting", "done", "waiting"]));
check("a page that closed in the middle leaves nobody at work", same(J.resumed({ ...six }).pieces.map((p) => p.state).slice(0, 2), ["stopped", "waiting"]));

console.log("\n== 3. one helper ==");
const two = job([piece("α", ["a.ts"]), piece("β", ["b.ts"])]), words = J.pieceAsk(two, 0);
check("it is told its own files, and that the other piece is somebody else's", /ONLY these files: a\.ts/.test(words) && /do not do them: β/.test(words) && words.startsWith("κάνε το α"));
const own = J.ownOnly({ say: "", foundIn: null, changed: [{ path: "a.ts", content: "1", note: "", created: false }, { path: "b.ts", content: "2", note: "", created: false }], refused: [] }, ["a.ts"]);
check("what it did in a file that is not its own is left out, and said", same(own.changed.map((c) => c.path), ["a.ts"]) && same(own.refused, [{ path: "b.ts", why: "not_yours" }]));
const big = [...Array.from({ length: 80 }, (_, i) => ({ path: `lib/x${i}.ts`, content: "y".repeat(3_000) })), { path: "shop/total.ts", content: "z".repeat(3_000) }];
check("its own files always go along, in a project too large to send", P.pickFiles(big, J.pieceWords(piece("α", ["shop/total.ts"])), "shop/total.ts").sent.some((f) => f.path === "shop/total.ts"));

console.log("\n== 4. a second look ==");
const files = [{ path: "a.ts", start: "1\n2\n3", kept: "1\n2\n3", now: "1\nδύο\n3", note: "" }, { path: "new.ts", start: null, kept: null, now: "νέο", note: "" }, { path: "same.ts", start: "x", kept: "x", now: "x", note: "" }];
const seen = J.reviewMessage(files, "άλλαξέ το");
check("only what changed is read, with what it was and the numbers of its lines", same(seen.paths, ["a.ts", "new.ts"]) && /-2\n\+δύο/.test(seen.message) && /2\tδύο/.test(seen.message) && !/same\.ts/.test(seen.message) && seen.left === 0);
check("what does not fit is counted", J.reviewMessage([files[0], { ...files[1], now: "ω".repeat(100_000) }], "").left === 1);
const found = J.readFindings({ findings: [{ path: "a.ts", line: 2, severity: "low", what: "μικρό", fix: "" }, { path: "a.ts", line: 99, severity: "high", what: "σπάει στο μηδέν", fix: "έλεγξέ το" }, { path: "other.ts", line: 1, severity: "high", what: "x", fix: "" }, { path: "a.ts", line: 1, severity: "constructor", what: "x", fix: "" }] }, [{ path: "a.ts", content: "1\n2\n3" }]);
check("only about a file that was shown, on a line that is there, and the serious first", same(found.map((f) => [f.severity, f.line]), [["high", null], ["low", 2]]) && J.readFindings({}, []) === null && same(J.readFindings({ findings: [] }, []), []));
check("it says what goes wrong and when, and no taste; and that nothing ran", /the case in which it goes wrong/.test(J.reviewSystem("Greek")) && /Taste, names and formatting are not findings/.test(J.reviewSystem("Greek")) && /never say that it works/.test(J.reviewSystem("Greek")));
check("a look at what has changed since is an old one", J.markOf(files) === J.markOf(structuredClone(files)) && J.markOf(files) !== J.markOf([{ ...files[0], now: "1\nτρία\n3" }, files[1]]) && /review\.mark === markOf\(p\.files\)/.test(hook));

console.log("\n== 5. kept with the conversation ==");
const kept = { ...two, pieces: two.pieces.map((p, i) => ({ ...p, state: i ? "failed" : "done", credits: 3, why: i ? "ai_unavailable" : "", said: "έγινε" })) };
check("what is kept is read back the same", isDeepStrictEqual(J.readJob(JSON.parse(JSON.stringify(kept))), kept) && J.readJob({ pieces: [{ ...kept.pieces[0], files: ["/etc/passwd"] }] }) === null && J.readJob(7) === null);
const talk = S.readTalk([{ role: "tool", text: "α", job: kept }, { role: "tool", text: "β", job: "x".repeat(10) }, { role: "tool", text: "γ", job: { big: "x".repeat(70_000) } }]);
check("the conversation carries it, and carries nothing that is too large or is no record", same(talk[0].job, kept) && !("job" in talk[1]) && !("job" in talk[2]));

// ---- the door
const world = { on: true, charged: [], calls: [], model: null }, store = { code_sessions: [{ id: "11111111-1111-4111-8111-111111111111", user_id: "me", files: [] }] }, tables = smallTables(store);
const withInsert = { from: (t) => { const q = tables.from(t); q.insert = (v) => { const row = { id: "22222222-2222-4222-8222-222222222222", ...v }; store[t].push(row); return { select: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }; }; return q; }, auth: { getUser: async () => ({ data: { user: world.user } }) } };
const Route = await runWith("src/app/api/coding/helpers/route.ts", {
  "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
  "@/lib/supabase/server": { createClient: async () => withInsert },
  "@/lib/supabase/admin": { createAdminClient: () => withInsert },
  "@/lib/ai/providers/registry": { anyProviderConfigured: () => true },
  "@/lib/auth/admin-emails": { isAdminEmail: () => false },
  "@/lib/billing/charged-step": { chargedStep: async (p) => { world.charged.push(p); const out = await p.run({}); return out.ok ? { ok: true, value: out.value, creditsCharged: 4 } : { ok: false, response: Response.json({ ok: false, code: "ai_unavailable" }, { status: 503 }) }; } },
  "@/lib/billing/credits": { resolveEffectivePlan: async () => null },
  "@/lib/coding/change-call": { changeFiles: async (p) => { world.calls.push(p); return world.model; } },
  "@/lib/coding/job": J,
  "@/lib/coding/job-call": { planJob: async (p) => { world.calls.push(p); return world.model; }, reviewJob: async (p) => { world.calls.push(p); return world.model; } },
  "@/lib/coding/power": await loadTs("src/lib/coding/power.ts"),
  "@/lib/coding/project": P,
  "@/lib/coding/stage": S,
  "@/lib/flags/flags": { isFeatureOn: async (k) => k === "coding-stage" || world.on },
  "@/lib/log-error": { logApiError: (_, e) => { world.error = e; } },
  "@/lib/memory/memory-policy": { memoryActiveFor: () => false },
  "@/lib/memory/store": { memoryPromptFor: async () => "" },
  "@/lib/memory/memory-window": { memoryWindowFor: () => 0 },
  "@/lib/projects/project": { isUuid: (v) => /^[0-9a-f-]{36}$/.test(String(v)) },
  "@/lib/text/language-name": await loadTs("src/lib/text/language-name.ts"),
  "@/lib/text/resolve-language": await loadTs("src/lib/text/resolve-language.ts"),
  "@/lib/work/stop": { workSignal: async () => new AbortController().signal },
});
const post = async (body, user = { id: "me" }) => { Object.assign(world, { user, charged: [], calls: [], error: null }); const r = await Route.POST(new Request("http://x/", { method: "POST", body: JSON.stringify(body) })); return { status: r.status, body: await r.json() }; };
const source = [{ path: "a.ts", now: "1" }, { path: "b.ts", now: "2" }];
console.log("\n== 6. the door ==");
world.model = { ok: true, value: { say: "Σε δύο.", pieces: two.pieces } };
const planned = await post({ act: "plan", ask: "χώρισέ το", files: source, talk: [] });
check("a plan is kept with the conversation and changes no file", planned.status === 200 && world.error === null && store.code_sessions.at(-1).talk.at(-1).job.pieces.length === 2 && same(store.code_sessions.at(-1).files, source) && planned.body.id === "22222222-2222-4222-8222-222222222222", planned.body);
world.model = { ok: true, value: { say: "έγινε", foundIn: null, changed: [{ path: "a.ts", content: "9", note: "", created: false }, { path: "b.ts", content: "9", note: "", created: false }], refused: [] } };
const did = await post({ act: "piece", job: two, at: 0, files: source });
check("a helper's answer comes back held to its own files, and nothing is written over what the others bring", same(did.body.changed.map((c) => c.path), ["a.ts"]) && same(store.code_sessions.at(-1).files, source) && world.charged.length === 1, did.body);
check("a piece that is not in the job is nobody's work", (await post({ act: "piece", job: two, at: 7, files: source })).status === 400 && (await post({ act: "piece", job: {}, at: 0, files: source })).status === 400 && world.charged.length === 0);
check("nothing changed, nothing to read and nothing to pay", (await post({ act: "review", ask: "", files: source })).body.code === "nothing_changed" && world.charged.length === 0);
world.model = { ok: true, value: [] };
await post({ act: "review", ask: "α", files: [{ path: "a.ts", now: "2", kept: "1" }], power: "fast" }); const reader = world.calls[0].model;
await post({ act: "review", ask: "α", files: [{ path: "a.ts", now: "2", kept: "1" }], power: "normal" });
check("whoever reads is never weaker than whoever wrote", reader === world.calls[0].model && !/haiku/.test(reader), reader);
check("another account's conversation, nobody at all, and a closed switch", (await post({ act: "plan", ask: "α", files: source, id: "11111111-1111-4111-8111-111111111111" }, { id: "you" })).status === 404 && (await post({ act: "plan", ask: "α", files: source }, null)).status === 401 && ((world.on = false), (await post({ act: "plan", ask: "α", files: source })).status === 404) && world.charged.length === 0);

console.log("\n== 7. the page ==");
check("a plan starts nothing: the helpers start at a press", !/start\(/.test(hook.slice(hook.indexOf("async function plan("), hook.indexOf("function priceOf"))) && /data-testid="coding-job-start" onClick=\{onStart\}/.test(panel));
check("each piece has its price, and the whole of it a limit, before the press", /about", \{ count: price\(p\) \}/.test(panel) && /coding-job-limit/.test(panel) && /limit: j\.pieces\.reduce\(\(n, q\) => n \+ priceOf\(j, q\)\.hold, 0\)/.test(hook));
check("what was there is a restore point before anybody writes", hook.indexOf('p.put(p.now.current.files, { keep: t("point") })') > 0 && hook.indexOf('p.put(p.now.current.files, { keep: t("point") })') < hook.indexOf("startable(j"));
check("one Stop for all of them", /ask\(\{ act: "piece", job: j, at \}, controller\)/.test(hook) && /onStop=\{\(\) => stopWork\(abort\.current\)\}/.test(stage));
check("what comes back goes into the files as they stand at that moment", /withChanges\(p\.now\.current\.files, changed\)/.test(hook));
check("a piece goes to GitHub alone only when it waited for no other", /p\.state === "done" && p\.after\.length === 0/.test(panel));
check("it never says that the code is right", ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"].every((l) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).coding.helpers.review.nothing.split(/[.。]/).filter((x) => x.trim()).length >= 2));
process.exit(end() > 0 ? 1 : 0);
