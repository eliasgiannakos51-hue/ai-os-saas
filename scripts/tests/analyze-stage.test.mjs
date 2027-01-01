/*
 * NEXT MONTH, THE QUESTIONS OF THE ANALYZE SCREEN AND THE FILES MADE OF THEM
 * (src/lib/data-analysis/forecast.ts, query.ts, section.ts and report.ts).
 *
 * Run: node scripts/tests/analyze-stage.test.mjs
 *
 * The series here have a next value that is known before the app is asked. What
 * the screen does with them: scripts/tests/analyze-stage.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const F = await loadTs("src/lib/data-analysis/forecast.ts");
const Q = await loadTs("src/lib/data-analysis/query.ts");
const S = await loadTs("src/lib/data-analysis/section.ts");
const R = await loadTs("src/lib/data-analysis/report.ts");
const { profileTable } = await loadTs("src/lib/data-analysis/profile.ts");
const { ok, end } = tally();
const near = (a, b, by = 0.01) => Math.abs(a - b) <= by;

console.log("\n== next month ==");
const months = (n, f) => Array.from({ length: n }, (_, i) => ({ month: 24_000 + i, value: f(i) }));
const line = F.nextValue(months(10, (i) => 100 + 5 * i), 24_010);
ok("a straight line goes on: 150, with no doubt about it", near(line.value, 150) && near(line.low, 150) && near(line.high, 150), line);
const habit = (i) => [80, 90, 100, 110, 120, 130, 120, 110, 100, 90, 80, 70][i % 12];
const season = F.nextValue(months(24, habit), 24_024);
ok("two years of the same habit: January is January again, not the average", season.seasonal && near(season.value, 80, 0.5), season);
const grown = F.nextValue(months(36, (i) => habit(i) * (1 + 0.1 * Math.floor(i / 12))), 24_036);
ok("a year that grew is followed by one that grows", grown.value > 96 && grown.value < 112, grown);
let inside = 0;
let seed = 7;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const bell = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
for (let k = 0; k < 2000; k++) {
  const noisy = months(13, (i) => 500 + 3 * i + 20 * bell());
  const f = F.nextValue(noisy.slice(0, 12), 24_012);
  if (noisy[12].value >= f.low && noisy[12].value <= f.high) inside++;
}
ok("the likely range holds the real value about eight times in ten (two thousand series)", inside / 2000 > 0.76 && inside / 2000 < 0.84, inside / 2000);
ok("five months are too few", F.nextValue(months(5, () => 1), 24_005) === null);
ok("what was never below zero is not expected there", F.nextValue(months(8, (i) => 70 - 10 * i).map((p) => ({ ...p, value: Math.max(0, p.value) })), 24_012).low >= 0);
const days = (from, to) => { const out = []; for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d = new Date(d.getTime() + 86_400_000)) out.push(d.toISOString().slice(0, 10)); return out; };
const span = F.wholeMonths(days("2026-01-15", "2026-06-10"));
ok("half a month at either end is left out", span.to - span.from + 1 === 4, span);
ok("one row a month is a table of months, every one whole", (() => { const s = F.wholeMonths(["2026-01-15", "2026-02-15", "2026-03-15"]); return s.to - s.from + 1 === 3; })());
const short = F.forecastNext(new Map([["α", days("2026-01-01", "2026-03-31").map((date) => ({ date, value: 1 }))]]), { dateColumn: "Ημερομηνία", average: false });
ok("too little is a refusal with the number of months there are", short.ok === false && short.months === 3, short);

console.log("\n== the questions ==");
const headers = ["Ημερομηνία", "Προϊόν", "Τεμάχια"];
const rows = [["2026-01-10", "Ψωμί", "10"], ["2026-01-20", "Πίτα", "30"], ["2026-07-05", "Ψωμί", "40"], ["2026-07-06", "Πίτα", "20"], ["2026-12-01", "Ψωμί", "5"], ["2026-12-02", "Κέικ", "7"]];
const profile = profileTable(headers, rows);
const ask = (raw) => { const v = Q.validateQuery(raw, profile); return v.ok ? Q.runQuery(v.query, profile, headers, rows) : v; };
const winter = { a: { label: "Χειμώνας", filters: [{ column: "Ημερομηνία", op: "months", value: "12,1,2" }] }, b: { label: "Καλοκαίρι", filters: [{ column: "Ημερομηνία", op: "months", value: "6,7,8" }] } };
let versus;
try { versus = ask({ groupBy: "Προϊόν", measure: "Τεμάχια", aggregation: "sum", filters: [], limit: 10, compare: winter }); } catch (e) { versus = { failed: String(e?.message).slice(0, 200) }; }
const by = Object.fromEntries((versus.rows ?? []).map((r) => [r.group, [r.value, r.other?.value ?? null]]));
ok("winter against summer, each product in both, one that has no summer says so", JSON.stringify(by["Ψωμί"]) === "[15,40]" && JSON.stringify(by["Πίτα"]) === "[30,20]" && JSON.stringify(by["Κέικ"]) === "[7,null]", versus);
const monthly = ask({ groupBy: "Ημερομηνία", period: "month", measure: "Τεμάχια", aggregation: "sum", filters: [], limit: 50 });
ok("by month, in the order of time", JSON.stringify(monthly.rows.map((r) => [r.group, r.value])) === '[["2026-01",40],["2026-07",60],["2026-12",12]]', monthly.rows);
ok("a month that is no month, and a column there is not, are refused", ask({ aggregation: "count", filters: [{ column: "Ημερομηνία", op: "months", value: "13" }] }).ok === false && ask({ aggregation: "count", groupBy: "Καιρός", filters: [] }).ok === false);
ok("the whole is there for a share of it", ask({ groupBy: "Προϊόν", measure: "Τεμάχια", aggregation: "sum", filters: [], limit: 1 }).total === 112);

console.log("\n== what is said and what is saved ==");
const words = JSON.parse(readFileSync("messages/el.json", "utf8")).dataAnalysis.stage;
const say = (key, vars = {}) => String(words[key]).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
const how = S.howOf(versus, "el", say).join("\n");
ok("how it was calculated names the two parts by their months, in the form that stands alone", how.includes("Δεκέμβριος") && !how.includes("Δεκεμβρίου") && how.includes("Καλοκαίρι"), how);
const tiles = S.tilesOf(versus, "el", say);
ok("the big numbers: what rose, what fell, by how much", tiles.some((t) => t.label === "Πίτα" && t.value === "+50%") && tiles.some((t) => t.label === "Ψωμί" && /^[-−]63\s?%$/.test(t.value)), tiles);
const input = { id: "1", title: "Πωλήσεις", fileName: "πωλήσεις.csv", rowCount: rows.length, questions: [{ id: "a", question: "Χειμώνας ή καλοκαίρι;", answer: "Τον χειμώνα η πίτα.", evidence: versus }, { id: "b", question: "Ο καιρός;", answer: "Δεν υπάρχει.", evidence: { refused: "no column" } }] };
const sheets = R.reportSheets(input, "el", say);
const cells = R.reportSheets({ ...input, questions: [{ ...input.questions[0], evidence: { ...versus, rows: [{ group: "=1+1", value: 1234.5, rows: 2, other: { value: 2000, rows: 1 } }] } }] }, "el", say)[0].data;
ok("in the spreadsheet a number is a number, without the marks it is read with, and a name that begins as a formula is a name", sheets[0].data.B5 === "30" && cells.B5 === "1234.5" && cells.C5 === "2000" && cells.A5 === "'=1+1", cells);
const deck = R.reportDeck(input, "el", say);
ok("the slides carry the chart's own numbers", deck?.slides.some((s) => s.chart?.points.some((p) => p.value === 15)), deck?.slides.map((s) => s.chart));
ok("a question the file could not answer takes no place in them, and a report of none is none", !JSON.stringify(deck).includes("καιρός") && R.reportDeck({ ...input, questions: [input.questions[1]] }, "el", say) === null);
process.exit(end() > 0 ? 1 : 0);
