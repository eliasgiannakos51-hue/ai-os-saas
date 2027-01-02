/*
 * THE DAY OF THE BUSINESS AND THE EVENING NOTE (docs/QUEUE.md FS47.5 and GO45.4; the switches "business-today" and
 * "evening-note").
 *
 * Run: node scripts/tests/business-today.test.mjs
 *
 * What a week is set against, what an evening says, and that nobody gets one they did not ask for. On the screen, with
 * the run that sends: scripts/tests/business-today.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const T = await loadTs("src/lib/business/today.ts"), N = await loadTs("src/lib/evening/note.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/business/today/route.ts"), page = code("src/app/dashboard/my-business/page.tsx"), card = code("src/components/business/business-today.tsx"), send = code("src/lib/evening/send.ts"), wish = code("src/app/api/evening/route.ts"), cron = code("src/app/api/cron/morning/route.ts"), settings = code("src/app/dashboard/settings/page.tsx"), sql = readFileSync("supabase/migrations/20270118000000_evening_note.sql", "utf8");
const el = JSON.parse(readFileSync("messages/el.json", "utf8"));
const entry = (day, type, amount, category) => ({ id: day + amount, description: "", type, amount, day, category, guessed: true });

console.log("\n== 1. this week beside the one before ==");
// Wednesday 2027-01-06: Monday is the 4th, and the days to set it against are 28, 29 and 30 December.
const all = [entry("2027-01-04", "income", 100, "sales"), entry("2027-01-06", "income", 50.5, "sales"), entry("2027-01-05", "expense", 40, "rent"), entry("2026-12-28", "income", 80, "sales"), entry("2026-12-30", "expense", 10, "goods"), entry("2026-12-31", "income", 999, "sales"), entry("2027-01-03", "expense", 500, "rent"), entry("2026-12-27", "income", 777, "sales")];
const w = T.weekOf(all, "2027-01-06");
check("from Monday until today, and the same days of the week before: never half a week against a whole one", w.income === 150.5 && w.expense === 40 && w.before.income === 80 && w.before.expense === 10, w);
check("what changed, the largest first", JSON.stringify(w.changes) === JSON.stringify([{ category: "sales", type: "income", by: 70.5 }, { category: "rent", type: "expense", by: 40 }, { category: "goods", type: "expense", by: -10 }]), w.changes);
check("Monday and Sunday are of their own week, over New Year too", T.mondayOf("2027-01-04") === "2027-01-04" && T.mondayOf("2027-01-10") === "2027-01-04" && T.mondayOf("2027-01-01") === "2026-12-28" && T.readFrom("2027-01-06") === "2026-12-28");
check("with nothing before there is no comparison, and with nothing at all no week", T.weekOf([all[0]], "2027-01-06").before === null && T.weekOf([all[0]], "2027-01-06").changes.length === 0 && T.weekOf([], "2027-01-06") === null);
check("the screen says what is set against what", /t\("sameDays"\) : t\("noBefore"\)/.test(card) && el.businessToday.sameDays.length > 20);
check("the day is read by the morning's own rules, in the person's clock, and keeps nothing", /morningFacts\(supabase, user\.id, \{ now, timezone, locale, say \}\)/.test(route) && /noteLines\(\{ \.\.\.facts, money: null, week: null, made: null \}/.test(route) && !/\.insert\(|\.update\(|\.upsert\(/.test(route) && /localNow\(new Date\(iso\), timezone\)\.date/.test(route));
check("a quiet day is said, in one line", /day\.lines\.length === 0 \? <p data-testid="business-today-quiet"/.test(card));

console.log("\n== 2. what an evening says ==");
const fill = (s, v = {}) => Object.entries(v).reduce((t, [k, x]) => t.split(`{${k}}`).join(String(x)), s), said = (k, v) => fill(el.evening.note[k], v), morning = (k, v) => fill(k.split(".").reduce((o, x) => o[x], el.morning.note)[v.count === 1 ? "one" : "other"], v), euro = (n) => `${n} €`;
const none = { done: [], left: [], made: null, money: null, tomorrow: [] }, lines = (e) => N.eveningLines({ ...none, ...e }, said, morning, euro).map((l) => l.text);
check("an evening with nothing in it says nothing", lines({}).length === 0 && lines({ made: { documents: 0, images: 0, posts: 0, slides: 0, sites: 0 } }).length === 0);
const full = lines({ done: ["Τιμολόγια", "Ψώνια", "Τηλέφωνο", "Email", "Ταμείο"], left: ["Ραντεβού"], made: { documents: 2, images: 1, posts: 0, slides: 0, sites: 0 }, money: { income: 120, expense: 30 }, tomorrow: [{ kind: "task", what: "Τράπεζα", at: null }, { kind: "meeting", what: "Άννα", at: "09:00" }] });
check("what got done, what was made, the money, what was left, and tomorrow, in that order", JSON.stringify(full) === JSON.stringify(["Έγιναν σήμερα: Τιμολόγια, Ψώνια, Τηλέφωνο και 2 ακόμα", "Σήμερα έφτιαξες: 2 έγγραφα, 1 εικόνα.", "Σήμερα μπήκαν 120 € και βγήκαν 30 €.", "Έμειναν: Ραντεβού", "Αύριο: 09:00 Άννα, Τράπεζα"]), full);
check("what only came in, or only went out, is said alone", lines({ money: { income: 5, expense: 0 } })[0] === "Σήμερα μπήκαν 5 €." && lines({ money: { income: 0, expense: 7 } })[0] === "Σήμερα βγήκαν 7 €.");
check("tomorrow is the morning's own question, a day early", /now: new Date\(Date\.parse\(to\) \+ 12 \* 3_600_000\)/.test(send));
check("only the account's own rows", (send.match(/\.eq\("user_id", userId\)/g) ?? []).length === 5);

console.log("\n== 3. when it goes ==");
const row = (over = {}) => ({ evening: true, evening_hour: 20, last_evening: null, ...over }), at = (time, date = "2027-01-06") => ({ date, time });
check("at their hour and up to two after, once a day, and only if they asked", N.isEvening(row(), at("20:00")) && N.isEvening(row(), at("21:59")) && !N.isEvening(row(), at("19:59")) && !N.isEvening(row(), at("22:00")) && !N.isEvening(row({ last_evening: "2027-01-06" }), at("20:10")) && N.isEvening(row({ last_evening: "2027-01-05" }), at("20:10")) && !N.isEvening(row({ evening: false }), at("20:10")));
check("an hour of the evening, and no other", N.readEveningHour(17) === 17 && N.readEveningHour(23) === 23 && N.readEveningHour(8) === null && N.readEveningHour("20") === null && /check \(evening_hour between 17 and 23\)/.test(sql));
check("the day is taken before the note is made, in one statement that only one run wins", send.indexOf(".update({ last_evening: local.date })") > 0 && send.indexOf(".update({ last_evening: local.date })") < send.indexOf("await makeEvening(admin") && /last_evening\.is\.null,last_evening\.neq\.\$\{local\.date\}/.test(send) && /if \(!mine\?\.length\) return "taken";/.test(send));
check("a suspended account, a paused one, and one the switch is closed to get none", /\.eq\("evening", true\)\.not\("user_id", "in", suspendedIn\(suspended\)\)/.test(cron) && /!\(await isFeatureOn\("evening-note", account\.user\)\) \|\| \(await isPaused\(admin, userId\)\)/.test(send));
check("before its migration the morning goes on, and the setting says that it is not ready", (cron.match(/if \(isMissingColumn\(error\)\) return 0;/g) ?? []).length === 2 && /isMissingTable\(error\) \|\| isMissingColumn\(error\)\) return no\("not_ready", 503\)/.test(wish));
check("the person may write the wish and not the day it was sent", /grant insert \(evening, evening_hour\), update \(evening, evening_hour\)/.test(sql) && !/grant[^;]*last_evening/.test(sql));
check("no model and no charge", ![route, send, wish, cron].some((c) => /runCompletion|chargedStep|reserveCredits/.test(c)));
check("behind their switches", /\(await isFeatureOn\("business-today", user\)\) && <BusinessToday \/>/.test(page) && /if \(!\(await isFeatureOn\("business-today", user\)\)\)/.test(route) && /\(await isFeatureOn\("evening-note", user\)\) && <EveningSettings \/>/.test(settings) && /\(await isFeatureOn\("evening-note", user\)\) \? \{ supabase, userId: user\.id \} : no\("not_enabled", 404\)/.test(wish));
process.exit(end() > 0 ? 1 : 0);
