/*
 * Mutation tests for next-months.test.mjs.
 *
 * Run: node scripts/tests/next-months.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/finance/next-months.ts", ROUTE = "src/app/api/finance/ahead/route.ts", UI = "src/components/finance/next-months.tsx", PAGE = "src/app/dashboard/[module]/page.tsx", PREDICTIONS = "src/app/dashboard/predictions/page.tsx";
const MUTANTS = [
  { name: "a forecast out of four months", file: RULES, from: "if (months < MIN_MONTHS) return { ok: false, months, need: MIN_MONTHS - months };", to: "if (months < 2) return { ok: false, months, need: MIN_MONTHS - months };", expect: "four whole months" },
  { name: "half a first month is a month", file: RULES, from: "(Number(first.slice(8, 10)) > 4 ? 1 : 0)", to: "0", expect: "a first month that began half-way" },
  { name: "the running month is a fall", file: RULES, from: "const last = monthNo(today) - 1,", to: "const last = monthNo(today),", expect: "the running month is left out" },
  { name: "expenses out of the income", file: RULES, from: 'expense = series("expense");', to: 'expense = series("income");', expect: "the next goes on growing" },
  { name: "the whole of what was", file: RULES, from: ".slice(-PAST_SHOWN)", to: "", expect: "no more than a year" },
  { name: "a hard one with the usual expenses", file: RULES, from: 'way === "hard" ? m.expense.high :', to: 'way === "hard" ? m.expense.value :', expect: "as usual, good and hard" },
  { name: "one's own changes nothing", file: RULES, from: "m.income.value * (1 + own.income / 100)", to: "m.income.value", expect: "one's own is the usual" },
  { name: "what is no number is nothing", file: RULES, from: "&& Math.abs(n) <= most ? n : null;", to: "&& Math.abs(n) <= most ? n : 0;", expect: "numbers as people type them" },
  { name: "the first page of them", file: ROUTE, from: ".range(page * PAGE, page * PAGE + PAGE - 1)", to: ".limit(PAGE)", expect: "every page of them" },
  { name: "everybody's money", file: ROUTE, from: '.eq("user_id", user.id)', to: "", expect: "the person's own" },
  { name: "an entry with no day is left out", file: ROUTE, from: "r.occurred_at ?? r.created_at", to: "r.occurred_at", expect: "an entry with no day" },
  { name: "nothing said of what it takes for granted", file: UI, from: 'data-testid="ahead-why"', to: 'data-testid="x"', expect: "the screen says what each takes" },
  { name: "for everybody", file: PAGE, from: 'moduleConfig.slug === "finance" && (await isFeatureOn("next-months", user))', to: 'moduleConfig.slug === "finance"', expect: "behind the switch on both pages" },
  { name: "for everybody, on Predictions", file: PREDICTIONS, from: '{(await isFeatureOn("next-months", user)) && ', to: "{true && ", expect: "behind the switch on both pages" },
];

runMutations({ name: "next-months", gate: "scripts/tests/next-months.test.mjs", targets: [RULES, ROUTE, UI, PAGE, PREDICTIONS], mutants: MUTANTS });
