/*
 * Mutation tests for trade-log.test.mjs.
 *
 * Run: node scripts/tests/trade-log.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/trading/habits.ts", ROUTE = "src/app/api/trading/[id]/route.ts", UI = "src/components/trading/trade-log.tsx", PAGE = "src/app/dashboard/trading-journal/page.tsx";
const MUTANTS = [
  { name: "before its costs", file: RULES, from: "pnl - (num(r.commission) ?? 0)", to: "pnl", expect: "what is left after its costs" },
  { name: "a day is midnight", file: RULES, from: "timed: Boolean(at) && !/T00:00:00(?:\\.0+)?(?:Z|\\+00:00)$/.test(at!)", to: "timed: Boolean(at)", expect: "a day with no hour" },
  { name: "the broker's clock as the person's", file: RULES, from: "utc = t.brought || !t.timed", to: "utc = !t.timed", expect: "a broker's file is read by its own clock" },
  { name: "Sunday first", file: RULES, from: "+ 6) % 7, hour", to: "+ 0) % 7, hour", expect: "Monday first" },
  { name: "seven are enough", file: RULES, from: "export const LEAST = 8,", to: "export const LEAST = 4,", expect: "seven of a kind" },
  { name: "chance as a habit", file: RULES, from: "noise >= 2.58", to: "noise >= 1.2816", expect: "logs of pure chance" },
  { name: "the nearest first", file: RULES, from: "Math.abs(b.apart) - Math.abs(a.apart)", to: "Math.abs(a.apart) - Math.abs(b.apart)", expect: "the furthest from the rest first" },
  { name: "few is not said", file: RULES, from: "few: c.trades < FEW, apart", to: "few: false, apart", expect: "under twenty" },
  { name: "all of them", file: RULES, from: ".slice(0, 3).map(", to: ".map(", expect: "no more than three" },
  { name: "any file as a picture", file: ROUTE, from: "if (!file || !PICTURE.test(String(file.filename)))", to: "if (!file)", expect: "only the person's own trade" },
  { name: "somebody else's picture", file: ROUTE, from: '.eq("id", body.picture).eq("user_id", a.user.id)', to: '.eq("id", body.picture)', expect: "only the person's own trade" },
  { name: "the signed address is kept", file: ROUTE, from: 'response.headers.set("Cache-Control", "no-store");', to: "", expect: "the address of a picture" },
  { name: "a picture before there is a place", file: PAGE, from: 'pictures={log.length > 0 && "picture_file" in log[0]!}', to: "pictures", expect: "before the table can keep one" },
  { name: "for everybody", file: PAGE, from: 'trades.length > 0 && (await isFeatureOn("trade-log", user))', to: "trades.length > 0", expect: "only the person's own trade" },
  { name: "no word that it is no advice", file: UI, from: '{t("only")}', to: "", expect: "it is no advice" },
];

runMutations({ name: "trade-log", gate: "scripts/tests/trade-log.test.mjs", targets: [RULES, ROUTE, UI, PAGE], mutants: MUTANTS });
