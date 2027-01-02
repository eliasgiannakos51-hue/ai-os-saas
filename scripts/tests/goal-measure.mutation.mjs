/*
 * Mutation tests for goal-measure.test.mjs.
 *
 * Run: node scripts/tests/goal-measure.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/goals/measure.ts", STORE = "src/lib/goals/measure-store.ts", ROUTE = "src/app/api/goals/measure/route.ts", UI = "src/components/goals/goal-measure.tsx", PAGE = "src/app/dashboard/mission/page.tsx";
const MUTANTS = [
  { name: "nowhere to get", file: RULES, from: "target === null || target === start ||", to: "target === null ||", expect: "nowhere to get" },
  { name: "a day that has gone", file: RULES, from: "(!isDay(r.by) || r.by <= today)", to: "!isDay(r.by)", expect: "nowhere to get" },
  { name: "what is counted begins at five hundred", file: RULES, from: 'source === "typed" ? amount(r.start) : 0', to: "amount(r.start)", expect: "what is counted begins at nothing" },
  { name: "always on the way", file: RULES, from: 'percent <= due - 10 ? "behind"', to: 'false ? "behind"', expect: "ahead and behind" },
  { name: "down is up", file: RULES, from: "way > 0 ? now >= m.target : now <= m.target", to: "now >= m.target", expect: "a goal that has to go down" },
  { name: "a pace with no day", file: RULES, from: "done || due === null ? null :", to: "done ? null :", expect: "with no day, nothing is said" },
  { name: "a day that has gone in silence", file: RULES, from: "over: !done && left !== null && left < 0", to: "over: false", expect: "a day that has gone is said" },
  { name: "never asked again", file: RULES, from: ">= LOOK_AGAIN, lastDay", to: ">= 9999, lastDay", expect: "once a week it is asked again" },
  { name: "the first of a day", file: RULES, from: "v !== null) by.set(r.day, v);", to: "v !== null && !by.has(r.day)) by.set(r.day, v);", expect: "one a day, the last one typed" },
  { name: "the oldest four hundred", file: RULES, from: ".slice(-MOST_READINGS)", to: ".slice(0, MOST_READINGS)", expect: "no more than four hundred" },
  { name: "the first thousand", file: STORE, from: "if ((data ?? []).length < PAGE) break;", to: "break;", expect: "past the first thousand" },
  { name: "everybody's income", file: STORE, from: '.select("amount").eq("user_id", userId)', to: '.select("amount")', expect: "past the first thousand" },
  { name: "what is counted is typed over", file: ROUTE, from: 'if (data.source !== "typed") return no("counted", 409);', to: "", expect: "what is counted is not typed over" },
  { name: "anybody's goal", file: ROUTE, from: '.from("ai_missions").select("id").eq("id", a.goal).eq("user_id", a.user.id)', to: '.from("ai_missions").select("id").eq("id", a.goal)', expect: "only the person's own goal" },
  { name: "before its table it breaks", file: UI, from: "if (!data?.ready) return null;", to: "if (!data) return null;", expect: "before its table is there" },
  { name: "for everybody", file: PAGE, from: 'isFeatureOn("goal-measure", user)', to: "true", expect: "behind the switch" },
];

runMutations({ name: "goal-measure", gate: "scripts/tests/goal-measure.test.mjs", targets: [RULES, STORE, ROUTE, UI, PAGE], mutants: MUTANTS });
