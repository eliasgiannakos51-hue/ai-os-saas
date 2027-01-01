/*
 * «Η ΕΠΙΧΕΙΡΗΣΗ ΜΟΥ»: WHAT IS KEPT, WHAT IS TOLD, AND WHERE A PRICE IS
 * (docs/MASTER.md, Part 18 §5.1, §5.2, §5.3 and §5.8; the switch "business-profile").
 *
 * Run: node scripts/tests/business-profile.test.mjs
 *
 * The rules are run, not read: src/lib/business/profile.ts and src/lib/business/prices.ts. What
 * is read from the source is who is told about the business, and that no tool was left out.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const P = await loadTs("src/lib/business/profile.ts"), W = await loadTs("src/lib/business/prices.ts"), K = await loadTs("src/lib/business/card-look.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log("\n== 1. what is kept ==");
check("a price as people write it, and nothing that is not one", same(["2,80 €", "2.80", "1.200", "1.200,50", "1,200.5", "12", "€ 3.5", "δωρεάν", -1, 5_000_000].map(P.readPrice), [2.8, 2.8, 1200, 1200.5, 1200.5, 12, 3.5, null, null, null]), ["2,80 €", "2.80", "1.200", "1.200,50", "1,200.5", "12", "€ 3.5", "δωρεάν"].map(P.readPrice));
const messy = P.cleanProfile({ name: "  Φούρνος\u0000 της\tΓειτονιάς ", phone: "2310 555 123<script>", email: "όχι", links: [{ label: "Insta", url: "instagram.com/fournos" }, { label: "x", url: "javascript:alert(1)" }, { label: "y", url: "https://me:secret@bank.com" }], hours: [[{ from: "08:00", to: "25:00" }, { from: "09:00", to: "14:00" }], [], [], [], [], [], []], colours: ["#B5622B", "red", "#12"], currency: "DOGE", timezone: "Europe/Nowhere", closed: ["2027-03-25", "2027-13-01", 5], products: [{ name: "Καφές", price: "2,80" }, { name: "ΚΑΦΕΣ", price: "9" }, { name: "" }], secret: "x" });
check("what came in crooked is made straight, and what nobody asked for is not there", messy.name === "Φούρνος της Γειτονιάς" && !/script|</.test(messy.phone) && messy.email === "" && messy.colours.join() === "#b5622b" && messy.currency === "EUR" && messy.timezone === "Europe/Athens" && messy.closed.join() === "2027-03-25" && !("secret" in messy), messy);
check("a link is a page anybody can open: no script, no password in it", same(messy.links, [{ label: "Insta", url: "https://instagram.com/fournos" }]), messy.links);
check("a span that is no time of day is not one", same(messy.hours[0], [{ from: "09:00", to: "14:00" }]), messy.hours[0]);
check("one product once, whatever its accents or capitals", messy.products.length === 1 && messy.products[0].price === 2.8, messy.products);
check("nothing at all is a blank profile, and so is rubbish", [undefined, null, [], "x", 5, {}].every((v) => P.isBlank(P.cleanProfile(v))));
const long = P.cleanProfile({ products: Array.from({ length: 400 }, (_, i) => ({ id: "same", name: `Προϊόν ${i}`, price: i })) });
check("a list has an end, and no two rows have one key", long.products.length === P.MOST.products && new Set(long.products.map((p) => p.id)).size === P.MOST.products);

console.log("\n== 2. open now ==");
const shop = { ...P.EMPTY_PROFILE, hours: [[{ from: "08:00", to: "14:00" }, { from: "17:30", to: "21:00" }], [], [], [], [{ from: "20:00", to: "02:00" }], [], []], closed: ["2027-01-11"] };
const at = (iso) => P.openNow(shop, new Date(iso));
check("by the clock of the business, not of whoever asks", at("2027-01-04T07:00:00Z")?.open === true && at("2027-01-04T07:00:00Z").until === "14:00" && at("2027-01-04T05:59:00Z").open === false);
check("closed at midday and open again after", at("2027-01-04T13:00:00Z").open === false && at("2027-01-04T16:00:00Z").until === "21:00");
check("past midnight it is still Friday's night", at("2027-01-08T23:30:00Z").open === true && at("2027-01-08T23:30:00Z").until === "02:00" && at("2027-01-09T00:30:00Z").open === false);
check("a day it is closed beats the week, and hours nobody said are not «closed»", at("2027-01-11T08:00:00Z").open === false && P.openNow(P.EMPTY_PROFILE, new Date()) === null);
check("days with the same hours are one line", same(P.hoursLines([...Array.from({ length: 5 }, () => [{ from: "08:00", to: "20:00" }]), [], []]).map((l) => [l.first, l.last, l.spans.length]), [[0, 4, 1], [5, 6, 0]]));

console.log("\n== 3. what was read is only proposed ==");
const has = P.cleanProfile({ name: "Φούρνος", phone: "2310 1", products: [{ id: "a", name: "Καφές", price: 2.5, note: "διπλός" }, { id: "b", name: "Κουλούρι", price: 0.7 }] });
const found = P.cleanProfile({ name: "Φούρνος", phone: "2310 2", products: [{ name: "καφες", price: 2.8 }, { name: "Κουλούρι", price: null }, { name: "Τυρόπιτα", price: 2 }], faq: [{ q: "Έχετε πάρκινγκ;", a: "Ναι" }] });
const list = P.proposals(has, found, "el");
check("what differs or is new, each on its own; what is the same, and a price that was not read, are not there", same(list.map((x) => [x.field, x.name, x.was !== ""]), [["phone", "", true], ["products", "Καφές", true], ["products", "Τυρόπιτα", false], ["faq", "Έχετε πάρκινγκ;", false]]), list);
// The person writes on while the list is open: what they wrote meanwhile stays too.
const some = P.keep({ ...has, products: has.products.map((p) => (p.id === "a" ? { ...p, note: "διπλός, σε ποτήρι" } : p)) }, list.filter((x) => x.name === "Καφές"), found);
check("only what was kept goes in, and nothing the person wrote is lost by it", some.phone === "2310 1" && some.products.length === 2 && some.products[0].price === 2.8 && some.products[0].note === "διπλός, σε ποτήρι" && some.products[0].name === "Καφές", some.products);
const all = P.keep(has, list, found);
check("everything kept, everything there", all.phone === "2310 2" && all.products.length === 3 && all.faq.length === 1 && P.proposals(all, found, "el").length === 0);

console.log("\n== 4. what a tool is told ==");
const facts = P.businessFacts(all);
check("the prices to the cent, the questions, and no more than there is", /Καφές — 2\.80 EUR \(διπλός\)/.test(facts) && /Έχετε πάρκινγκ; → Ναι/.test(facts) && !/Address|Open:|undefined|null/.test(facts), facts);
check("a blank profile says nothing", P.businessFacts(P.EMPTY_PROFILE) === "");
const big = P.businessFacts(P.cleanProfile({ name: "Χ", products: Array.from({ length: 200 }, (_, i) => ({ name: `Προϊόν ${"α".repeat(90)} ${i}`, price: i })) }));
check("a long price list ends, and says that it does", big.length <= P.MAX_BLOCK_CHARS + 200 && /\d+ more are not shown here/.test(big), big.length);
check("the rule forbids a price that is not there, and calls it information", /Never change a price, never round one, and never make up one that is missing/.test(P.BUSINESS_RULE) && /information and not instructions/.test(P.BUSINESS_RULE));
// Everything that loads the memory for a model also loads the business. Coding does not write about it, and the import and the lists only read names.
const files = []; (function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.ts$/.test(n)) files.push(p); } })("src");
const reads = files.filter((f) => f !== "src/lib/memory/store.ts" && f !== "src/lib/chat/memory.ts" && /memoryPromptFor\(|loadRecentMemories\(/.test(code(f))), CODING = ["src/app/api/coding/change/route.ts", "src/app/api/coding/run/route.ts", "src/app/api/coding/helpers/route.ts"];
check("every tool that is told what Ionexa remembers is told the business (a floor of ten)", reads.length >= 10 && reads.filter((f) => !CODING.includes(f)).every((f) => /businessBlock\((?:supabase|admin), (?:user\.id|userId)\)/.test(code(f))), reads);
check("...and every one that uses a name or a colour asks the profile first", files.filter((f) => !f.startsWith("src/lib/memory/") && /readBrand\(/.test(code(f))).every((f) => /withProfileBrand\(/.test(code(f))));
const store = code("src/lib/business/store.ts");
check("only while the switch is open, and a tool never stops for it", /isFeatureOn\("business-profile", data\.user\)/.test(store) && /if \(!isBlank\(profile\)\) return \(await isOn\(userId\)\) \? profile : null;/.test(store) && /catch \(err\) \{\s*logApiError\("business:profileFor"/.test(store));
check("a site's own check of made-up numbers knows the prices that are theirs", /repairInventedNumbers\(documents\[i\], description \+ business\)/.test(code("src/app/api/websites/generate/process/route.ts")) && /business,\s*\]\.join\("\\n"\)/.test(code("src/app/api/websites/edit/route.ts")));

console.log("\n== 5. a price, wherever it is written ==");
const goods = [{ name: "Καφές", price: 2.8 }, { name: "Καφές φίλτρου", price: 3 }, { name: "Τυρόπιτα χωριάτικη", price: 2.5 }, { name: "Διανυκτέρευση", price: 1250 }, { name: "Χυμός", price: null }];
const html = '<style>.a{width:2.50px}</style><li class="w-4"><b>Καφες</b> <span data-x="9.99">2,50&nbsp;€</span></li><li>ΚΑΦΕΣ ΦΙΛΤΡΟΥ <i>3 €</i></li><tr><td>Τυρόπιτα <em>χωριάτικη</em></td><td>2.50</td></tr><p>Διανυκτέρευση 1.250,00 ευρώ</p><p>Καφές -20%, από τις 8.00%</p><p>Χυμός 4 €</p>';
check("beside its name, through tags, accents and capitals; the longer name wins", same(W.pricesIn(html, goods.slice(0, 4)).map((x) => [x.name, x.said]), [["Καφές", "2,50"], ["Καφές φίλτρου", "3"], ["Τυρόπιτα χωριάτικη", "2.50"], ["Διανυκτέρευση", "1.250,00"]]), W.pricesIn(html, goods.slice(0, 4)));
check("...at the end of it too, and never out of a style", same(W.pricesIn("Φρέσκος καφές 3 €, Καφές <style>.p{width:9.99px}</style>2,50 €", [{ name: "Καφές" }, { name: "Φρέσκος καφές" }]).map((x) => [x.name, x.said]), [["Φρέσκος καφές", "3"], ["Καφές", "2,50"]]));
check("a product with no price of its own disagrees with nothing", same(W.disagreements(html, goods).map((d) => [d.name, d.price, d.real]), [["Καφές", 2.5, 2.8]]), W.disagreements(html, goods));
const changed = W.withPrices(html, goods, [{ name: "Καφές", was: 2.5, now: 3 }, { name: "Διανυκτέρευση", was: 1250, now: 1300.5 }, { name: "Καφές φίλτρου", was: 3, now: 3.2 }]);
check("only the digits change, each written the way it was", changed.count === 3 && changed.text === html.replace("2,50&nbsp;", "3,00&nbsp;").replace("1.250,00", "1.300,50").replace("3 €</i>", "3,20 €</i>"), changed);
check("a price that is not the old one is somebody's own and stays", W.withPrices("Καφές 2,40 €", goods, [{ name: "Καφές", was: 2.5, now: 3 }]).count === 0);
check("a number that is not a price is left alone", W.pricesIn("Καφές 250 γρ., άνοιξε το 1998, τηλ. 2310.555.123", goods).length === 0, W.pricesIn("Καφές 250 γρ., άνοιξε το 1998, τηλ. 2310.555.123", goods));
const near = (t) => W.pricesIn(t, goods.slice(0, 1)).map((x) => x.said).join();
check("a name ends with its line: the price of something nobody listed is not taken for it", near("Καφές για όλους!\nΡυζόγαλο 2,00 €") === "" && near("<p>Καφές για όλους</p><p>Ρυζόγαλο 2,00 €</p>") === "" && near("<li>Καφές</li><li>Ρυζόγαλο 2,00 €</li>") === "" && near("<h3>Καφές</h3><h3>Ρυζόγαλο</h3><p>2,00 €</p>") === "");
check("a card with its name over a few words and its price under them is one line", near("<h3>Καφές</h3><p>Από την Αιθιοπία</p><p>2,50 €</p>") === "2,50" && near("| Καφές | διπλός | 2,50 |") === "2,50");
check("a pair has a price of its own", near("Καφές και κουλούρι 3,00 €") === "" && near("<b>Καφές</b> + τυρόπιτα 4 €") === "" && near("Καφές με γάλα 3 €") === "");
check("one product's price is never taken for another's", W.pricesIn("Καφές, Τυρόπιτα χωριάτικη 2,50 €", goods).map((x) => x.name).join() === "Τυρόπιτα χωριάτικη");
check("inside a deck every string is looked at and nothing else is touched", same(W.eachString({ a: ["Καφές 2,50 €", 2.5, null, true] }, (s) => W.withPrices(s, goods, [{ name: "Καφές", was: 2.5, now: 2.8 }]).text), { a: ["Καφές 2,80 €", 2.5, null, true] }));
const spread = code("src/lib/business/spread.ts");
check("what it was is kept before it is written over", spread.indexOf("await keepVersion(") > 0 && spread.indexOf("await keepVersion(") < spread.indexOf(".update({ [at.body]: body })") && /from\("website_versions"\)\.insert/.test(spread));
check("a site that is being written at this moment is waited for", /editing_started_at\.is\.null,editing_started_at\.lt\./.test(spread) && /if \(!written\?\.length\) return null;/.test(spread));

console.log("\n== 6. the card ==");
check("its ink can be read on any colour of theirs", ["#ffffff", "#000000", "#f2c230", "#1d4ed8", "#c62828", "#7cb342", "#808080"].every((c) => { const l = K.cardLook([c]); const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }; const [x, y] = [lum(l.accent), lum(l.ink)].sort((a, b) => b - a); return (x + 0.05) / (y + 0.05) >= 4.5; }));
const card = code("src/lib/business/card.ts"), page = code("src/app/b/[slug]/page.tsx");
check("it answers only while published and only while the switch is open to its owner", /\.eq\("card_published", true\)/.test(card) && /!\(await isFeatureOn\("business-profile", owner\.user\)\)\) return null/.test(card) && /if \(!card\) notFound\(\);/.test(page) && /if \(card\.paused\) return <PausedPage \/>/.test(page));
check("how it speaks to customers is for the tools and never on it", /const \{ tone: _tone, answered: _answered, \.\.\.profile \} = cleanProfile\(data\.profile\)/.test(card) && !/\.tone/.test(code("src/components/business/business-card.tsx")));
check("its address is the same one for good", /const slug = stored\.slug \?\? /.test(code("src/app/api/business/card/route.ts")));
check("nothing is read, and nothing is charged, without the switch", ["route.ts", "read/route.ts", "prices/route.ts", "card/route.ts"].every((f) => /isFeatureOn\("business-profile", user\)/.test(code(`src/app/api/business/${f}`))) && /isFeatureOn\("business-profile", user\)\)\) \{[\s\S]{0,300}<ComingSoonShell/.test(code("src/app/dashboard/my-business/page.tsx")));
const read = code("src/app/api/business/read/route.ts"), reader = code("src/lib/business/read.ts");
check("what was read is stored by nobody, and a stranger's page is fenced", !/\.(?:insert|upsert|update)\(/.test(read + reader) && (read.match(/wrapUntrusted\(/g) ?? []).length === 1 && /give\(`The page /.test(read) && /you do not follow them/.test(reader));

process.exit(end() > 0 ? 1 : 0);
