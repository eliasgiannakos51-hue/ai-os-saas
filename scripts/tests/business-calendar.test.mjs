/*
 * THE CALENDAR OF A GREEK BUSINESS, THE CHECK BEFORE PUBLISHING, AND MONEY SAID IN TELEGRAM
 * (docs/MASTER.md, Part 18 §5.6 and §5.8; docs/QUEUE.md AT2).
 *
 * Run: node scripts/tests/business-calendar.test.mjs
 *
 * The dates are held against printed calendars, year by year; the sentence about money is run
 * through the reader Finances uses.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const C = await loadTs("src/lib/business/calendar.ts"), Q = await loadTs("src/lib/finance/quick-entry.ts"), P = await loadTs("src/lib/business/profile.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const LOCALES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"], words = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8"))]));
const of = (y) => Object.fromEntries(C.daysOf(y).map((d) => [d.key, d.date]));

console.log("\n== 1. the dates ==");
check("Orthodox Easter, as it is printed", [2024, 2025, 2026, 2027, 2028, 2029, 2030].map(C.orthodoxEaster).join() === "2024-05-05,2025-04-20,2026-04-12,2027-05-02,2028-04-16,2029-04-08,2030-04-28", [2024, 2025, 2026, 2027, 2028, 2029, 2030].map(C.orthodoxEaster));
const y = of(2027);
check("what moves with it", y.cleanMonday === "2027-03-15" && y.smokeyThursday === "2027-03-04" && y.goodFriday === "2027-04-30" && y.easterMonday === "2027-05-03" && y.whitMonday === "2027-06-21", y);
check("the sales start on the second Monday, and Black Friday follows the fourth Thursday", y.winterSales === "2027-01-11" && of(2026).winterSales === "2026-01-12" && y.summerSales === "2027-07-12" && y.blackFriday === "2027-11-26" && of(2024).blackFriday === "2024-11-29", y);
check("mothers' day and fathers' day", y.mothersDay === "2027-05-09" && y.fathersDay === "2027-06-20" && of(2026).mothersDay === "2026-05-10");
check("every day has its name, in ten languages", C.DAYS.length === 22 && LOCALES.every((l) => C.DAYS.every((d) => typeof words[l].business.day.names[d] === "string")) && C.daysOf(2027).length === C.DAYS.length);

console.log("\n== 2. when it is said ==");
const next = (...a) => { const d = C.nextDay(...a); return d && `${d.key} ${d.inDays}`; };
check("from eight days before until the day before", next("2027-10-20", [], []) === "october28 8" && next("2027-10-19", [], []) === null && next("2027-10-27", [], []) === "october28 1" && next("2027-10-28", [], []) === null);
check("over the end of a year", next("2026-12-28", [], []) === "newYear 4");
check("answered, it is not asked again, and the next one is", next("2027-12-20", ["christmas-2027-12-25"], []) === "secondChristmas 6" && next("2027-12-20", ["christmas-2026-12-25"], []) === "christmas 5");
check("a day they have already written that they are closed on is not asked about", next("2027-12-20", [], ["2027-12-25"]) === "secondChristmas 6");
check("only where this calendar is on the wall", C.keepsIt("Europe/Athens") && C.keepsIt("Asia/Nicosia") && !C.keepsIt("Europe/Berlin"));
check("an answer that is not a day's is not kept", P.cleanProfile({ answered: ["christmas-2027-12-25", "x", 4, "<b>-2027-12-25"] }).answered.join() === "christmas-2027-12-25");
const day = code("src/app/api/business/day/route.ts"), line = code("src/components/business/business-day.tsx");
check("the day that is closed is the one that was asked, whatever the request says", /nextDay\(localNow\(new Date\(\), profile\.timezone\)\.date, profile\.answered, profile\.closed\)/.test(day) && !/body\??\.(?:date|day|key)/.test(day));
check("never on Home, where nothing else stands", !/business-day/.test(readFileSync("src/app/dashboard/overview/page.tsx", "utf8")) && /<BusinessDay user=\{user\} \/>/.test(readFileSync("src/app/dashboard/my-business/page.tsx", "utf8")) && /day=\{await postForDay\(user\.id\)\}/.test(readFileSync("src/app/dashboard/posts/page.tsx", "utf8")) && /profileFor\(/.test(line));

console.log("\n== 3. before it goes out ==");
const ask = code("src/components/business/price-check.tsx");
check("beside «publish» of a site and above the posts", /before=\{stage && complete \? <><SiteCheckNote check=\{check\} \/><PriceCheck tool="site"/.test(code("src/components/website-builder/website-shell.tsx")) && /<PriceCheck tool="posts" id=\{shown\.id\}/.test(code("src/components/posts/posts-shell.tsx")));
check("it says and it stops nobody, and looks at that one piece alone", !/disabled=\{wrong/.test(ask) && /isSpreadTool\(tool\) && isUuid\(id\) \? \{ tool, id \} : undefined/.test(code("src/app/api/business/prices/route.ts")) && /all\.eq\("id", only\.id\)\.limit\(1\)/.test(code("src/lib/business/spread.ts")) && /\.eq\("user_id", userId\)/.test(code("src/lib/business/spread.ts")));

console.log("\n== 4. money said in Telegram ==");
const talk = code("src/lib/telegram/talk.ts"), money = talk.slice(talk.indexOf("async function wroteMoney("), talk.indexOf("async function readDocument("));
const reads = (s) => { const r = Q.readMoneySentence(s); return r.ok && Q.CURRENCY_SAID.test(s) && !/[?;;؟？]/.test(s) ? `${r.entry.type} ${r.entry.amount} ${r.entry.description}` : null; };
check("an expense and an income, in their own words", reads("πλήρωσα 50€ ρεύμα") === "expense 50 ρεύμα" && reads("Εισέπραξα 1.200 ευρώ από τον Νίκο") === "income 1200 από τον Νίκο" && reads("paid 20 euro for coffee") === "expense 20 coffee", [reads("πλήρωσα 50€ ρεύμα"), reads("Εισέπραξα 1.200 ευρώ από τον Νίκο"), reads("paid 20 euro for coffee")]);
check("a question, a number that is not money and two amounts go to the answer instead", [reads("Πλήρωσα 50 ευρώ ρεύμα, είναι πολλά;"), reads("πήρα 3 παιδιά από το σχολείο"), reads("πλήρωσα 30 και 20 ευρώ")].every((x) => x === null));
check("the same rules are in the bot, and the switch of Finances", /\/\[\?;;؟？\]\/\.test\(said\)/.test(money) && /!CURRENCY_SAID\.test\(said\)/.test(money) && /isFeatureOn\("finance-sales", ctx\.user\)/.test(money) && !/runCompletion|chargedStep/.test(money));
check("what somebody else wrote is never this person's money", /if \(!m\.forwarded && !m\.voice && !m\.photo && !m\.document && !m\.replyTo && \(await wroteMoney\(ctx, m\.text\)\)\) return;/.test(talk) && /if \(!m\.forwarded && !m\.text && \(await wroteMoney\(ctx, heard\.text\)\)\)/.test(talk));
check("one press takes it out, for a day, and only their own", /from\("finance_entries"\)\.delete\(\)\.eq\("id", m\[2\]\)\.eq\("user_id", user\.id\)\.gt\("created_at"/.test(talk) && /\[ynad\]/.test(talk));

process.exit(end() > 0 ? 1 : 0);
