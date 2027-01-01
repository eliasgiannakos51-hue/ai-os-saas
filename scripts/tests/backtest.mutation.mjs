/*
 * Mutation tests for backtest.test.mjs.
 *
 * Run: node scripts/tests/backtest.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/trading/backtest.ts", CARD = "src/components/trading/backtest-card.tsx", PAGE = "src/app/dashboard/trading-journal/page.tsx";
const MUTANTS = [
  { name: "it knows today's close at today's open", file: RULES, from: "said[i - 1] === true && said[i - 2] !== true", to: "said[i] === true && said[i - 1] !== true", expect: "decided at a close, bought at the next open" },
  { name: "sold the day it was decided", file: RULES, from: "held && leaves && said[i - 1] === false", to: "held && leaves && said[i] === false", expect: "left the same way" },
  { name: "bought again the day after the stop", file: RULES, from: "said[i - 1] === true && said[i - 2] !== true", to: "said[i - 1] === true", expect: "bought when it begins to say yes" },
  { name: "the target first", file: RULES, from: 'if (stop !== null && b.low <= stop) sell(i, Math.min(stop, b.open), "stop");\n      else if (target !== null && b.high >= target) sell(i, Math.max(target, b.open), "target");', to: 'if (target !== null && b.high >= target) sell(i, Math.max(target, b.open), "target");\n      else if (stop !== null && b.low <= stop) sell(i, Math.min(stop, b.open), "stop");', expect: "the stop is what happened" },
  { name: "always out at the stop", file: RULES, from: "Math.min(stop, b.open)", to: "stop", expect: "a day that opens under the stop" },
  { name: "never touched by a hair", file: RULES, from: "exact(held.paid * (1 + p.target / 100))", to: "held.paid * (1 + p.target / 100)", expect: "the target is taken where it stands" },
  { name: "a day too many", file: RULES, from: "i - held.at + 1 >= p.most", to: "i - held.at >= p.most", expect: "after so many days it is sold" },
  { name: "selling is free", file: RULES, from: "money = held!.units * price * keep;", to: "money = held!.units * price;", expect: "each purchase and each sale costs" },
  { name: "holding costs nothing", file: RULES, from: "last.close * keep * keep", to: "last.close", expect: "holding stands beside it" },
  { name: "ten trades are many", file: RULES, from: "export const FEW_TRADES = 30;", to: "export const FEW_TRADES = 0;", expect: "under thirty trades" },
  { name: "a high over itself", file: RULES, from: "bars.slice(i - n, i).map((x) => x.high)", to: "bars.slice(i - n, i + 1).map((x) => x.high)", expect: "a new high is over every high" },
  { name: "the newest day first", file: RULES, from: "a.day.localeCompare(b.day)", to: "b.day.localeCompare(a.day)", expect: "read oldest first" },
  { name: "a Greek thousand is one and a bit", file: RULES, from: "parseNumber(r[c] ?? \"\", by.c)", to: "parseNumber(r[c] ?? \"\")", expect: "read oldest first" },
  { name: "nobody says that stops cannot be seen", file: RULES, from: "const only = o < 0 || h < 0 || l < 0,", to: "const only = false,", expect: "only closes is said" },
  { name: "the file is sent", file: CARD, from: "const parsed = chosen.size", to: 'void fetch("/api/prices", { method: "POST", body: chosen });\n    const parsed = chosen.size', expect: "goes nowhere" },
  { name: "nothing under the result", file: CARD, from: '{t("honest")}', to: "", expect: "that it is no advice" },
  { name: "for everybody", file: PAGE, from: '(await isFeatureOn("backtest", user)) && <BacktestCard />', to: "<BacktestCard />", expect: "behind its switch" },
];

runMutations({ name: "backtest", gate: "scripts/tests/backtest.test.mjs", targets: [RULES, CARD, PAGE], mutants: MUTANTS });
