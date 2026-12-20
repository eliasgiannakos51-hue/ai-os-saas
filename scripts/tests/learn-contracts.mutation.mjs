#!/usr/bin/env node
/*
 * CAN learn-contracts.test.mjs SEE A TEST GRADED WRONG, A QUESTION NOBODY
 * COULD ANSWER, OR AN INVENTED CLAUSE SHOWN AS A QUOTATION? Each mutant
 * puts one of those back.
 *
 * Run: node scripts/tests/learn-contracts.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/learn-contracts.test.mjs";
const LESSON = "src/lib/learn/lesson.ts";
const REVIEW = "src/lib/contracts/review.ts";
const REVIEW_ROUTE = "src/app/api/contracts/review/route.ts";

const MUTANTS = [
  {
    name: "a choice pointing past its options is kept",
    file: LESSON,
    from: "    if (options.length < 2 || answer < 0 || answer >= options.length) return null;",
    to: "    if (options.length < 2) return null;",
    expect: "a choice whose answer is not one of its options is dropped",
  },
  {
    name: "a number is right whatever its distance",
    file: LESSON,
    from: "    return Math.abs(n - q.answer) <= q.tolerance + 1e-9;",
    to: "    return Math.abs(n - q.answer) <= q.tolerance + 1e9;",
    expect: "a number outside its tolerance is wrong",
  },
  {
    name: "short answers are compared raw",
    file: LESSON,
    from: "  const f = fold(String(given));\n  return q.accepted.some((a) => fold(a) === f);",
    to: "  const f = String(given);\n  return q.accepted.some((a) => a === f);",
    expect: "a short answer is folded: case, accents, punctuation",
  },
  {
    name: "a test with no question passes as a test",
    file: LESSON,
    from: '  if (kind === "test" && questions.length === 0) return null;',
    to: "",
    expect: "a test with no gradable question is no test",
  },
  {
    name: "every quote is called found",
    file: REVIEW,
    from: '    return { ...f, found: q.length >= 8 && (folded[f.doc - 1] ?? "").includes(q) };',
    to: "    return { ...f, found: true };",
    expect: "an invented clause is marked not found",
  },
  {
    name: "quotes are matched without folding",
    file: REVIEW,
    from: "  const folded = texts.map(foldForQuote);",
    to: "  const folded = texts.map((x) => x);",
    expect: "a quote across a line break, in other quote marks and case, is found",
  },
  {
    name: "the route sends the review unchecked",
    file: REVIEW_ROUTE,
    from: "    const review = read ? checkQuotes(read, texts) : null;",
    to: "    const review = read;",
    expect: "the review checks every quote before it answers",
  },
  {
    name: "a 30th of February goes to the calendar",
    file: REVIEW,
    from: "  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? s.trim() : \"\";",
    to: "  return s.trim();",
    expect: "a real day is a day; a 30th of February is not",
  },
  {
    name: "a unit after a right number makes it wrong",
    file: LESSON,
    from: "    const n = typeof given === \"number\" ? given : parseNumber(String(given), q.unit);",
    to: "    const n = typeof given === \"number\" ? given : parseNumber(String(given));",
    expect: "the unit or a percent sign after a right number is still right",
  },
];

runMutations({ name: "learn-contracts", gate: GATE, targets: [LESSON, REVIEW, REVIEW_ROUTE], mutants: MUTANTS });
