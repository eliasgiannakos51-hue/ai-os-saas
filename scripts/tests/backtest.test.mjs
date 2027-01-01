/*
 * A STRATEGY TRIED ON THE PAST (docs/QUEUE.md TR48.4; the switch "backtest").
 *
 * Run: node scripts/tests/backtest.test.mjs
 *
 * Worked out here on prices whose answer is known by hand: what is bought when, at which price, what it cost,
 * and that nothing is known before it happened. On the screen: scripts/tests/backtest.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const B = await loadTs("src/lib/trading/backtest.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const card = code("src/components/trading/backtest-card.tsx"), page = code("src/app/dashboard/trading-journal/page.tsx"), rules = code("src/lib/trading/backtest.ts");
const day = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const bar = (i, open, high, low, close) => ({ day: day(i), open, high, low, close });
const plan = (over = {}) => ({ signal: "above_average", days: 2, level: 30, stop: null, target: null, most: null, cost: 0, ...over });

console.log("\n== 1. nothing is known before it happened ==");
// Closes 10, 10, 12: the average of two is passed at the close of the third day, so it is bought at the fourth day's open.
const up = [bar(0, 10, 10, 10, 10), bar(1, 10, 10, 10, 10), bar(2, 10, 12, 10, 12), bar(3, 13, 14, 13, 14), bar(4, 14, 15, 14, 15), bar(5, 15, 15, 9, 9), bar(6, 8, 8, 8, 8)];
const r = B.backtest(up, plan());
check("decided at a close, bought at the next open", r.trades[0].in === day(3) && r.trades[0].paid === 13, r.trades);
check("and left the same way: the close falls under the average, sold at the next open", r.trades[0].out === day(6) && r.trades[0].got === 8 && r.trades[0].why === "signal" && r.trades[0].result === -38.46, r.trades[0]);
const cut = B.backtest(up.slice(0, 6), plan());
check("the days that follow change nothing of what was done before them", JSON.stringify(cut.curve.slice(0, 5)) === JSON.stringify(r.curve.slice(0, 5)) && cut.trades[0].in === r.trades[0].in);
check("what is still held when the file ends is counted at its last close, and called so", cut.trades[0].why === "end" && cut.trades[0].got === 9);
check("bought when it begins to say yes, and not again while it goes on", B.backtest([...Array(3)].map((_, i) => bar(i, 10, 10, 10, 10)).concat([bar(3, 10, 12, 10, 12), bar(4, 12, 12, 11, 12.5), bar(5, 12.5, 13, 12, 13), bar(6, 13, 14, 13, 14)]), plan({ stop: 5 })).trades.length === 1);

console.log("\n== 2. the stop, the target and the cost ==");
const flat = [bar(0, 10, 10, 10, 10), bar(1, 10, 10, 10, 10), bar(2, 10, 11, 10, 11)];
const both = B.backtest([...flat, bar(3, 100, 115, 90, 100), bar(4, 100, 100, 100, 100)], plan({ stop: 5, target: 10 })).trades[0];
check("where a day touched both, the stop is what happened", both.why === "stop" && both.got === 95 && both.result === -5, both);
const gap = B.backtest([...flat, bar(3, 100, 100, 100, 100), bar(4, 80, 85, 80, 85)], plan({ stop: 5 })).trades[0];
check("a day that opens under the stop gets out there, not at the stop", gap.got === 80 && gap.result === -20, gap);
const won = B.backtest([...flat, bar(3, 100, 105, 99, 104), bar(4, 104, 111, 104, 106)], plan({ target: 10 })).trades[0];
check("the target is taken where it stands, and a better open is taken too", won.why === "target" && won.got === 110 && B.backtest([...flat, bar(3, 100, 105, 99, 104), bar(4, 120, 121, 118, 119)], plan({ target: 10 })).trades[0].got === 120, won);
check("after so many days it is sold", B.backtest([...flat, bar(3, 100, 101, 100, 101), bar(4, 101, 102, 101, 102), bar(5, 102, 103, 102, 103), bar(6, 103, 104, 103, 104)], plan({ most: 2 })).trades[0].out === day(4));
const paid = B.backtest([...flat, bar(3, 100, 100, 100, 100), bar(4, 100, 110, 100, 100)], plan({ target: 10, cost: 1 }));
check("each purchase and each sale costs", paid.trades[0].result === 7.81 && paid.total === 7.81, paid.trades[0]);
check("holding stands beside it, with the same costs", paid.holding === Math.round((100 * 0.99 * 0.99 / 10 - 1) * 10000) / 100, paid.holding);

console.log("\n== 3. what it says of itself ==");
check("one trade after another, all the money each time, and the worst fall from the top", (() => { const x = B.backtest(up, plan()); return x.total === -38.46 && x.worstFall > 45 && x.worstFall < 47 && x.wins === 0 && x.average === -38.46; })(), B.backtest(up, plan()));
check("under thirty trades it says that they are few", r.few && B.FEW_TRADES === 30 && /\{made\.few && </.test(card));
const wave = Array.from({ length: 400 }, (_, i) => { const c = 100 + 10 * Math.sin(i / 2); return bar(i, c, c + 1, c - 1, c); });
check("with many it does not", !B.backtest(wave, plan({ days: 5 })).few);
check("that it is no advice, and what it does, stands under every result in every language", /\{t\("honest"\)\}/.test(card) && ["el", "en", "de", "fr", "es", "it", "pt", "ar", "ja", "zh"].every((l) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).backtest.honest.length > 30));

console.log("\n== 4. the signals ==");
const closes = [10, 11, 12, 11, 10, 9, 8, 9, 10, 11].map((c, i) => bar(i, c, c, c, c));
check("nothing is said before there are enough days", B.signalOf(closes, plan({ days: 3 })).slice(0, 3).join() === ",,true" && B.signalOf(closes, plan({ signal: "new_high", days: 3 }))[2] === null && B.signalOf(closes, plan({ signal: "rsi_below", days: 3 }))[2] === null);
check("a new high is over every high of the days before, and never over its own", B.signalOf(closes, plan({ signal: "new_high", days: 3 })).map((x) => (x === null ? "-" : x ? "1" : "0")).join("") === "---0000011" || B.signalOf(closes, plan({ signal: "new_high", days: 3 })).at(-1) === true && B.signalOf(closes, plan({ signal: "new_high", days: 3 }))[4] === false);
const fell = [...Array(10)].map((_, i) => bar(i, 100 - i, 100 - i, 100 - i, 100 - i)), rose = [...Array(10)].map((_, i) => bar(i, 100 + i, 100 + i, 100 + i, 100 + i));
check("RSI is 0 when it only falls and 100 when it only rises", B.signalOf(fell, plan({ signal: "rsi_below", days: 5, level: 1 })).at(-1) === true && B.signalOf(rose, plan({ signal: "rsi_below", days: 5, level: 99 })).at(-1) === false);

console.log("\n== 5. the file ==");
const greek = B.readBars(["Ημερομηνία", "Τιμή", "Άνοιγμα", "Υψηλό", "Χαμηλό"], [["05/03/2026", "1.250,50", "1.240,00", "1.260,00", "1.230,00"], ["04/03/2026", "1.240", "1.200", "1.245", "1.199"], ["", "", "", "", ""], ["χθες", "1", "1", "1", "1"]]);
check("read oldest first, with Greek names and Greek thousands, and what was not read is counted", JSON.stringify(greek) === JSON.stringify({ bars: [{ day: "2026-03-04", open: 1200, close: 1240, high: 1245, low: 1199 }, { day: "2026-03-05", open: 1240, close: 1250.5, high: 1260, low: 1230 }], only: false, skipped: 1 }), greek);
const site = B.readBars(["Date", "Price", "Open", "High", "Low", "Vol.", "Change %"], [["Mar 05, 2026", "12.5", "12", "13", "11.9", "1M", "0.5%"]]);
check("the way price sites write a day", site.bars[0].day === "2026-03-05" && site.bars[0].close === 12.5);
check("only closes is said, and no price or no day is no file", B.readBars(["Date", "Close"], [["2026-01-01", "5"]]).only === true && B.readBars(["Name", "Close"], [["a", "5"]]) === null && B.readBars(["Date", "Close"], [["2026-01-01", "-5"]]) === null);

console.log("\n== 6. where it stays ==");
check("the file is read on the device and goes nowhere, and no model is asked", !/fetch\(|XMLHttpRequest|sendBeacon|FormData/.test(card + rules) && /await chosen\.text\(\)/.test(card));
check("it never says buy, and it is behind its switch", !/buyNow|placeOrder/.test(card) && /\(await isFeatureOn\("backtest", user\)\) && <BacktestCard \/>/.test(page));
process.exit(end() > 0 ? 1 : 0);
