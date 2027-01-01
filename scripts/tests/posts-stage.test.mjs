/*
 * THE PLAN OF THE POSTS (src/lib/posts/plan.ts): hours, approval, the calendar.
 *
 * Run: node scripts/tests/posts-stage.test.mjs
 *
 * The rule that matters most is the owner's: a post goes nowhere unless it was
 * approved as it reads now, for the hour it has now. What the screen does with
 * it is scripts/tests/posts-stage.prodtest.mjs.
 */
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const P = await loadTs("src/lib/posts/plan.ts");
const { ok, end } = tally();
const now = new Date("2027-01-04T10:00:00Z");
const post = (platform, text, more = {}) => ({ platform, text, hashtags: ["#φούρνος"], at: "2027-01-05T10:00:00.000Z", ...more });
const set = { version: 1, locale: "el", posts: [post("linkedin", "Ένα"), post("x", "Δύο", { at: "2027-01-05T08:00:00.000Z" }), post("instagram", "Τρία", { approvedAt: "2027-01-04T09:00:00.000Z" })] };
const of = (s, platform) => (s.posts ?? s).find((p) => p.platform === platform);

console.log("\n== hours ==");
const offered = P.withOfferedTimes([{ platform: "linkedin", text: "α", hashtags: [] }, post("x", "β")], new Date(2027, 0, 4, 23, 50));
ok("one without an hour is offered tomorrow's, one with keeps it", new Date(offered[0].at).getDate() === 5 && new Date(offered[0].at).getHours() === 9 && offered[1].at === "2027-01-05T10:00:00.000Z");
const swapped = P.swapTimes([post("linkedin", "α", { at: "2027-01-05T08:00:00.000Z", approvedAt: "x" }), post("x", "β", { at: "2027-01-06T08:00:00.000Z" }), post("threads", "γ", { approvedAt: "x" })], "linkedin", "x");
ok("two change places: the hours swap, the words stay", of(swapped, "linkedin").at.startsWith("2027-01-06") && of(swapped, "x").at.startsWith("2027-01-05") && of(swapped, "linkedin").text === "α");
ok("...and both must be approved again, the third need not", !of(swapped, "linkedin").approvedAt && of(swapped, "threads").approvedAt === "x");
ok("they stand in the order they go out", P.byTime(set.posts).map((p) => p.platform)[0] === "x");

console.log("\n== what was typed ==");
ok("a last line of hashtags is the hashtags", JSON.stringify(P.readTyped("instagram", "Ψωμί ζεστό\n\n#φούρνος #ψωμί #φούρνος")) === JSON.stringify({ text: "Ψωμί ζεστό", hashtags: ["#φούρνος", "#ψωμί"] }));
ok("a last line with a word in it is text", P.readTyped("linkedin", "Έλα\nστο #1 κατάστημα").hashtags.length === 0 && P.readTyped("linkedin", "Έλα\nστο #1 κατάστημα").text.endsWith("κατάστημα"));
const long = P.readTyped("x", `${"λέξη ".repeat(120)}\n#φούρνος`);
ok("X: words and hashtags together stay within its 280", [...`${long.text}\n\n${long.hashtags.join(" ")}`].length <= 280, [...long.text].length);

console.log("\n== approval ==");
const save = (raw, approve = [], back = []) => P.acceptPosts(set, raw, approve, now, back);
ok("approved for an hour still to come", of(save([], ["linkedin"]), "linkedin").approvedAt === now.toISOString());
ok("an hour that has passed cannot be approved", !of(save([{ platform: "linkedin", at: "2027-01-04T09:59:00Z" }], ["linkedin"]), "linkedin").approvedAt);
ok("one word changed takes the approval away", !of(save([{ platform: "instagram", typed: "Τρία!\n\n#φούρνος" }]), "instagram").approvedAt);
ok("another hour takes it away", !of(save([{ platform: "instagram", at: "2027-01-07T10:00:00Z" }]), "instagram").approvedAt);
ok("the same words and hour keep it", of(save([{ platform: "instagram", typed: "Τρία\n\n#φούρνος", at: "2027-01-05T10:00:00Z" }]), "instagram").approvedAt === "2027-01-04T09:00:00.000Z");
ok("taken back, it is back", !of(save([], [], ["instagram"]), "instagram").approvedAt);
ok("the page cannot say «approved» for itself, nor bring another network", !of(save([{ platform: "linkedin", approvedAt: "2027-01-01", reminderId: "z" }]), "linkedin").approvedAt && !of(save([{ platform: "linkedin", reminderId: "z" }]), "linkedin").reminderId && save([{ platform: "facebook", typed: "α" }]).posts.length === 3);
ok("a post emptied of its words keeps the ones it had", of(save([{ platform: "linkedin", typed: "  \n " }]), "linkedin").text === "Ένα");

console.log("\n== the calendar ==");
const approved = [post("linkedin", "Γραμμή, με κόμμα; και\nδεύτερη ".repeat(6), { approvedAt: "x" }), post("x", "Δεν εγκρίθηκε")];
const ics = P.postsCalendar("abc", approved, { title: (p) => `Δημοσίευση: ${p}`, link: "https://ionexa.ai/dashboard/posts", now });
ok("only what was approved is in it, at its own hour", (ics.match(/BEGIN:VEVENT/g) ?? []).length === 1 && ics.includes("DTSTART:20270105T100000Z") && !ics.includes("Δεν εγκρίθηκε"));
ok("no line over seventy-five bytes, every line ended as the standard ends it", ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75) && !/[^\r]\n/.test(ics));
const unfolded = ics.replace(/\r\n /g, "");
ok("unfolded, the words are whole, with commas and lines escaped", unfolded.includes("Γραμμή\\, με κόμμα\\; και\\nδεύτερη"));
ok("the addresses that take words have them, the others do not pretend", P.writeAddress("x", "α β&γ").endsWith("text=%CE%B1%20%CE%B2%26%CE%B3") && !P.writeAddress("instagram", "α").includes("?"));
process.exit(end() > 0 ? 1 : 0);
