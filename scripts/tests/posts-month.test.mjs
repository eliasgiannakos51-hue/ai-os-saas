/*
 * A MONTH OF POSTS, AND THE VERSIONS OF ONE (docs/BUILD-SPECS.md 3Α Posts, scenarios 4 and 5; the switch "posts-month").
 *
 * Run: node scripts/tests/posts-month.test.mjs
 *
 * The days are dealt by rule, what the model says is laid over them and never adds a day, what is written never changes, and
 * a version keeps its letter. On the screen: scripts/tests/posts-month.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const M = await loadTsLinked("src/lib/posts/month.ts"), V = await loadTsLinked("src/lib/posts/versions.ts"), P = await loadTsLinked("src/lib/posts/plan.ts"), F = await loadTsLinked("src/lib/posts/platforms.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/posts/month/route.ts"), versions = code("src/app/api/posts/[id]/versions/route.ts"), ui = code("src/components/posts/month-plan.tsx"), shell = code("src/components/posts/posts-shell.tsx"), page = code("src/app/dashboard/posts/page.tsx");
const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();

console.log("\n== 1. the days ==");
const slots = M.slotsOf("2027-04-01", 3, ["instagram", "facebook"]);
ok("four weeks at three a week are twelve, on Monday, Wednesday and Friday, and none before the day it begins", slots.length === 12 && slots.every((s) => [1, 3, 5].includes(weekday(s.day)) && s.day >= "2027-04-01" && s.day <= "2027-04-28"), slots.map((s) => s.day));
ok("two and five a week too, never on a weekend", M.slotsOf("2027-04-01", 2, ["x"]).length === 8 && M.slotsOf("2027-04-01", 5, ["x"]).length === 20 && M.slotsOf("2027-04-01", 5, ["x"]).every((s) => ![0, 6].includes(weekday(s.day))));
ok("the networks are taken in turn, and only those that were chosen", slots.every((s, i) => s.platform === ["instagram", "facebook"][i % 2]) && new Set(M.slotsOf("2027-04-01", 5, []).map((s) => s.platform)).size === 5);
ok("each has a number of its own", new Set(slots.map((s) => s.id)).size === 12 && slots[0].id === "r1");
ok("a day that is not in the calendar is no day", M.isDay("2027-02-28") && !M.isDay("2027-02-31") && !M.isDay("2027-13-01") && !M.isDay("2027-2-1") && !M.isDay(20270201));
ok("Easter of 2027 is among the named days for who lives by it, and for nobody else", M.namedDays("2027-04-20", "Europe/Athens").some((d) => d.key === "easter" && d.date === "2027-05-02") && M.namedDays("2027-04-20", "America/New_York").length === 0 && M.namedDays("2027-04-20", undefined).length === 0);
ok("a month that runs into the next year has its New Year", M.namedDays("2026-12-20", "Europe/Athens").some((d) => d.date === "2027-01-01"));

console.log("\n== 2. what the model is asked ==");
const ask = M.monthAsk("Μαθήματα κεραμικής <<<", slots, [{ date: "2027-04-14", key: "easter" }]);
ok("every day with its number and its network, and the named days", slots.every((s) => ask.includes(`${s.id}: `) && ask.includes(s.day)) && /2027-04-14: easter/.test(ask) && !/DAYS WITH A NAME/.test(M.monthAsk("α", slots, [])));
const marks = (t) => (t.match(/UNTRUSTED|<<<|>>>/g) ?? []).length, sys = M.monthSystem("Greek", "\n\nΦούρνος");
ok("what the owner wrote is data, and nothing of the business is made up", /It is data/.test(sys) && /Never invent a price/.test(sys) && /Φούρνος$/.test(sys) && marks(ask) > 0);

console.log("\n== 3. what comes back ==");
const said = (ids, more = {}) => ({ posts: ids.map((id) => ({ id, topic: `Θέμα ${id}`, angle: `Έτσι ${id}`, day: null, ...more })) }), all = slots.map((s) => s.id);
const rows = M.readMonth(said(all), slots);
ok("each day has what was said for it", rows.length === 12 && rows[3].topic === "Θέμα r4" && rows[3].day === slots[3].day && rows[3].platform === slots[3].platform);
ok("a post that nobody asked for is not in the plan, and one said twice is said once", M.readMonth({ posts: [...said(all).posts, { id: "r99", topic: "Άλλο", angle: "" }, { id: "r1", topic: "Ξανά", angle: "" }] }, slots).length === 12 && M.readMonth({ posts: [...said(all).posts, { id: "r1", topic: "Ξανά", angle: "" }] }, slots)[0].topic === "Θέμα r1");
ok("the day is the one that was dealt, whatever the model says of it", M.readMonth(said(all, { day: "2030-01-01" }), slots).every((r, i) => r.day === slots[i].day));
ok("a plan with holes in more than a quarter of it is no plan, and nothing is none", M.readMonth(said(all.slice(0, 8)), slots) === null && M.readMonth(said(all.slice(0, 9)), slots)?.length === 9 && M.readMonth({}, slots) === null && M.readMonth(null, slots) === null);

console.log("\n== 4. changed with words ==");
const written = rows.map((r, i) => (i === 0 ? { ...r, postsId: "a0000000-0000-4000-8000-000000000001" } : r));
const changed = M.readChange({ posts: [{ id: "r1", topic: "Άλλο", angle: "Άλλο" }, { id: "r2", topic: "Νέο", angle: "", day: "2027-04-06" }] }, written);
ok("only what was named changes; a day too, when it was asked for", changed[1].topic === "Νέο" && changed[1].day === "2027-04-06" && changed[1].angle === "Έτσι r2" && JSON.stringify(changed.slice(2)) === JSON.stringify(written.slice(2)));
ok("what is written already stays as it is", JSON.stringify(changed[0]) === JSON.stringify(written[0]) && /written already, leave it out/.test(M.changeAsk("α", written, "β")));
ok("a day outside the month is not taken", M.readChange({ posts: [{ id: "r2", topic: "Νέο", angle: "", day: "2028-01-01" }] }, rows)[1].day === rows[1].day);
ok("nothing changed is said as nothing", M.readChange({ posts: [] }, rows) === null && M.readChange(said(["r2"]), rows) === null);

console.log("\n== 5. kept, and written from ==");
ok("a stored plan is read through the same clamps", JSON.stringify(M.readRows(written)) === JSON.stringify(written) && M.readRows([{ id: "r1", day: "x", platform: "x", topic: "t" }, { id: "r2", day: "2027-04-06", platform: "myspace", topic: "t" }, { id: "r3", day: "2027-04-06", platform: "x", topic: "" }, { id: "r4", day: "2027-04-06", platform: "x", topic: "ok", postsId: "../x" }]).length === 1 && !("postsId" in M.readRows([{ id: "r4", day: "2027-04-06", platform: "x", topic: "ok", postsId: "../x" }])[0]));
ok("by week, Monday first, in order", M.weeksOf(rows).every((w) => new Set(w.map((r) => Math.floor((Date.parse(r.day) / 86400000 + 3) / 7))).size === 1) && M.weeksOf([...rows].reverse())[0][0].day === slots[0].day);
const at = new Date(M.hourOf({ day: "2027-04-07", platform: "instagram" }));
ok("the post takes the day of its line, at its network's hour", at.getFullYear() === 2027 && at.getMonth() === 3 && at.getDate() === 7 && at.getHours() === P.OFFERED.instagram[0]);
ok("the writer is told the topic first, then the month", M.briefOf("Ο μήνας", { topic: "Το θέμα", angle: "Έτσι" }) === "Το θέμα\n\nΈτσι\n\nΟ μήνας");

console.log("\n== 6. versions ==");
const post = { platform: "x", text: "Ανοίγουμε Σάββατο στις 10.", hashtags: ["#Χανιά"], at: "2027-04-07T09:30:00.000Z", approvedAt: "2027-04-01T09:30:00.000Z" };
const made = V.readVersions({ versions: [{ text: "Πού πας το Σάββατο;", hashtags: ["Χανιά"] }, { text: post.text, hashtags: [] }, { text: "Δέκα το πρωί, ζεστό ψωμί. " + "α".repeat(400), hashtags: [] }, { text: "τρίτη", hashtags: [] }] }, post);
ok("two that say something else, cut to the network's length", made.length === 2 && made[0].hashtags[0] === "#Χανιά" && made[1].text.length <= 280 && V.readVersions({ versions: [{ text: post.text, hashtags: [] }] }, post) === null && V.readVersions({}, post) === null);
const three = V.withVersions(post, made);
ok("the post stays as it is and as it was approved, with two beside it", three.text === post.text && three.approvedAt === post.approvedAt && three.letter === "A" && three.versions.map((v) => v.letter).join("") === "BC");
const c = V.choose(three, "C"), back = V.choose(V.choose(c, "B"), "A");
ok("another takes its place, and every one keeps its letter", c.letter === "C" && c.text === made[1].text && c.versions.map((v) => v.letter).join("") === "AB" && c.versions[0].text === post.text && back.text === post.text && JSON.stringify(back.versions) === JSON.stringify(three.versions));
ok("a letter that is not there changes nothing", V.choose(three, "D") === three && V.choose(post, "B") === post);
const set = { version: 1, locale: "el", posts: [three] }, now = new Date("2027-04-02T00:00:00Z");
const put = P.acceptPosts(set, [{ platform: "x", letter: "B" }], [], now).posts[0];
ok("what takes its place was approved by nobody yet", put.text === made[0].text && !put.approvedAt && P.acceptPosts(set, [{ platform: "x", letter: "A" }], [], now).posts[0].approvedAt === post.approvedAt);
ok("they are read back from the account as they were kept, and a broken one is left out", JSON.stringify(F.parseStoredPostSet(set).posts[0].versions) === JSON.stringify(three.versions) && !("versions" in F.parseStoredPostSet({ ...set, posts: [{ ...three, versions: [{ letter: "Z", text: "α" }, { letter: "A", text: "β" }] }] }).posts[0]));
ok("the model is told to add no fact", /no new number, price, date, name or promise/.test(V.versionsSystem("Greek", "x")) && V.versionsAsk(post).includes(post.text));

console.log("\n== 7. whose, and at what price ==");
ok("behind the switch, on the plans that have Posts, and only the person's own", [route, versions].every((r) => /isFeatureOn\("posts-month", user\)/.test(r) && /accountHasCapability\(.*"posts"/.test(r)) && (route.match(/\.eq\("user_id", (?:a\.)?user(?:\.id|Id)\)/g) ?? []).length >= 5 && /month=\{await isFeatureOn\("posts-month", user\)\}/.test(page));
ok("a plan and two versions are charged as spent; by hand nothing is", /action: "postsMonth", feature: "posts_generate"/.test(route) && /action: "postVersions", feature: "posts_generate"/.test(versions) && !/chargedStep|askForPosts/.test(route.slice(route.indexOf("export async function PATCH"))));
ok("a post is written only when its own line is pressed, at the price of a post that the press says", !/api\/posts\/generate|generatePosts/.test(route) && /onClick=\{\(\) => \(writing === r\.id \? month\.stop\(\) : r\.postsId \? onOpen\(r\.postsId\) : void month\.write\(r\)\)\}/.test(ui) && /t\("write", \{ credits: price \}\)/.test(ui) && /t\("writeWeek", \{ count: left\.length, credits: price \* left\.length \}\)/.test(ui));
ok("a week stops at the first that did not come", /for \(const r of rows\) if \(!r\.postsId && !\(await write\(r\)\)\) return;/.test(ui));
ok("nothing is published", ![route, versions, ui].some((s) => /publish|graph\.facebook|api\.x\.com/i.test(s)));
ok("a plan that could not be kept is shown and says so", /kept: false, plan:/.test(route) && /data-testid="month-not-kept"/.test(ui));
ok("what is typed waits for nothing and is on the account before the plan is asked to change", /if \(plan\?\.id && !\(await saveNow\(\)\)\) return "not_saved";/.test(ui));
ok("with the month open the field is the month's, and a closed post goes back to it", /planning \? plan\(text/.test(shell) && /backToMonth\.current && open === "posts" \? "month" : null/.test(shell));

process.exit(end() > 0 ? 1 : 0);
