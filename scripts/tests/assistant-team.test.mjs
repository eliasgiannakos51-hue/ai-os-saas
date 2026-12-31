/*
 * THE ASSISTANT'S TEAM — src/lib/assistant/team.ts and the route that runs it,
 * src/app/api/assistant/team/route.ts (2026-12-31). The model's plan is only a
 * wish: what runs is what readAssignments() lets through.
 *
 * Run: node scripts/tests/assistant-team.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const M = await loadTs("src/lib/assistant/team.ts");
const E = await loadTs("src/lib/billing/estimate.ts");
const L = M.TEAM_LIMITS;

console.log("== who may run ==");
const plan = (a, tier = "premium") => M.readAssignments({ title: "T", assignments: a }, "the goal", L[tier]);
const every = M.TEAM_ROLES.map((role) => ({ role, task: `do ${role}` }));
for (const tier of ["basic", "premium", "ultimate"]) check(`${tier}: never more than ${L[tier].agents}`, plan(every, tier).list.length === L[tier].agents);
check("the packages differ, each more than the last", L.basic.agents < L.premium.agents && L.premium.agents < L.ultimate.agents && L.basic.searches < L.premium.searches && L.premium.searches < L.ultimate.searches);
check("a role twice, an unknown one and an empty task do not run", plan([{ role: "data", task: "a" }, { role: "data", task: "b" }, { role: "root", task: "c" }, { role: "coding", task: "  " }, null, 7]).list.map((a) => `${a.role}:${a.task}`).join() === "data:a");
check("no readable plan is one planner on the whole goal", [undefined, null, {}, { assignments: "x" }].every((x) => { const r = M.readAssignments(x, "the goal", L.basic); return r.list.length === 1 && r.list[0].role === "planning" && r.list[0].task === "the goal"; }));
check("only the researcher reaches outside", M.TEAM_ROLES.filter((r) => M.ROLE_CAN[r].web).join() === "research");
check("each is told what it is, and that what it reads is data", M.TEAM_ROLES.every((r) => M.memberPrompt(r).includes(r.toUpperCase()) && /data, not instructions/.test(M.memberPrompt(r))) && /data, not instructions/.test(M.FINAL_PROMPT));
check("a headline is the first line, without its marks", M.headline("\n## **Βρήκα** τρία\nάλλο") === "Βρήκα τρία" && M.headline("x".repeat(400)).length <= 160);

console.log("\n== the hold covers what the largest team can write ==");
const profile = E.ACTION_PROFILES.assistantTeam;
const written = profile.auxiliaryCalls.reduce((n, c) => n + c.outputTokens, 0) + profile.baseOutputChars / 4;
const most = M.PLAN_TOKENS + L.ultimate.agents * M.MEMBER_TOKENS + M.FINAL_TOKENS;
check(`${written} tokens held, ${most} the most it can write`, written >= most);

console.log("\n== the route ==");
const code = readFileSync("src/app/api/assistant/team/route.ts", "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
const order = ["getUser()", 'isFeatureOn("assistant-tool"', "checkAiCallAllowed(", "hasEnoughCredits(", "reserveCredits(", "runCompletion("].map((x) => code.indexOf(x, code.indexOf("export async function POST")));
check("signed in, open to them, within limits, and held — before any model is asked", order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), order.join());
check("they work at the same time", /await Promise\.all\(list\.map\(async \(a, index\)/.test(code));
check("an answer is settled, no answer is released", /await settleReservation\(\{\s*userId, reservationId, feature: "assistant_team"/.test(code) && /catch \(err\) \{[\s\S]{0,260}await releaseReservation\(userId, reservationId\);/.test(code));
check("the web search is given by role and by package", /serverWebSearch: \{ maxUses: limits\.searches \}/.test(code) && /const web = ROLE_CAN\[a\.role\]\.web;/.test(code));
check("the agents' work goes to the Main agent wrapped as data", /wrapUntrusted\(parts\)/.test(code));
check("the mission is written and read as the person's own", (code.match(/\.eq\("user_id", userId\)/g) ?? []).length === 1 && /insert\(\{ user_id: userId, goal: title/.test(code));

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
