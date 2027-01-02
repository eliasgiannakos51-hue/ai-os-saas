/*
 * Mutation tests for meeting-outcome.test.mjs.
 *
 * Run: node scripts/tests/meeting-outcome.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const LISTS = "src/lib/meetings/outcome.ts", INSIDE = "src/lib/meetings/inside.ts", STAGE = "src/lib/meetings/stage.ts", CALL = "src/lib/meetings/meeting-analyse-call.ts", ROUTE = "src/app/api/meetings/[id]/analyse/route.ts", SEARCH = "src/app/api/meetings/search/route.ts", UI = "src/components/meetings/meeting-stage.tsx", PAGE = "src/app/dashboard/meetings/page.tsx", COLUMN = "src/components/shell/shell-history-column.tsx";
const MUTANTS = [
  { name: "the same thing in both", file: LISTS, from: "if (!s || seen.has(key)) return [];", to: "if (!s) return [];", expect: "what is in both is settled" },
  { name: "nothing decided as nobody looked", file: LISTS, from: "  return { decisions: list(o.decisions), open: list(o.open) };", to: "  const made = { decisions: list(o.decisions), open: list(o.open) };\n  return made.decisions.length + made.open.length ? made : null;", expect: "nothing decided is an answer" },
  { name: "forty decisions", file: LISTS, from: ".slice(0, MOST);", to: ".slice(0, 99);", expect: "no more than twelve" },
  { name: "a wish as a decision", file: LISTS, from: "Something proposed, or that one person wants, is not settled.", to: "", expect: "what one person wants" },
  { name: "asked of everybody", file: CALL, from: '(options.outcome ? OUTCOME_RULES : "")', to: "OUTCOME_RULES", expect: "only when they are asked for" },
  { name: "the summary lost with the column", file: ROUTE, from: "outcomeKept = !outcomeError;", to: "if (outcomeError) throw outcomeError;", expect: "before its column is there" },
  { name: "ticked actions replaced", file: ROUTE, from: "if (onlyOutcome) return NextResponse", to: "if (false) return NextResponse", expect: "asked for alone" },
  { name: "not in the minutes", file: STAGE, from: "    ...part(t.decisions, m.outcome?.decisions),\n", to: "", expect: "in the minutes" },
  { name: "an empty heading", file: STAGE, from: "title && list?.length ?", to: "title ?", expect: "in the minutes" },
  { name: "accents hide a word", file: INSIDE, from: '.replace(/[aeiouyncαεηιουωσς]/g, "_")', to: "", expect: "accents and the last sigma" },
  { name: "a percent sign finds everything", file: INSIDE, from: '.replace(/[\\\\%_]/g, " ")', to: "", expect: "a sign of the database" },
  { name: "the second is lost", file: INSIDE, from: "({ text: l.text, at: l.start })", to: "({ text: l.text, at: null })", expect: "the line and its second" },
  { name: "one meeting fills the list", file: INSIDE, from: ".slice(0, MOST_IN_ONE)", to: "", expect: "no more than three" },
  { name: "a long line from its beginning", file: INSIDE, from: 'from = at > 50 ? text.lastIndexOf(" ", at - 40) + 1 : 0', to: "from = 0", expect: "a long line is shown around the word" },
  { name: "everybody's meetings", file: SEARCH, from: '.eq("user_id", user.id)', to: "", expect: "only the person's own" },
  { name: "anybody's older meeting", file: PAGE, from: '.eq("id", asked).eq("user_id", user.id)', to: '.eq("id", asked)', expect: "a meeting older than the list" },
  { name: "an older answer over a newer", file: COLUMN, from: "found?.query === query &&", to: "found &&", expect: "an answer to an older word" },
  { name: "a failure as nowhere", file: COLUMN, from: "found.hits ? inside.none : inside.failed", to: "inside.none", expect: "an answer to an older word" },
  { name: "an empty list says nothing", file: UI, from: '{list.length === 0 ? <p className="text-[14px] text-muted">{none}</p> : ', to: "{", expect: "an empty list says so" },
];

runMutations({ name: "meeting-outcome", gate: "scripts/tests/meeting-outcome.test.mjs", targets: [LISTS, INSIDE, STAGE, CALL, ROUTE, SEARCH, UI, PAGE, COLUMN], mutants: MUTANTS });
