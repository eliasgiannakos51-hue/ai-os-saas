/*
 * «ΤΙ ΝΑ ΚΑΝΩ ΣΗΜΕΡΑ;» (docs/QUEUE.md GO45.1 and GO45.3; the switch "goals-today").
 *
 * Run: node scripts/tests/goals-today.test.mjs
 *
 * What a day is made of, in what order, and that done means done where it came from. On the screen:
 * scripts/tests/goals-today.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const G = await loadTs("src/lib/goals/today.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/goals/today/route.ts"), load = code("src/lib/goals/load-today.ts"), band = code("src/components/goals/today-band.tsx"), page = code("src/app/dashboard/mission/page.tsx");
const FROM = "2027-01-04T22:00:00.000Z", due = (id, at, timed = false, kind = "task") => ({ kind, id, part: null, what: id, about: "", at, timed, href: "/" });
const step = (text, status = "pending") => ({ text, status }), goal = (id, steps, created_at = "2026-12-01", status = "in_progress") => ({ id, goal: `Στόχος ${id}`, status, plan_steps: { steps }, created_at });
const ids = (r) => r.items.map((x) => x.id).join();

console.log("\n== 1. what a day is made of ==");
const four = [due("αργότερα", "2027-01-05T18:00:00Z", true), due("σήμερα", "2027-01-05T07:00:00Z"), due("νωρίς", "2027-01-05T08:00:00Z", true), due("χθες", "2027-01-03T08:00:00Z")];
check("what is late first, then what has an hour, then the rest of the day", ids(G.pickToday(four, [], FROM)) === "χθες,νωρίς,αργότερα,σήμερα", ids(G.pickToday(four, [], FROM)));
check("never more than four, and how many wait is said", G.pickToday([...four, ...four], [], FROM).items.length === G.MOST_TODAY && G.pickToday([...four, ...four], [], FROM).left === 4);
const goals = [goal("β", [step("δύο", "completed"), step("τρία")], "2026-12-05"), goal("α", [step("ένα")], "2026-12-01")];
check("with nothing due, one step from each goal, the one that waits longest first", JSON.stringify(G.pickToday([], goals, FROM).items.map((x) => [x.id, x.part, x.what])) === JSON.stringify([["α", 0, "ένα"], ["β", 1, "τρία"]]));
check("a step that has a day comes before one that has none, the nearest first, and it opens its own goal", JSON.stringify(G.pickToday([], [goal("α", [step("ένα")]), goal("β", [{ ...step("δύο"), due: "2027-02-01" }], "2026-12-05"), goal("γ", [{ ...step("τρία"), due: "2027-01-09" }], "2026-12-09")], FROM).items.map((x) => x.id)) === '["γ","β","α"]' && G.nextStep(goal("α", [step("ένα")])).href === "/dashboard/mission?mission=α");
check("reminders never push the goals out of the day", ids(G.pickToday([...four, ...four], goals, FROM)) === "χθες,χθες,νωρίς,α");
check("a goal that ended, or has no step left, asks for nothing", G.nextStep(goal("x", [step("α")], "2026", "completed")) === null && G.nextStep(goal("x", [step("α")], "2026", "failed")) === null && G.nextStep(goal("x", [step("α", "completed")])) === null && G.nextStep({ ...goal("x", []), plan_steps: null }) === null);
check("an empty day is empty", G.pickToday([], [], FROM).items.length === 0 && G.pickToday([], [], FROM).left === 0 && /if \(!day \|\| day\.items\.length === 0\) return null;/.test(band));
check("late is before the person's own day began, and a step never is", G.isLate({ at: "2027-01-04T21:59:00.000Z" }, FROM) && !G.isLate({ at: "2027-01-04T22:30:00.000Z" }, FROM) && !G.isLate({ at: null }, FROM) && /localNow\(now, timezone\)/.test(load));

console.log("\n== 2. done ==");
const plan = { steps: [step("α", "completed"), step("β")], note: "μένει" };
check("one step of the plan, and nothing else of it", JSON.stringify(G.stepDone(plan, "in_progress", 1, true)) === JSON.stringify({ planSteps: { steps: [step("α", "completed"), step("β", "completed")], note: "μένει" }, status: "completed" }));
check("undone, the goal goes on again", G.stepDone({ steps: [step("α", "completed")] }, "completed", 0, false).status === "in_progress" && G.stepDone(plan, "in_progress", 7, true) === null);
check("only while it still says what was on the screen", /planSteps\.steps\[part\]\?\.text\?\.trim\(\) === body\.what \? stepDone\(/.test(route) && /return changed \? NextResponse\.json\(\{ ok: true \}\) : no\("changed", 409\)/.test(route));
check("only in their own rows", /write\.eq\("id", id\)\.eq\("user_id", a\.userId\)\.select\("id"\)/.test(route) && /from\("ai_missions"\)\.select\("id, plan_steps"\)\.eq\("id", id\)\.eq\("user_id", a\.userId\)/.test(route) && (load.match(/\.eq\("user_id", userId\)/g) ?? []).length === 4);
check("a contact's reminder goes and the contact stays where they are", /body\.kind === "contact" && done \? a\.supabase\.from\("leads"\)\.update\(\{ remind_at: null, reminded_at: now \}\)/.test(route));
check("no model and no charge", ![route, load, band].some((c) => /runCompletion|chargedStep|reserveCredits/.test(c)));
check("behind its switch, on the page and on the route", /\[withToday, withDates, withMeasure\] = await Promise\.all\(\[isFeatureOn\("goals-today", user\), isFeatureOn\("goal-dates", user\), isFeatureOn\("goal-measure", user\)\]\)/.test(page) && /\{withToday && <TodayBand \/>\}/.test(page) && /\{withDates && <GoalCalendar \/>\}/.test(page) && /\(await isFeatureOn\("goals-today", user\)\) \? \{ supabase, userId: user\.id \} : no\("not_enabled", 404\)/.test(route));
process.exit(end() > 0 ? 1 : 0);
