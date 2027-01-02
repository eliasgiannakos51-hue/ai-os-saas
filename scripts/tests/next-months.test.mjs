/*
 * THE NEXT THREE MONTHS (docs/BUILD-SPECS.md 3Β Προβλέψεις, scenarios 3, 4 and 5; the switch "next-months").
 *
 * Run: node scripts/tests/next-months.test.mjs
 *
 * Against money whose next month is known. On the screen: scripts/tests/next-months.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const N = await loadTsLinked("src/lib/finance/next-months.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/finance/ahead/route.ts"), ui = code("src/components/finance/next-months.tsx"), page = code("src/app/dashboard/[module]/page.tsx"), predictions = code("src/app/dashboard/predictions/page.tsx");
const safe = (f) => { try { return f(); } catch { return "broke"; } };
const month = (from, i) => { const d = new Date(Date.UTC(2025, from - 1 + i, 1)); return d.toISOString().slice(0, 7); };
/** `n` months from January 2025: so much in on the 3rd, so much out on the 10th. */
const money = (n, income, expense) => Array.from({ length: n }, (_, i) => [{ day: `${month(1, i)}-03`, type: "income", amount: income(i) }, { day: `${month(1, i)}-10`, type: "expense", amount: expense(i) }]).flat();

console.log("\n== 1. when there is too little to say ==");
ok("nothing written: none, and six are needed", JSON.stringify(N.aheadOf([], "2025-09-15")) === JSON.stringify({ ok: false, months: 0, need: 6 }));
ok("four whole months: two more", JSON.stringify(safe(() => N.aheadOf(money(5, () => 100, () => 50), "2025-05-20"))) === JSON.stringify({ ok: false, months: 4, need: 2 }));
ok("a first month that began half-way is not a whole one", N.aheadOf(money(7, () => 100, () => 50).map((e, i) => (i < 2 ? { ...e, day: "2025-01-20" } : e)), "2025-07-20").months === 5);

console.log("\n== 2. money that grows by a hundred a month ==");
const grows = N.aheadOf(money(12, (i) => 1000 + i * 100, () => 400), "2025-12-15");
ok("the running month is left out, and the three after the last whole one are told, the running one first", grows.ok && grows.from === 11 && grows.months.map((m) => m.month).join() === "2025-12,2026-01,2026-02");
ok("the next goes on growing, and what never changed stays", grows.months.map((m) => m.income.value).join() === "2100,2200,2300" && grows.months.every((m) => m.expense.value === 400 && m.expense.low === 400 && m.expense.high === 400), grows.months);
ok("half a month of the running one is no fall", N.aheadOf([...money(11, () => 1000, () => 400), { day: "2025-12-02", type: "income", amount: 5 }], "2025-12-03").months[0].income.value === 1000);
const wild = N.aheadOf(money(12, (i) => (i % 2 ? 2000 : 1000), () => 400), "2025-12-15").months[0].income;
ok("money that jumps has a range round it, and never under nothing", wild.low < wild.value && wild.high > wild.value && wild.high - wild.low > 1000 && N.aheadOf(money(12, (i) => (i < 9 ? 900 : 0), () => 1), "2026-01-15").months.every((m) => m.income.low >= 0));
ok("a month with no entry is a month with nothing, not a month that is not there", N.aheadOf(money(12, () => 1000, () => 400).filter((e) => !e.day.startsWith("2025-06")), "2026-01-15").past.find((p) => p.month === "2025-06").left === 0);
ok("no more than a year of what was is drawn", N.aheadOf(money(20, () => 1000, () => 400), "2026-09-15").past.length === 12 && N.aheadOf(money(20, () => 1000, () => 400), "2026-09-15").past[0].left === 600);

console.log("\n== 3. four ways ==");
const m = [{ month: "2026-01", income: { value: 1000, low: 700, high: 1300 }, expense: { value: 400, low: 300, high: 550 } }], left = (w, o) => N.wayOf(m, w, o)[0].left;
ok("as usual, good and hard are what they say they are", left("usual") === 600 && left("good") === 900 && left("hard") === 150);
ok("one's own is the usual with what one changed", left("own", { income: 10, expense: 200 }) === 500 && left("own", { income: 0, expense: 0 }) === 600 && N.wayOf(m, "own", { income: 0, expense: -999 })[0].expense === 0);
ok("numbers as people type them, and nothing typed is nothing changed", N.readOwn("-10", 200) === -10 && N.readOwn("15,5", 200) === 15.5 && N.readOwn("", 200) === 0 && N.readOwn("−5", 200) === -5 && ["πολλά", "1e3", "999", "--4"].every((t) => N.readOwn(t, 200) === null));
ok("the screen says what each takes for granted, from how many months, and what is missing", /t\("why\.usual"\)/.test(ui) && /data-testid="ahead-why"/.test(ui) && /t\("from", \{ months: data\.from \}\)/.test(ui) && /t\("few", \{ months: data\.months, need: data\.need \}\)/.test(ui));

console.log("\n== 4. whose, and from what ==");
ok("the person's own, every page of them, or none at all", /\.eq\("user_id", user\.id\)/.test(route) && /\.range\(page \* PAGE, page \* PAGE \+ PAGE - 1\)/.test(route) && /code: "too_many"/.test(route));
ok("an entry with no day of its own is of the day it was written, where its person is", /r\.occurred_at \?\? r\.created_at/.test(route) && /localNow\(new Date\(iso\), zone\)\.date/.test(route));
ok("no model, no charge, behind the switch on both pages", !/chargedStep|runCompletion/.test(route) && [route, page, predictions].every((s) => /isFeatureOn\("next-months", user\)/.test(s)));

process.exit(end() > 0 ? 1 : 0);
