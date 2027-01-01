#!/usr/bin/env node
/*
 * CAN analyze-stage.test.mjs SEE AN ESTIMATE THAT IS A GUESS, A RANGE THAT
 * PROMISES TOO MUCH, OR A QUESTION READ FROM THE WRONG MONTHS?
 *
 * Run: node scripts/tests/analyze-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const FORECAST = "src/lib/data-analysis/forecast.ts";
const SECTION = "src/lib/data-analysis/section.ts";
const REPORT = "src/lib/data-analysis/report.ts";

const MUTANTS = [
  { name: "three months are enough to estimate from", file: FORECAST, from: "export const MIN_MONTHS = 6;", to: "export const MIN_MONTHS = 3;", expect: "five months are too few" },
  { name: "half a month counts as a whole one", file: FORECAST, from: "if (Number(max.slice(8, 10)) < daysIn(to) - 3) to--;", to: "", expect: "half a month at either end is left out" },
  { name: "the range is half as wide as it should be", file: FORECAST, from: "const reach = t80(freedom) * scatter", to: "const reach = 0.5 * t80(freedom) * scatter", expect: "the likely range holds the real value" },
  { name: "the month's own habit is ignored", file: FORECAST, from: "const expected = (m: number) => line(m) * (seasonal ? (habit.get(m % 12) ?? 1) : 1);", to: "const expected = (m: number) => line(m);", expect: "two years of the same habit" },
  { name: "the month's name in the form that follows a day", file: SECTION, from: 'return parts.find((p) => p.type === "month")?.value ?? String(month);', to: 'return new Date(Date.UTC(2026, month - 1, 1)).toLocaleDateString(locale, { month: "long", day: "numeric", timeZone: "UTC" });', expect: "how it was calculated names the two parts" },
  { name: "a cell that begins as a formula is one", file: REPORT, from: "? `'${v}` : v);", to: "? v : v);", expect: "in the spreadsheet a number is a number" },
];

runMutations({ name: "analyze-stage", gate: "scripts/tests/analyze-stage.test.mjs", targets: [FORECAST, SECTION, REPORT], mutants: MUTANTS });
