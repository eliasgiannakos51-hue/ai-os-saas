/*
 * A GOAL WITH A NUMBER (docs/BUILD-SPECS.md 3Γ Στόχοι, scenarios 2 and 3; the switch "goal-measure").
 *
 * Run: node scripts/tests/goal-measure.test.mjs
 *
 * On the screen: scripts/tests/goal-measure.prodtest.mjs; whose it is: scripts/tests/goal-measures.dbtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { runWith } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const M = await loadTsLinked("src/lib/goals/measure.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/goals/measure/route.ts"), ui = code("src/components/goals/goal-measure.tsx"), page = code("src/app/dashboard/mission/page.tsx");
const TODAY = "2027-01-20", m = (more = {}) => ({ name: "Πελάτες", source: "typed", start: 10, target: 30, by: "2027-02-19", since: "2027-01-01", readings: [], ...more }), at = (value, more) => M.standingOf(m({ readings: [{ day: "2027-01-19", value }], ...more }), TODAY);

console.log("\n== 1. what may be asked for ==");
const wish = { name: " Πελάτες ", source: "typed", start: 10, target: 30, by: "2027-02-19" };
ok("a name, a beginning, somewhere to get and a day that has not gone", JSON.stringify(M.readWish(wish, TODAY)) === JSON.stringify({ name: "Πελάτες", source: "typed", start: 10, target: 30, by: "2027-02-19" }) && M.readWish({ ...wish, by: null }, TODAY).by === null);
ok("nowhere to get, no name, a day that has gone, or a number that is none", [{ target: 10 }, { name: " " }, { by: TODAY }, { by: "2027-13-45" }, { target: "πολλά" }, { source: "x" }, { start: null }].every((x) => M.readWish({ ...wish, ...x }, TODAY) === null));
ok("what is counted begins at nothing", M.readWish({ ...wish, source: "income", start: 500 }, TODAY).start === 0 && M.readWish({ ...wish, source: "won", target: -5 }, TODAY) === null);

console.log("\n== 2. where it stands ==");
// From 1 January to 19 February are 49 days; on the 20th, 19 of them: 39 in a hundred.
ok("on the way, ahead and behind, by the straight line to its day", at(18).pace === "on" && at(20.2).pace === "ahead" && at(14).pace === "behind" && at(18).percent === 40);
ok("how much a week it takes from here", at(18).weeks === 5 && at(18).aWeek === 2.4);
ok("a goal that has to go down goes down", (() => { const d = { start: 1000, target: 0 }; return at(600, d).percent === 40 && at(600, d).pace === "on" && at(600, d).aWeek === -120 && at(0, d).done && !at(600, d).done; })());
ok("reached, and past it", at(30).done && at(30).pace === null && at(35).percent === 125 && at(30).aWeek === null);
ok("with no day, nothing is said of pace", at(18, { by: null }).pace === null && at(18, { by: null }).aWeek === null && at(18, { by: null }).percent === 40);
ok("a day that has gone is said", at(18, { by: "2027-01-10" }).over && !at(30, { by: "2027-01-10" }).over);
ok("before it was looked at once it is where it began", M.standingOf(m(), TODAY).now === 10 && M.standingOf(m(), TODAY).percent === 0);
ok("once a week it is asked again, and not when it is counted or reached", M.standingOf(m({ readings: [{ day: "2027-01-13", value: 12 }] }), TODAY).look && !at(12).look && !M.standingOf(m({ source: "won" }), TODAY, 3).look && !M.standingOf(m({ readings: [{ day: "2027-01-01", value: 30 }] }), TODAY).look);
ok("what is counted stands at what was counted", M.standingOf(m({ source: "income", start: 0, target: 1000 }), TODAY, 250).percent === 25);

console.log("\n== 3. each time somebody looked ==");
ok("one a day, the last one typed, in order", JSON.stringify(M.readReadings([{ day: "2027-01-03", value: 5 }, { day: "2027-01-01", value: 1 }, { day: "2027-01-03", value: "7" }, { day: "x", value: 1 }, { day: "2027-01-02", value: null }, null])) === JSON.stringify([{ day: "2027-01-01", value: 1 }, { day: "2027-01-03", value: 7 }]));
ok("no more than four hundred, the newest", ((r) => r.length === 400 && r[0].value === 100)(M.readReadings(Array.from({ length: 500 }, (_, i) => ({ day: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), value: i })))));

console.log("\n== 4. what is counted ==");
const { countedFor } = await runWith("src/lib/goals/measure-store.ts", {});
const asked = [], page1 = Array.from({ length: 1000 }, () => ({ amount: "1.5" })), db = (pages, count) => ({ from: (table) => { const b = new Proxy({}, { get: (_, k) => (k === "then" ? (done) => done(count !== undefined ? { count, error: null } : { data: pages.shift() ?? [], error: null }) : (...a) => { asked.push([table, k, ...a]); return b; }) }); return b; } });
ok("all of what came in since the day it was set, past the first thousand", (await countedFor(db([page1, [{ amount: -2 }]]), "u", { source: "income", since: "2027-01-01" })) === 1502 && asked.some((a) => a[1] === "eq" && a[2] === "user_id" && a[3] === "u") && asked.some((a) => a[1] === "or" && /occurred_at\.gte\.2027-01-01/.test(a[2])));
asked.length = 0;
ok("the contacts that were won since, and nothing for one that is typed", (await countedFor(db([], 4), "u", { source: "won", since: "2027-01-01" })) === 4 && asked.some((a) => a[1] === "gte" && a[2] === "stage_changed_at") && (await countedFor(db([], 9), "u", { source: "typed", since: "2027-01-01" })) === null);

console.log("\n== 5. whose ==");
ok("only the person's own goal, behind the switch", (route.match(/\.eq\("user_id", (?:a\.user\.id|userId)\)/g) ?? []).length === 5 && /isFeatureOn\("goal-measure", user\)/.test(route) && /isFeatureOn\("goal-measure", user\)/.test(page));
ok("what is counted is not typed over, and setting it anew keeps what was typed", /if \(data\.source !== "typed"\) return no\("counted", 409\)/.test(route) && !/readings: \[\]/.test(route));
ok("before its table is there a goal is its steps", /isMissingTable\(error\)\) return NextResponse\.json\(\{ ok: true, ready: false/.test(route) && /if \(!data\?\.ready\) return null;/.test(ui));
ok("no model, no charge", !/chargedStep|runCompletion/.test(route));

process.exit(end() > 0 ? 1 : 0);
