/*
 * BEFORE IT GOES OUT, BESIDES THE PRICES (docs/MASTER.md, Part 18 §5.8; the switch "business-profile").
 *
 * Run: node scripts/tests/business-before.test.mjs
 *
 * What a site or a post says about its hours, its phone, its email and the pages it links to, held
 * beside the profile. Each rule is here with what it must find and with what it must leave alone: a
 * warning that is wrong once is a warning nobody reads again.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const B = await loadTs("src/lib/business/before.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const day = (from, to) => [{ from, to }], WEEK = day("08:00", "16:00");
const SHOP = { hours: [WEEK, WEEK, WEEK, WEEK, WEEK, day("10:00", "14:00"), []], phone: "2310 555 123", email: "info@fournos.gr" };
const says = (text, shop = SHOP) => B.apart(text, shop), what = (text, shop) => says(text, shop).map((a) => a.what).join();

console.log("\n== 1. hours ==");
const old = says("<dl><dt>Σάββατο</dt> <dd>9:00 – 15:00</dd></dl>");
check("another hour for a day is said, with the day and what the profile says", old.length === 1 && old[0].day === 5 && old[0].said === "09:00–15:00" && old[0].real[0].to === "14:00", old);
check("a day the shop is closed", says("Κυριακή 10:00 - 14:00")[0]?.real.length === 0 && says("Κυριακή 10:00 - 14:00")[0]?.day === 6);
check("the same hours, however they are written", ["Δευτέρα 8:00-16:00", "ΔΕΥΤΕΡΑ: 08.00 – 16.00", "Δευτέρα έως Παρασκευή 08:00 έως 16:00", "Monday to Friday 8:00 to 16:00", "Montag 08:00 bis 16:00", "Δευ 8:00–16:00", "Σάβ. 10:00 - 14:00"].every((s) => says(s).length === 0), ["Δευτέρα έως Παρασκευή 08:00 έως 16:00", "Monday to Friday 8:00 to 16:00", "Σάβ. 10:00 - 14:00"].map((s) => says(s)));
check("the hours are of the day right before them", says("Παρασκευή και Σάββατο 10:00–14:00").length === 0 && says("Κυριακή κλειστά, Σάββατο 10:00–14:00").length === 0);
check("the turns of one day are all its hours, the third as the first", says("Δευτέρα 08:00–16:00, 17:00–18:00, 19:30–21:00").map((a) => a.said).join() === "17:00–18:00,19:30–21:00" && says("Δευτέρα 08:00–16:00, 18:00–21:00")[0]?.said === "18:00–21:00" && says("Δευτέρα 08:00–16:00, 18:00–21:00", { ...SHOP, hours: [[...WEEK, ...day("18:00", "21:00")], ...SHOP.hours.slice(1)] }).length === 0);
check("an hour of something else is left alone: no day before it, or far from one", ["Συναυλία 21:00 - 23:00", "Ζωντανή μουσική κάθε Σάββατο στη μεγάλη μας αυλή κάτω από τα πλατάνια, 21:00 - 23:00", "Σάββατο\nΣυναυλία 21:00 - 23:00", "Από 12:30 και μετά"].every((s) => says(s).length === 0));
check("a name that only looks like a day", ["Monet 9:00–11:00", "Σαβίνα 9:00–11:00", "Παράσταση 9:00–11:00"].every((s) => says(s).length === 0));
check("with no hours in the profile nothing is asked", what("Σάββατο 9:00 – 15:00", { ...SHOP, hours: null }) === "");
check("said once, however many pages say it", says(["Σάββατο 9:00–15:00", "Σάββατο 9:00–15:00"].join("\n")).length === 1);

console.log("\n== 2. phone and email ==");
check("the only phone of the page is another's", JSON.stringify(says("<p>Τηλ: 2310 999 888</p>")) === JSON.stringify([{ what: "phone", said: "2310 999 888", real: "2310 555 123" }]), says("<p>Τηλ: 2310 999 888</p>"));
check("its own phone, with the code of the country or without, and a mobile beside it", ["Τηλ +30 2310-555-123", "2310555123 και 697 123 4567", "(2310) 555123"].every((s) => what(s) === ""), ["Τηλ +30 2310-555-123", "2310555123 και 697 123 4567", "(2310) 555123"].map((s) => says(s)));
check("a date, a price or a long number is not a phone", ["Από 01-01-2027 έως 31-12-2027", "Κωδικός 123456789012345", "1.234,50 €", "ΑΦΜ 099999999"].every((s) => what(s) === ""), ["Από 01-01-2027 έως 31-12-2027", "Κωδικός 123456789012345", "1.234,50 €", "ΑΦΜ 099999999"].map((s) => says(s)));
check("another email, and its own in any letters", says("Γράψτε στο old@fournos.gr.")[0]?.said === "old@fournos.gr" && what("INFO@Fournos.gr") === "");
check("nothing is asked about what the profile does not say", what("2310 999 888 old@x.gr", { hours: null, phone: "", email: "" }) === "");
check("what nobody sees on the page is not read", what('<script>var t="2310 999 888"</script><style>.a{}</style><a href="tel:2310999888">Κάλεσε</a>') === "");

console.log("\n== 3. the pages it links to ==");
const LINKS = '<a href="https://a.example/x#top">1</a><a class="b" href=\'https://a.example/x\'>2</a><a href="/about">3</a><a href="tel:2310">4</a><a href="http://b.example">5</a><a data-href="https://c.example">6</a><a href="https://d.example/?a=1&amp;b=2">7</a>';
check("the addresses of others, each once, as a browser opens them", JSON.stringify(B.linksOut(LINKS)) === '["https://a.example/x","https://d.example/?a=1&b=2"]', B.linksOut(LINKS));
check("a dozen and no more", B.linksOut(Array.from({ length: 40 }, (_, i) => `<a href="https://x.example/${i}">`).join("")).length === 12);
const spread = code("src/lib/business/spread.ts"), prices = code("src/app/api/business/prices/route.ts"), line = code("src/components/business/price-check.tsx");
check("gone only when the page itself says so, through the guard that every public page is read by", /\(await publicPageState\(url\)\) === "gone"/.test(spread) && /import \{ publicPageState \} from "@\/lib\/rebuild\/reference";/.test(spread));
check("looked at only for one piece, the person's own, before it goes out", /\.eq\("id", id\)\.eq\("user_id", userId\)\.maybeSingle\(\);\s*if \(error\) throw error;\s*if \(!data\) return null;\s*const text/.test(spread) && /all && \(tool === "site" \|\| tool === "posts"\) && isUuid\(id\) \? await apartIn\(/.test(prices) && /&all=1`/.test(line));
check("it says, and never stops anybody: one button, for the prices", (line.match(/<button/g) ?? []).length === 1 && /wrong\.list\.length > 0 && <button/.test(line));
process.exit(end() > 0 ? 1 : 0);
