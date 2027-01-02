#!/usr/bin/env node
/*
 * THE OWNER'S WEEK, BROKEN ON PURPOSE (scripts/tests/owner-week.test.mjs).
 *
 * Run: node scripts/tests/owner-week.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const WEEK = "src/lib/admin/week.ts", STORE = "src/lib/admin/week-store.ts", ROUTE = "src/app/api/weekly-digest/route.ts";

const MUTANTS = [
  { name: "a child in danger waits its turn", file: WEEK, from: "first(b) - first(a) || b.times", to: "b.times", expect: "a child in danger is read first" },
  { name: "the id of somebody's own thing is in the email", file: WEEK, from: '.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "…")', to: "", expect: "an id never leaves with the page" },
  { name: "a small week is compared with an empty one", file: WEEK, from: '  if (before < 1) return "";\n', to: "", expect: "nothing is compared with a week of nothing" },
  { name: "a wrong sum is written as if it were right", file: WEEK, from: 'w.month === null ? "δεν βγαίνει" : euro(w.month)', to: "euro(w.month ?? 0)", expect: "a sum that would be wrong is not written" },
  { name: "what came from outside is read as HTML", file: WEEK, from: "${escapeHtml(t.what)} <span", to: "${t.what} <span", expect: "what came from outside is written as text" },
  { name: "an old error is counted as this week's", file: WEEK, from: '${t.old ? " από την πρώτη φορά" : ""}', to: "", expect: "an error that is older than the week" },
  { name: "an email about nothing, every Monday", file: WEEK, from: "w.actions > 0 || w.joined > 0 || w.open > 0 || worst.length > 0;", to: "true;", expect: "a week where nothing happened sends nothing" },
  { name: "whoever's second week is still going is counted as gone", file: WEEK, from: "if (end <= now.getTime() && end > now.getTime() - 7 * DAY)", to: "if (end > now.getTime() - 7 * DAY)", expect: "nobody whose second week is still going" },
  { name: "their first week counts as their second", file: WEEK, from: "at < end && at >= end - 7 * DAY", to: "at < end", expect: "of those whose second week is over" },
  { name: "three of eight is 38%", file: WEEK, from: "b.of >= 20 ?", to: "b.of > 0 ?", expect: "said as how many of how many" },
  { name: "people's own words are read for it", file: STORE, from: '.select("kind, reason, page")', to: '.select("kind, reason, page, body")', expect: "no words of a person are read" },
  { name: "it goes out by a road of its own", file: STORE, from: 'await sendOwnerAlert("owner-week", ', to: 'await sendOwnerAlert("digest", ', expect: "to the owner's address alone" },
  { name: "only the first fifty are asked", file: ROUTE, from: "listUsers({ page, perPage: PER_PAGE })", to: "listUsers()", expect: "every account is asked" },
  { name: "the owner's failure is everybody's", file: ROUTE, from: "await sendOwnerWeek(users, now).catch((err) => {", to: "await Promise.resolve(sendOwnerWeek(users, now)).then((x) => x, (err) => {", expect: "if it fails, everybody else's has gone already" },
];

runMutations({ name: "owner-week", gate: "scripts/tests/owner-week.test.mjs", targets: [WEEK, STORE, ROUTE], mutants: MUTANTS });
