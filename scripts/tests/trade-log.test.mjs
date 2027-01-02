/*
 * THE LOG OF THE TRADING JOURNAL (docs/BUILD-SPECS.md 3Δ Trading, scenarios 3, 4 and 5; the switch "trade-log").
 *
 * Run: node scripts/tests/trade-log.test.mjs
 *
 * Against trades whose habit was put there, and against trades that have none. On the screen: scripts/tests/trade-log.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

process.env.TZ = "Europe/Athens";
const { ok, end } = tally();
const H = await loadTsLinked("src/lib/trading/habits.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/trading/[id]/route.ts"), ui = code("src/components/trading/trade-log.tsx"), page = code("src/app/dashboard/trading-journal/page.tsx");
const row = (i, more = {}) => H.toLog({ id: String(i), symbol: "EURUSD", direction: "long", pnl: 10, entered_at: "2026-11-02T09:30:00+00:00", import_id: "x", ...more });

console.log("\n== 1. a trade as it is known ==");
ok("what is left after its costs", row(1, { pnl: "10.5", commission: "3.5" }).net === 7 && row(1, { pnl: null }).net === null);
ok("a day with no hour has no hour, and no day at all is none", H.clock(row(1, { entered_at: null, occurred_at: "2026-11-02T00:00:00+00:00" })).hour === null && H.clock(row(1, { entered_at: null, occurred_at: "2026-11-02T00:00:00+00:00" })).weekday === 0 && H.clock(row(1, { entered_at: null, created_at: "2026-11-02T09:00:00Z" })) === null);
ok("a broker's file is read by its own clock, what was typed by the person's", H.clock(row(1)).hour === 9 && H.clock(row(1, { import_id: null })).hour === 11 && H.clock(row(1, { import_id: null, entered_at: "2026-11-01T22:30:00+00:00" })).weekday === 0);
ok("how long it was held, when both are known", row(1, { exited_at: "2026-11-02T10:30:00+00:00" }).seconds === 3600 && row(1).seconds === null);

console.log("\n== 2. by day and by hour ==");
const three = [row(1, { pnl: 10 }), row(2, { pnl: -4 }), row(3, { pnl: 5, entered_at: "2026-11-03T14:00:00+00:00" }), row(4, { pnl: null })];
ok("Monday first, with how many, how many won and what was left", JSON.stringify(H.byWeekday(three)) === JSON.stringify([{ key: 0, trades: 2, won: 1, net: 6 }, { key: 1, trades: 1, won: 1, net: 5 }]) && H.byHour(three).map((h) => h.key).join() === "9,14");
ok("one with no result is in neither", H.byWeekday([row(1, { pnl: null })]).length === 0);

console.log("\n== 3. what repeats ==");
const day = (d, hour) => `2026-11-${String(d).padStart(2, "0")}T${String(hour).padStart(2, "0")}:15:00+00:00`;
// Mondays (2, 9, 16, 23) win nine in ten; the other days three in ten.
const habit = Array.from({ length: 60 }, (_, i) => { const monday = i % 3 === 0; return row(i, { symbol: ["EURUSD", "XAUUSD", "US30"][(i >> 2) % 3], entered_at: day(monday ? [2, 9, 16, 23][i % 4] : [3, 4, 5, 6][i % 4], 9 + (i % 7)), direction: i % 5 < 3 ? "long" : "short", pnl: (monday ? i % 10 !== 0 : i % 10 < 3) ? 20 : -15 }); });
const r = H.repeatsOf(habit);
ok("the habit that was put there is the first that is found, with its numbers and the rest's", r.more[0].kind === "weekday" && r.more[0].value === "0" && r.more[0].trades === 20 && r.more[0].percent >= 80 && r.more[0].rest <= 40 && !r.more[0].few, r);
let seed = 7; const any = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
const chance = Array.from({ length: 100 }, () => H.repeatsOf(Array.from({ length: 120 }, (_, i) => row(i, { entered_at: day(2 + any(5), 8 + any(9)), direction: any(2) ? "long" : "short", symbol: ["A", "B", "C", "D"][any(4)], pnl: any(2) ? 10 : -10 })))), said = chance.filter((r) => r.more.length + r.less.length > 0).length;
ok("of a hundred logs of pure chance, a habit is seen in no more than one in five", said <= 20, said);
ok("seven of a kind say nothing, however they went", H.repeatsOf([...Array.from({ length: 7 }, (_, i) => row(i, { symbol: "GOLD", pnl: 5 })), ...Array.from({ length: 30 }, (_, i) => row(100 + i, { pnl: -5 }))]).more.every((x) => x.value !== "GOLD"));
ok("under twenty it is said to be few", H.repeatsOf([...Array.from({ length: 9 }, (_, i) => row(i, { symbol: "GOLD", pnl: 5 })), ...Array.from({ length: 30 }, (_, i) => row(100 + i, { pnl: -5 }))]).more.find((x) => x.value === "GOLD")?.few === true && /r\.few && <span/.test(ui));
const five = [...[95, 90, 85, 80, 75].flatMap((share, k) => Array.from({ length: 20 }, (_, i) => row(`s${k}-${i}`, { symbol: `S${k}`, direction: null, pnl: i < share / 5 ? 5 : -5 }))), ...Array.from({ length: 150 }, (_, i) => row(`l${i}`, { symbol: "L", direction: null, pnl: i % 10 ? -5 : 5 }))];
ok("no more than three of each, the furthest from the rest first", H.repeatsOf(five).more.map((x) => x.value).join() === "S0,S1,S2" && H.repeatsOf(five).less.map((x) => x.value).join() === "L");
ok("it is said that it is no advice", /\{t\("only"\)\}/.test(ui) && /not advice/.test(JSON.parse(readFileSync("messages/en.json", "utf8")).tradeLog.only));

console.log("\n== 4. notes and a picture ==");
ok("only the person's own trade, and only a picture that is theirs", (route.match(/\.eq\("user_id", a\.user\.id\)/g) ?? []).length === 4 && /if \(!file \|\| !PICTURE\.test\(String\(file\.filename\)\)\) return no\("not_a_picture", 400\)/.test(route) && /isFeatureOn\("trade-log", user\)/.test(route) && /isFeatureOn\("trade-log", user\)/.test(page));
ok("the address of a picture is signed for a moment and never kept", /createSignedUrl\(String\(file\.storage_path\), SIGNED_URL_TTL_SECONDS\)/.test(route) && /"Cache-Control", "no-store"/.test(route));
ok("before the table can keep one, no picture is offered", /pictures=\{log\.length > 0 && "picture_file" in log\[0\]!\}/.test(page) && /\{pictures && !picture && \(/.test(ui));
ok("the screen waits for the clock of who reads", /if \(!here\) return null;/.test(ui));
ok("no model is asked and nothing is bought or sold", ![route, ui].some((s) => /runCompletion|chargedStep|\/order|placeOrder/i.test(s)));

process.exit(end() > 0 ? 1 : 0);
