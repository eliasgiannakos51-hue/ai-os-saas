/*
 * Mutation tests for business-today.test.mjs.
 *
 * Run: node scripts/tests/business-today.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const WEEK = "src/lib/business/today.ts", ROUTE = "src/app/api/business/today/route.ts", CARD = "src/components/business/business-today.tsx", NOTE = "src/lib/evening/note.ts", SEND = "src/lib/evening/send.ts", CRON = "src/app/api/cron/morning/route.ts", WISH = "src/app/api/evening/route.ts", SQL = "supabase/migrations/20270118000000_evening_note.sql";
const MUTANTS = [
  { name: "half a week against a whole one", file: WEEK, from: "until = plus(date, -7)", to: "until = plus(monday, -1)", expect: "never half a week against a whole one" },
  { name: "the week begins on Sunday", file: WEEK, from: "getUTCDay() + 6) % 7", to: "getUTCDay()) % 7", expect: "Monday and Sunday are of their own week" },
  { name: "nothing before is nothing", file: WEEK, from: "before: had ? { income: before.income, expense: before.expense } : null", to: "before: { income: before.income, expense: before.expense }", expect: "with nothing before there is no comparison" },
  { name: "nobody says what is set against what", file: CARD, from: 't("sameDays") : t("noBefore")', to: '"" : ""', expect: "the screen says what is set against what" },
  { name: "yesterday's money twice", file: ROUTE, from: "{ ...facts, money: null, week: null, made: null }", to: "facts", expect: "the day is read by the morning's own rules" },
  { name: "everything is named", file: NOTE, from: "all.slice(0, MOST_NAMED)", to: "all", expect: "in that order" },
  { name: "tomorrow without its hours", file: NOTE, from: "(t.at ? `${t.at} ${t.what}` : t.what)", to: "t.what", expect: "in that order" },
  { name: "nothing was made, and it is said", file: NOTE, from: "    if (parts.length) put(said(\"made\"", to: "    put(said(\"made\"", expect: "an evening with nothing in it" },
  { name: "nothing came in, and it is said", file: NOTE, from: "e.money.income && e.money.expense ?", to: "true ?", expect: "what only came in" },
  { name: "at noon", file: NOTE, from: "now >= row.evening_hour && ", to: "", expect: "at their hour and up to two after" },
  { name: "twice in an evening", file: NOTE, from: "row.last_evening !== local.date && ", to: "", expect: "at their hour and up to two after" },
  { name: "the evening in the morning", file: NOTE, from: "(v as number) >= 17", to: "(v as number) >= 5", expect: "an hour of the evening" },
  { name: "two runs send two", file: SEND, from: '  if (!mine?.length) return "taken";\n', to: "", expect: "the day is taken before the note is made" },
  { name: "anybody's tasks", file: SEND, from: '.select("title").eq("user_id", userId).eq("done", true)', to: '.select("title").eq("done", true)', expect: "only the account's own rows" },
  { name: "a suspended account gets one", file: CRON, from: '.eq("evening", true).not("user_id", "in", suspendedIn(suspended))', to: '.eq("evening", true)', expect: "a suspended account" },
  { name: "without the migration no mornings", file: CRON, from: "  if (isMissingColumn(error)) return 0;\n", to: "", expect: "before its migration the morning goes on" },
  { name: "the person writes the day it was sent", file: SQL, from: "update (evening, evening_hour)", to: "update (evening, evening_hour, last_evening)", expect: "the person may write the wish" },
  { name: "for everybody", file: WISH, from: '(await isFeatureOn("evening-note", user)) ? { supabase, userId: user.id } : no("not_enabled", 404)', to: "{ supabase, userId: user.id }", expect: "behind their switches" },
];

runMutations({ name: "business-today", gate: "scripts/tests/business-today.test.mjs", targets: [WEEK, ROUTE, CARD, NOTE, SEND, CRON, WISH, SQL], mutants: MUTANTS });
