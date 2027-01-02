#!/usr/bin/env node
/*
 * WHAT WORKED, FOR OTHERS TOO (docs/BUILD-SPECS.md 2.14 Ζ.2, scenario 14; docs/QUEUE.md E.8; the switch "shared-templates").
 *
 * Run: node scripts/tests/shared-templates.test.mjs
 *
 * An automation is given to strangers here, so the question of every check is what of its maker goes with it. The one that was made for this has something of theirs in every field
 * that a box may have, and nothing of it may be found in what goes.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const T = await loadTsLinked("src/lib/templates/strip.ts"), B = await loadTsLinked("src/lib/automations/boxes.ts"), code = (f) => stripComments(readFileSync(f, "utf8"));

console.log("\nwithout its maker");
const MINE = "secret-taverna-pitsilis";
const boxes = [
  { id: `start_${MINE}`.slice(0, 20), kind: "start", when: "time", every: "day", at: "08:30", url: `https://${MINE}.gr/feed` },
  { id: "r1", kind: "read", source: "google_sheets", url: `https://docs.google.com/${MINE}`, config: { sheet: MINE, token: MINE } },
  { id: "a1", kind: "ai", instruction: "Γράψε μια σύντομη σύνοψη των παραγγελιών", label: MINE },
  { id: "c1", kind: "condition", test: "has_content" },
  { id: "p1", kind: "approval", note: MINE },
  { id: "s1", kind: "action", do: "send_telegram", url: `https://${MINE}`, config: { chat: MINE } },
];
const edges = boxes.slice(1).map((b, i) => ({ id: `${MINE}${i}`, from: boxes[i].id, fromPort: "main", to: b.id, toPort: "main" }));
const flow = T.stripFlow(boxes, edges), whole = JSON.stringify(flow);
ok("nothing of theirs is anywhere in it (scenario 14)", flow !== null && !whole.includes("secret") && !whole.includes("taverna") && !whole.includes("http"), whole);
ok("it is still the same automation: the same steps, in the same order, at the same hour", flow.boxes.map((b) => b.kind).join() === "start,read,ai,condition,approval,action" && flow.boxes[0].at === "08:30" && flow.boxes[1].source === "google_sheets" && flow.boxes[5].do === "send_telegram" && B.readFlow(flow.boxes).ok);
ok("...connected as it was, by names that say nothing", flow.edges.length === 5 && flow.edges.every((e, i) => e.from === `b${i + 1}` && e.to === `b${i + 2}` && e.id === `e${i + 1}`));
const kinds = (k, more = {}) => T.stripFlow([boxes[0], { id: "x", kind: k, ...more }, boxes[2]], null);
ok("code, a server, a query and another automation of theirs are not given to others at all", [kinds("code", { language: "javascript", code: "return 1" }), kinds("smtp_send", { host: "h", port: 25, to: "a@b.gr" }), kinds("ssh", { host: "h", command: "ls" }), kinds("graphql", { url: "https://x.gr", query: "{a}" }), kinds("execute_workflow", { workflowId: "1" }), kinds("note", { text: MINE }), kinds("filter", { expression: MINE })].every((x) => x === null));
ok("what is kept in the table is read through the same rule", T.readBody("automation", { boxes, edges }).body.boxes.length === 6 && !JSON.stringify(T.readBody("automation", { boxes, edges })).includes("secret") && T.readBody("automation", { boxes: [{ kind: "code" }] }) === null && T.readBody("other", {}) === null && T.readBody("helper", {}) === null);

console.log("\nthe words in it");
ok("each one that somebody wrote is shown, and nothing else", JSON.stringify(T.wordsOf(flow)) === JSON.stringify([{ box: "b3", field: "instruction", text: "Γράψε μια σύντομη σύνοψη των παραγγελιών" }]));
ok("as they left them", T.withWords(flow, ["Γράψε δύο γραμμές"]).boxes[2].instruction === "Γράψε δύο γραμμές" && T.withWords(flow, []) === null && T.withWords(flow, ["α", "β"]) === null && T.withWords(flow, [""]) === null);
ok("a name, an address, a number in them is found, by its line", JSON.stringify(T.whereFound(["Σύνοψη", "Στείλ' το στον Ξενοφώντα", "ok", "πάρε στο 2101234567"]).map((x) => x.at)) === "[1,3]");
ok("«οι πελάτες μου» is how an instruction is written, and not somebody", T.foundIn("Απάντησε στους πελάτες μου με ευγένεια").length === 0);
ok("a name and a sentence, and not a page", T.readLabel({ name: " Σύνοψη  ημέρας ", about: "α".repeat(900) }).name === "Σύνοψη ημέρας" && T.readLabel({ name: "x", about: "α".repeat(900) }).about.length === 300 && T.readLabel({ name: "", about: "x" }) === null && T.readLabel({ name: "x" }) === null);

console.log("\nwhen it is asked");
const store = {
  automation_flows: [{ id: "f1", user_id: "a", name: "Παραγγελίες", said: "κάθε πρωί", boxes }], user_helpers: [{ id: "h1", user_id: "a", name: "Κρατήσεις", does: "Απαντά σε κρατήσεις", asks: ["Έχεις τραπέζι;"], knows: ["d1"] }],
  automation_runs: [], chat_conversations: Array.from({ length: 5 }, (_, i) => ({ id: `t${i}`, user_id: "a", helper_id: "h1" })),
}, small = smallTables(store), calls = [];
const S = await runWith("src/lib/templates/store.ts", {
  "@/lib/supabase/admin": { createAdminClient: () => ({ from: small.from, rpc: async (...a) => (calls.push(a), { data: "approved", error: null }) }) }, "@/lib/automations/boxes": B, "@/lib/automations/graph-store": { loadEdges: async () => edges },
  "@/lib/health/classify": await loadTsLinked("src/lib/health/classify.ts"), "@/lib/helpers/helper": await loadTsLinked("src/lib/helpers/helper.ts"), "@/lib/log-error": { logApiError: () => undefined }, "@/lib/templates/strip": T,
});
const runs = (n, o = {}) => { store.automation_runs.push(...Array.from({ length: n }, (_, i) => ({ id: `${Math.random()}${i}`, flow_id: "f1", user_id: "a", status: "done", started_by: "time", ...o }))); };
runs(4); runs(9, { status: "failed" }); runs(9, { started_by: "dry" }); runs(9, { user_id: "b" });
ok("four times are not five; a trial, a failure and another's are none", (await S.sourceOf("a", "automation", "f1")).times === 4 && !S.enough(4));
runs(1); ok("five are", S.enough((await S.sourceOf("a", "automation", "f1")).times));
ok("another's is not theirs to give", (await S.sourceOf("b", "automation", "f1")) === null && (await S.sourceOf("b", "helper", "h1")) === null);
const helper = await S.sourceOf("a", "helper", "h1");
ok("a helper goes without its documents", helper.times === 5 && JSON.stringify(helper.source.body) === JSON.stringify({ does: "Απαντά σε κρατήσεις", asks: ["Έχεις τραπέζι;"] }));

console.log("\nwho sees it");
await S.saveOffer({ userId: "a", kind: "automation", sourceId: "f1", locale: "el", name: "Παραγγελίες", about: "κάθε πρωί", body: flow, looked: true });
Object.assign(store.offered_templates[0], { status: "waiting", shared_id: null, created_at: "2027-01-02" });
ok("nobody before the owner's yes", (await S.sharedFor("automation", "el")).length === 0);
const waits = await S.waitingOffers();
ok("the owner reads all of it, and not who it is from", waits.length === 1 && waits[0].looked === true && waits[0].body.boxes.length === 6 && !("user_id" in waits[0]) && !JSON.stringify(waits).includes('"a"'));
store.shared_templates = [{ id: "s1", kind: "automation", locale: "el", name: "Παραγγελίες", about: "κάθε πρωί", body: flow, taken: 2, created_at: "1" }, { id: "s2", kind: "automation", locale: "de", name: "Bestellungen", about: "jeden Morgen", body: flow, taken: 9, created_at: "1" }, { id: "s3", kind: "automation", locale: "el", name: "Κακό", about: "x", body: { boxes: [{ kind: "ssh" }] }, taken: 0, created_at: "1" }];
store.offered_templates[0].shared_id = "s1";
const seen = await S.sharedFor("automation", "el");
ok("after it, those who read the same language, and only what can be read", seen.length === 1 && seen[0].id === "s1" && !("user_id" in seen[0]));
ok("one that is begun from is counted, and not by whom", (await S.takeShared("automation", "s1")).body.boxes.length === 6 && JSON.stringify(calls.at(-1)) === JSON.stringify(["template_taken", { p_id: "s1" }]) && (await S.takeShared("helper", "s1")) === null);
await S.takeBack("b", "automation", "f1"); ok("another does not take it back", store.offered_templates.length === 1 && store.shared_templates.length === 3);
await S.takeBack("a", "automation", "f1"); ok("its maker does, and it is gone from others too", store.offered_templates.length === 0 && !store.shared_templates.some((s) => s.id === "s1"));

console.log("\nthe doors");
const offer = code("src/app/api/templates/offer/route.ts"), post = offer.slice(offer.indexOf("export async function POST"), offer.indexOf("export async function DELETE"));
ok("behind its switch, and what goes is made again from their own row: the browser sends words, and no boxes", /isFeatureOn\("shared-templates", user\)/.test(offer) && /const found = await sourceOf\(a\.userId, a\.kind, a\.id\);/.test(post) && !/raw\??\.(?:boxes|body)/.test(post));
ok("the rules, then the model, then it waits", post.indexOf("whereFound(lines)") > 0 && post.indexOf("whereFound(lines)") < post.indexOf("secondLook(a.userId") && post.indexOf("secondLook(a.userId") < post.indexOf("saveOffer("));
ok("what was found stops it", /if \(rules\.length > 0\) return no\("somebody", 422/.test(post) && /if \(named\.length > 0\) return no\("somebody", 422/.test(post));
const decide = code("src/app/api/system-health/templates/route.ts");
ok("the yes is the owner's alone", /if \(!isAdminEmail\(user\.email\)\) return[^;]+status: 404/.test(decide) && decide.indexOf("isAdminEmail(user.email)") < decide.indexOf("decideOffer("));
const begin = code("src/app/api/automations/templates/route.ts");
ok("one of them is begun by its id, behind both switches, turned off like any other", /sharedId && !\(await isFeatureOn\("shared-templates", user\)\)/.test(begin) && /takeShared\("automation", sharedId\)/.test(begin) && /is_active: false/.test(begin));
const sql = readFileSync("supabase/migrations/20270126000000_shared_templates.sql", "utf8"), shared = /create table if not exists public\.shared_templates \(([\s\S]+?)\n\);/.exec(sql)[1];
ok("the table that others are given from has no place for a person", !/user|maker|offer|email/.test(shared), shared);
ok("only a yes of the function writes into it", /insert into public\.shared_templates \(kind, locale, name, about, body\)/.test(sql) && !/shared_templates"\)\.(?:insert|upsert)/.test(code("src/lib/templates/store.ts")));

process.exit(end() > 0 ? 1 : 0);
