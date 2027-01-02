/*
 * Mutation tests for sales-board.test.mjs.
 *
 * Run: node scripts/tests/sales-board.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/sales/pipeline.ts", QUIET = "src/lib/sales/quiet.ts", ROUTE = "src/app/api/sales/[id]/route.ts", UI = "src/components/sales/sales-board.tsx", PAGE = "src/app/dashboard/[module]/page.tsx", CRON = "src/app/api/cron/lead-reminders/route.ts";
const MUTANTS = [
  { name: "twelve hundred is twelve", file: RULES, from: "/[.,](\\d{1,2})$/.exec(s)", to: "/[.,](\\d{1,3})$/.exec(s)", expect: "a thousand is a thousand" },
  { name: "five million of nothing", file: RULES, from: 'if (!/^\\d[\\d.,]*$/.test(s)) return undefined;', to: "", expect: "what is no amount is refused" },
  { name: "the last reminder first", file: RULES, from: "when(a) - when(b)", to: "when(b) - when(a)", expect: "the next reminder first" },
  { name: "what was won is expected again", file: RULES, from: "if (!isOpen(l.stage)) continue;", to: "", expect: "each worth times its chance" },
  { name: "a range with no doubt", file: RULES, from: "const half = 1.2816 * Math.sqrt(spread)", to: "const half = 0", expect: "the range is the one of the method" },
  { name: "more than there is", file: RULES, from: "Math.min(total, value + half)", to: "value + half", expect: "the range is the one of the method" },
  { name: "a chance of a hundred and one", file: RULES, from: "(o[s] as number) <= 100", to: "(o[s] as number) <= 999", expect: "a chance that is none" },
  { name: "a share out of two", file: RULES, from: "export const LEAST_CLOSED = 10;", to: "export const LEAST_CLOSED = 2;", expect: "from ten closed on" },
  { name: "quiet with a reminder ahead", file: RULES, from: " && !(l.remind_at && Date.parse(l.remind_at) > now)", to: "", expect: "open, for two weeks" },
  { name: "told twice", file: QUIET, from: "const mine = leads.filter((l) => (claimed ?? []).some((c) => c.id === l.id));", to: "const mine = leads;", expect: "one that another run told of" },
  { name: "told to everybody", file: QUIET, from: ' || !(await isFeatureOn("sales-board", account.user as User))', to: "", expect: "nobody the switch is closed to" },
  { name: "told of one they have in mind", file: QUIET, from: "if (!l.remind_at || String(l.remind_at) <= iso) by.set", to: "by.set", expect: "not one with a reminder ahead" },
  { name: "a table without it breaks the run", file: QUIET, from: "if (isMissingColumn(error)) return 0;", to: "", expect: "before the table has it" },
  { name: "a fault there keeps the reminders", file: CRON, from: 'tellQuiet(admin, new Date(now), suspended).catch((err) => { logApiError("/api/cron/lead-reminders", err, { stage: "quiet" }); return 0; })', to: "tellQuiet(admin, new Date(now), suspended)", expect: "before the table has it" },
  { name: "anybody's contact", file: ROUTE, from: '.update(change).eq("id", a.id).eq("user_id", a.user.id)', to: '.update(change).eq("id", a.id)', expect: "only the person's own" },
  { name: "what was lost in the finances", file: ROUTE, from: 'if (lead.stage !== "won" || !(Number(lead.value) > 0))', to: "if (!(Number(lead.value) > 0))", expect: "only what was won" },
  { name: "twice in the finances", file: ROUTE, from: '.is("income_id", null)', to: "", expect: "only what was won" },
  { name: "a closed one goes on ringing", file: ROUTE, from: "Object.assign(change, { remind_at: null, reminded_at: null });\n    }\n    if (body.value", to: "void 0;\n    }\n    if (body.value", expect: "rings no more" },
  { name: "a guess as a fact", file: UI, from: '{percent === CHANCES[stage] && <span>{t("assumed")}</span>}', to: "", expect: "says what is a guess of ours" },
  { name: "the board before its columns", file: PAGE, from: ' && "touched_at" in rows[0]!', to: "", expect: "only the person's own" },
];

runMutations({ name: "sales-board", gate: "scripts/tests/sales-board.test.mjs", targets: [RULES, QUIET, ROUTE, UI, PAGE, CRON], mutants: MUTANTS });
