/*
 * THE MORNING NOTE (docs/MASTER.md, Part 18 §5.11 and §5.12; the switch "morning").
 *
 * Run: node scripts/tests/morning.test.mjs
 *
 * The setting, the quarter-hour run and the Telegram chat are walked in
 * scripts/tests/morning.prodtest.mjs; the claim and the rights in scripts/tests/morning.dbtest.mjs.
 * Here: what a note says and when it says nothing, whose hour it is, and that a day begins where the
 * person is.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const N = await loadTs("src/lib/morning/note.ts"), pluralForm = (l, n) => new Intl.PluralRules(l).select(n);
const code = (p) => stripComments(readFileSync(p, "utf8"));
const LOCALES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"], words = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).morning]));
const collect = code("src/lib/morning/collect.ts"), send = code("src/lib/morning/send.ts"), cron = code("src/app/api/cron/morning/route.ts"), route = code("src/app/api/morning/route.ts");
const facts = (more) => ({ ...N.NOTHING, ...more }), said = (f) => N.noteLines(f, (k, v) => `${k}${v ? `(${Object.values(v).join("|")})` : ""}`, (n) => `${n}€`);

console.log("\n== 1. what it says ==");
check("nothing in, nothing out", said(N.NOTHING).length === 0);
const day = said(facts({ today: [{ kind: "task", what: "Ψωμί", at: null }, { kind: "meeting", what: "Τιμές", at: "17:00" }, { kind: "lead", what: "Μαρία", at: null }, { kind: "post", what: "Instagram", at: "09:30" }] }));
check("today by its hour, and what has none after it", day.map((l) => l.text).join() === "at(09:30|Instagram),at(17:00|Τιμές),call(Μαρία),due(Ψωμί)", day);
const many = said(facts({ today: Array.from({ length: 9 }, (_, i) => ({ kind: "task", what: `${i}`, at: null })) }));
check("never a list: six, and how many more", many.length === 7 && many[6].text === "more(3)", many);
const waits = said(facts({ waiting: { comments: 2, commentsAt: "/dashboard/documents?record=x", posts: 1, forms: 3, bookings: 1 } }));
check("what waits, each where it is answered", waits.map((l) => `${l.text}${l.href}`).join() === "bookings(1)/dashboard/my-business#desk,comments(2)/dashboard/documents?record=x,posts(1)/dashboard/posts,forms(3)/dashboard/form-submissions", waits);
const money = (m) => said(facts({ money: m }))[0]?.text;
check("yesterday's money, and no zero said", money({ income: 120, expense: 50 }) === "moneyBoth(120€|50€)" && money({ income: 120, expense: 0 }) === "moneyIn(120€)" && money({ income: 0, expense: 50 }) === "moneyOut(50€)");
const week = (income, before) => said(facts({ week: { income, before } }))[0]?.text;
check("a week beside the one before it, and none beside nothing", week(110, 100) === "weekUp(110€|10)" && week(75, 100) === "weekDown(75€|25)" && week(100, 100) === "weekSame(100€)" && week(100, 0) === undefined && week(0, 100) === undefined, [week(110, 100), week(75, 100)]);
check("what was made in a month, without what was not", said(facts({ made: { month: "Δεκέμβριος", documents: 3, images: 0, posts: 1, slides: 0, sites: 0 } }))[0].text === "made.said(Δεκέμβριος|made.documents(3), made.posts(1))" && said(facts({ made: { month: "x", documents: 0, images: 0, posts: 0, slides: 0, sites: 0 } })).length === 0);
const leads = [...day, ...many, ...waits].map((l) => l.href.split(/[?#]/)[0]), MODULES = readFileSync("src/lib/modules.ts", "utf8");
const all = [...new Set([...leads, "/dashboard/finance", "/dashboard/my-stuff", "/dashboard/my-business", "/dashboard/sales"])];
check("every line opens a page that exists", leads.length >= 10 && ["/dashboard/finance", "/dashboard/my-stuff"].every((h) => code("src/lib/morning/note.ts").includes(`"${h}"`)) && all.every((h) => existsSync(`src/app${h}/page.tsx`) || MODULES.includes(`slug: "${h.split("/").pop()}"`)), all);

console.log("\n== 2. when ==");
const wish = { wanted: true, hour: 8, last_day: null }, at = (time, date = "2027-01-05") => ({ date, time });
check("at their hour, and up to two hours late after an outage", !N.isDue(wish, at("07:59")) && N.isDue(wish, at("08:00")) && N.isDue(wish, at("09:45")) && !N.isDue(wish, at("10:00")));
check("once a day, and never when it is off", !N.isDue({ ...wish, last_day: "2027-01-05" }, at("08:15")) && N.isDue({ ...wish, last_day: "2027-01-04" }, at("08:15")) && !N.isDue({ ...wish, wanted: false }, at("08:15")));
check("a morning hour and nothing else", N.readHour(5) === 5 && N.readHour(11) === 11 && [4, 12, 8.5, "8", null].every((v) => N.readHour(v) === null));
check("the day before, over a month and a year", N.daysBack("2027-01-01") === "2026-12-31" && N.daysBack("2027-03-01") === "2027-02-28" && N.daysBack("2027-01-05", 7) === "2026-12-29");
const midnight = (d, z) => N.startOf(d, z);
check("a day begins where the person is, winter and summer", midnight("2027-01-05", "Europe/Athens") === "2027-01-04T22:00:00.000Z" && midnight("2027-07-05", "Europe/Athens") === "2027-07-04T21:00:00.000Z" && midnight("2027-01-05", "America/New_York") === "2027-01-05T05:00:00.000Z" && midnight("2027-01-05", "Asia/Tokyo") === "2027-01-04T15:00:00.000Z");
// In Sydney the clock has already changed when that day begins in Greenwich: one look is an hour off, and the second puts it right.
check("and on the days that the clock changes", midnight("2027-04-04", "Australia/Sydney") === "2027-04-03T13:00:00.000Z" && midnight("2027-03-28", "Europe/Athens") === "2027-03-27T22:00:00.000Z" && midnight("2027-03-29", "Europe/Athens") === "2027-03-28T21:00:00.000Z" && midnight("2027-10-31", "Europe/Athens") === "2027-10-30T21:00:00.000Z" && midnight("2027-11-01", "Europe/Athens") === "2027-10-31T22:00:00.000Z", [midnight("2027-04-04", "Australia/Sydney"), midnight("2027-03-28", "Europe/Athens"), midnight("2027-10-31", "Europe/Athens")]);
check("a clock that does not exist is Greece's", N.readZone("Europe/Nowhere") === "Europe/Athens" && N.readZone(5) === "Europe/Athens" && N.readZone("Asia/Tokyo") === "Asia/Tokyo");

console.log("\n== 3. in their language ==");
const leaf = (o, p) => p.split(".").reduce((x, k) => x?.[k], o), COUNTED = ["more", "bookings", "comments", "posts", "forms", "idea", "made.documents", "made.slides", "made.images", "made.posts", "made.sites"], PLAIN = ["at", "comes", "due", "call", "postOn", "moneyBoth", "moneyIn", "moneyOut", "weekSame", "weekUp", "weekDown", "made.said"];
check("every line has its words in ten languages, and a count its own forms", LOCALES.every((l) => PLAIN.every((k) => typeof leaf(words[l].note, k) === "string") && COUNTED.every((k) => [...new Set([0, 1, 2, 5, 11, 100].map((n) => pluralForm(l, n)))].every((f) => typeof leaf(words[l].note, `${k}.${f}`) === "string" || (l !== "ar" && typeof leaf(words[l].note, `${k}.other`) === "string")))), LOCALES.filter((l) => !COUNTED.every((k) => leaf(words[l].note, `${k}.other`))));
const used = [...`${code("src/lib/morning/note.ts")}\n${collect}`.matchAll(/say\((?:change > 0 \? )?"([a-zA-Z.]+)"/g)].map((m) => m[1]);
check("and no line says a key that is not there", used.length >= 12 && used.every((k) => leaf(words.el.note, k) !== undefined), used.filter((k) => leaf(words.el.note, k) === undefined));
check("a count goes through the forms of the language", /typeof values\?\.count === "number" \? o\.t\.n\(at, values\.count, values\) : o\.t\(at, values\)/.test(send));

console.log("\n== 4. whose rows, and once ==");
const reads = [...collect.matchAll(/db\.from\(("[a-z_]+"|table)\)((?:(?!db\.from\()[\s\S])*)/g)];
check("every read names the account, because the cron holds the server's own client", reads.length >= 9 && reads.every((m) => m[2].includes('.eq("user_id", userId)')), reads.filter((m) => !m[2].includes('.eq("user_id", userId)')).map((m) => m[0].slice(0, 80)));
check("a table that does not answer leaves its line out, and the rest goes", [...collect.matchAll(/^ {4}(?:day === 0 \? |date\.endsWith\("-01"\) \? )?safe\("/gm)].length === 12 && !/^ {4}(?!day === 0|date\.endsWith|safe\(|return|try|const|if|\}|logApi|\/\/)\S.*await db\.from/m.test(collect));
check("an idea on three of the eight mornings", N.IDEA_DAYS.join() === "7,3,1" && /next && IDEA_DAYS\.includes\(next\.inDays\)/.test(collect));
const claim = send.indexOf('.update({ last_day: local.date })');
check("the day is taken before the note is made, in one statement that only one run wins", claim > 0 && /\.update\(\{ last_day: local\.date \}\)\.eq\("user_id", userId\)\.or\(`last_day\.is\.null,last_day\.neq\.\$\{local\.date\}`\)\.select\("user_id"\)/.test(send) && claim < send.indexOf("await makeNote(admin") && /if \(!mine\?\.length\) return "taken";/.test(send));
check("nothing is sent when there is nothing, or to a paused account or a closed switch", /if \(!lines\.length\) return "nothing";/.test(send) && /!\(await isFeatureOn\("morning", account\.user\)\) \|\| \(await isPaused\(admin, userId\)\)\) return "not_due";/.test(send) && send.indexOf("isPaused(admin") < claim);
check("Telegram only where it was asked for, in the chat that is theirs, and what is written in it is text", /if \(row\.telegram\) await toTelegram\(/.test(send) && /openChatId\(String\(data\.chat_id_encrypted\), userId\)/.test(send) && /safe\(l\.text\)/.test(send) && !/\$\{l\.text\}<|>\$\{l\.text\}/.test(send));
check("the run is the server's own, and a suspended account gets none", /const auth = checkCronAuth\(request\);/.test(cron) && /\.eq\("wanted", true\)\.not\("user_id", "in", suspendedIn\(suspended\)\)/.test(cron) && JSON.parse(readFileSync("vercel.json", "utf8")).crons.some((c) => c.path === "/api/cron/morning" && c.schedule === "*/15 * * * *"));
check("no model is asked and nothing is charged", [collect, send, cron, route].every((s) => !/runCompletion|reserveCredits|chargedStep|anthropic/i.test(s)));
check("the person turns it on, never we", /wanted boolean not null default false/.test(readFileSync("supabase/migrations/20270112000000_morning_notes.sql", "utf8")) && /const wish = data \?\? \{ wanted: false,/.test(route) && readdirSync("src/app/api").every((d) => d === "morning" || d === "cron" || (["evening", "week"].includes(d) && !/wanted/.test(readFileSync(`src/app/api/${d}/route.ts`, "utf8"))) || !existsSync(`src/app/api/${d}/route.ts`) || !/morning_notes/.test(readFileSync(`src/app/api/${d}/route.ts`, "utf8"))));
process.exit(end() > 0 ? 1 : 0);
