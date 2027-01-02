/*
 * Mutation tests for week-note.test.mjs.
 *
 * Run: node scripts/tests/week-note.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/week/note.ts", SEND = "src/lib/week/send.ts", ROUTE = "src/app/api/week/route.ts", CRON = "src/app/api/cron/morning/route.ts", SETTINGS = "src/app/dashboard/settings/page.tsx";
const MUTANTS = [
  { name: "a comparison with nothing", file: RULES, from: "before > 0 && income > 0 ?", to: "income > 0 ?", expect: "with nothing the week before" },
  { name: "less is more", file: RULES, from: 'change > 0 ? "moneyUp"', to: 'change !== 0 ? "moneyUp"', expect: "less is said as less" },
  { name: "a goal with nothing to say", file: RULES, from: "filter((g) => g.measure || g.done > 0)", to: "filter(() => true)", expect: "a goal is said when it has" },
  { name: "what holds back is last", file: RULES, from: "const goals = [...held, ...steps]", to: "const goals = [...steps, ...held]", expect: "what holds a goal back is first" },
  { name: "as many as there are", file: RULES, from: "...more].slice(0, MOST_NEXT)", to: "...more]", expect: "never more than three" },
  { name: "only goals", file: RULES, from: "waits.length > 0 ? goals.slice(0, OF_GOALS) : goals", to: "goals", expect: "the third is for what waits" },
  { name: "one that was reached asks", file: RULES, from: "w.goals.filter((g) => !g.measure?.done)", to: "w.goals", expect: "one that was reached asks for nothing" },
  { name: "their words are a link", file: RULES, from: 'replace(/([\\\\[\\]*_`<>])/g, "\\\\$1")', to: "replace(/^$/, '')", expect: "what a person wrote is words" },
  { name: "a quiet week is a report", file: RULES, from: "if (isQuiet(w)) return", to: "if (false) return", expect: "a quiet week is one line" },
  { name: "every day", file: RULES, from: "weekday === row.weekly_day && ", to: "", expect: "on their day, at their hour" },
  { name: "twice a day", file: RULES, from: "row.last_week !== local.date && ", to: "", expect: "on their day, at their hour" },
  { name: "at noon", file: RULES, from: "now < row.weekly_hour + 2", to: "now < 24", expect: "on their day, at their hour" },
  { name: "a month is a week", file: SEND, from: "from = ago(7)", to: "from = ago(30)", expect: "what was made and the money of seven days" },
  { name: "everybody's documents", file: SEND, from: '{ count: "exact", head: true }).eq("user_id", userId)', to: '{ count: "exact", head: true })', expect: "every query names the account" },
  { name: "old goals", file: SEND, from: '.in("status", ["planning", "in_progress"])', to: "", expect: "the goals that are going" },
  { name: "posts that went are posts ahead", file: SEND, from: "p.at > to && ", to: "", expect: "who writes posts and has none ahead" },
  { name: "the day is not taken", file: SEND, from: 'if (!mine?.length) return "taken";', to: "", expect: "twice in one day" },
  { name: "a talk every week", file: SEND, from: "if (!there) talk = null;", to: "talk = null;", expect: "in the same talk" },
  { name: "into a talk that is gone", file: SEND, from: "if (!there) talk = null;", to: "", expect: "begun again" },
  { name: "paused and sent", file: SEND, from: " || (await isPaused(admin, userId))", to: "", expect: "closed, or paused" },
  { name: "a suspended account", file: CRON, from: '.in("weekly_day", [(today + 6) % 7, today, (today + 1) % 7]).not("user_id", "in", suspendedIn(suspended))', to: '.in("weekly_day", [(today + 6) % 7, today, (today + 1) % 7])', expect: "a suspended account" },
  { name: "before its migration it breaks", file: ROUTE, from: 'if (isMissingTable(error) || isMissingColumn(error)) return no("not_ready", 503);', to: "", expect: "before its migration" },
  { name: "for everybody", file: SETTINGS, from: '(await isFeatureOn("week-note", user)) && <WeekSettings />', to: "<WeekSettings />", expect: "behind the switch" },
];

runMutations({ name: "week-note", gate: "scripts/tests/week-note.test.mjs", targets: [RULES, SEND, ROUTE, CRON, SETTINGS], mutants: MUTANTS });
