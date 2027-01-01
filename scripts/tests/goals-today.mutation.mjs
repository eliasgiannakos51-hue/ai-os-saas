/*
 * Mutation tests for goals-today.test.mjs.
 *
 * Run: node scripts/tests/goals-today.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/goals/today.ts", LOAD = "src/lib/goals/load-today.ts", ROUTE = "src/app/api/goals/today/route.ts", PAGE = "src/app/dashboard/mission/page.tsx";
const MUTANTS = [
  { name: "what is late comes last", file: RULES, from: "(isLate(x, from) ? 0 : x.timed ? 1 : 2)", to: "(isLate(x, from) ? 3 : x.timed ? 1 : 2)", expect: "what is late first" },
  { name: "every reminder on top of the day", file: RULES, from: "first = due.slice(0, room)", to: "first = due", expect: "never more than four" },
  { name: "nobody says that more wait", file: RULES, from: "left: due.length - first.length", to: "left: 0", expect: "never more than four" },
  { name: "the newest goal first", file: RULES, from: "a.created_at.localeCompare(b.created_at)", to: "b.created_at.localeCompare(a.created_at)", expect: "one step from each goal" },
  { name: "a step that is done", file: RULES, from: 's.status !== "completed")', to: "s.status)", expect: "one step from each goal" },
  { name: "the goals wait for an empty day", file: RULES, from: "steps.length > 0 ? MOST_TODAY - 1 : MOST_TODAY", to: "MOST_TODAY", expect: "reminders never push the goals out" },
  { name: "a goal that failed still asks", file: RULES, from: '  if (goal.status !== "planning" && goal.status !== "in_progress") return null;\n', to: "", expect: "a goal that ended" },
  { name: "Greenwich's day", file: LOAD, from: "localNow(now, timezone)", to: 'localNow(now, "UTC")', expect: "late is before the person's own day" },
  { name: "the goal never ends", file: RULES, from: 'steps.every((s) => s.status === "completed") ? "completed" : ', to: "", expect: "one step of the plan" },
  { name: "another step is ticked", file: ROUTE, from: "planSteps.steps[part]?.text?.trim() === body.what ? stepDone(", to: "true ? stepDone(", expect: "only while it still says" },
  { name: "in anybody's row", file: ROUTE, from: 'write.eq("id", id).eq("user_id", a.userId)', to: 'write.eq("id", id)', expect: "only in their own rows" },
  { name: "the contact is closed", file: ROUTE, from: ".update({ remind_at: null, reminded_at: now })", to: '.update({ remind_at: null, stage: "won" })', expect: "a contact's reminder goes" },
  { name: "for everybody", file: PAGE, from: '(await isFeatureOn("goals-today", user)) && <TodayBand />', to: "<TodayBand />", expect: "behind its switch" },
];

runMutations({ name: "goals-today", gate: "scripts/tests/goals-today.test.mjs", targets: [RULES, LOAD, ROUTE, PAGE], mutants: MUTANTS });
