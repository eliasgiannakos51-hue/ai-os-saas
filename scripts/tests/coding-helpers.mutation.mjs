/*
 * Mutation tests for coding-helpers.test.mjs.
 *
 * Run: node scripts/tests/coding-helpers.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const JOB = "src/lib/coding/job.ts", ROUTE = "src/app/api/coding/helpers/route.ts", HOOK = "src/components/coding/use-helpers.ts", PANEL = "src/components/coding/helpers-panel.tsx", STAGE = "src/lib/coding/stage.ts";
const MUTANTS = [
  { name: "two helpers on one file", file: JOB, from: "if (q.files.some((f) => files.includes(f))) after.add(j);", to: "", expect: "two pieces that speak of one file are one after the other" },
  { name: "a piece waits for a later one", file: JOB, from: 'typeof n === "number" && place.has(n - 1) ? [place.get(n - 1)!] : []', to: 'typeof n === "number" ? [n - 1] : []', expect: "a piece waits for earlier ones alone" },
  { name: "a plan of a hundred", file: JOB, from: ".slice(0, MOST_PIECES).forEach(", to: ".forEach(", expect: "never more than six" },
  { name: "the numbers are wrong after one is taken out", file: JOB, from: ".map((a) => (a > at ? a - 1 : a))", to: "", expect: "one that is taken out takes nobody else's place" },
  { name: "all of them at once", file: JOB, from: "free = HELPERS_AT_ONCE - working.length", to: "free = 99", expect: "four at once and no more" },
  { name: "nobody waits", file: JOB, from: " || !p.after.every((a) => OVER.includes(pieces[a].state))", to: "", expect: "when one fails, what waits for it does not start" },
  { name: "the limit is not held", file: JOB, from: " || hold(p) > room) return;", to: ") return;", expect: "never past the limit" },
  { name: "what is at work is not counted", file: JOB, from: " - working.reduce((n, p) => n + hold(p), 0)", to: "", expect: "never past the limit" },
  { name: "the limit is taken for a failure", file: JOB, from: ' && out[a].why !== "limit"', to: "", expect: "what waits for a piece that the limit held" },
  { name: "what was done is done again", file: JOB, from: 'pieces.map((p) => (OVER.includes(p.state) ? p : { ...p, state: "waiting", why: "" }))', to: 'pieces.map((p) => ({ ...p, state: "waiting" as const, why: "" }))', expect: "going on starts what was not done" },
  { name: "a closed page leaves somebody at work for ever", file: JOB, from: 'p.state === "working" ? { ...p, state: "stopped" } : p)) })', to: "p)) })", expect: "a page that closed in the middle" },
  { name: "a helper changes another's file", file: JOB, from: "changed: answer.changed.filter((c) => files.includes(c.path))", to: "changed: answer.changed", expect: "what it did in a file that is not its own is left out" },
  { name: "a finding of a kind that does not exist", file: JOB, from: "if (!file || !what || !Object.hasOwn(RANK, String(severity))) continue;", to: "if (!file || !what) continue;", expect: "only about a file that was shown" },
  { name: "the small ones first", file: JOB, from: "RANK[a.severity] - RANK[b.severity]", to: "RANK[b.severity] - RANK[a.severity]", expect: "only about a file that was shown" },
  { name: "an old look passes for a new one", file: HOOK, from: "review !== null && review.mark === markOf(p.files)", to: "review !== null", expect: "a look at what has changed since is an old one" },
  { name: "a record of any size is kept", file: STAGE, from: " && JSON.stringify(v).length <= MAX_CARRIED_CHARS", to: "", expect: "the conversation carries it" },
  { name: "the door gives back everybody's files", file: ROUTE, from: "changed: own.changed", to: "changed: step.value.changed", expect: "a helper's answer comes back held to its own files" },
  { name: "the reader is the smallest", file: ROUTE, from: 'modelForPower(power === "fast" ? "normal" : power)', to: "modelForPower(power)", expect: "whoever reads is never weaker" },
  { name: "the switch is not asked", file: ROUTE, from: ' || !(await isFeatureOn("coding-helpers", user))', to: "", expect: "another account's conversation" },
  { name: "somebody else's conversation", file: ROUTE, from: '      if (!mine) return refuse("not_found", 404);\n', to: "", expect: "another account's conversation" },
  { name: "no restore point", file: HOOK, from: '    p.put(p.now.current.files, { keep: t("point") });\n', to: "", expect: "what was there is a restore point" },
  { name: "the last one to come writes over the others", file: HOOK, from: "withChanges(p.now.current.files, changed)", to: "withChanges(p.files, changed)", expect: "what comes back goes into the files as they stand" },
  { name: "no price on a piece", file: PANEL, from: 't("about", { count: price(p) })', to: '""', expect: "each piece has its price" },
  { name: "half a piece goes to GitHub alone", file: PANEL, from: 'p.state === "done" && p.after.length === 0', to: 'p.state === "done"', expect: "a piece goes to GitHub alone only" },
];

runMutations({ name: "coding-helpers", gate: "scripts/tests/coding-helpers.test.mjs", targets: [...new Set(MUTANTS.map((m) => m.file))], mutants: MUTANTS });
