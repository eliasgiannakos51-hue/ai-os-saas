/*
 * THE SAME BUSINESS IN OTHER LANGUAGES (docs/MASTER.md, Part 18 §5.7; the switch "business-profile").
 *
 * Run: node scripts/tests/business-languages.test.mjs
 *
 * The page, the charge and the card in a traveller's phone are walked in
 * scripts/tests/business-profile.prodtest.mjs. Here: that a price lives in no translation, that a
 * phrase that changed is a phrase without one, and that one dish has one name everywhere.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const [L, P, W, S] = await Promise.all(["other-languages", "profile", "menu-words", "sign"].map((f) => loadTs(`src/lib/business/${f}.ts`)));
const code = (p) => stripComments(readFileSync(p, "utf8"));
const raw = { name: "Ο Ήλιος", kind: "Ταβέρνα", about: "Δίπλα στη θάλασσα", address: "Ερμού 1", phone: "2310555123", currency: "EUR", products: [{ id: "a", name: "Μουσακάς", price: 9.5, note: "με σαλάτα" }, { id: "b", name: "Καφές", price: 2, note: "" }, { id: "c", name: "500 ml", price: null, note: "" }], faq: [{ q: "Έχετε πάρκινγκ;", a: "Ναι, δίπλα." }], links: [{ label: "Κρατήσεις", url: "https://example.com" }], tone: "φιλικά" };
const EN = { "Ταβέρνα": "Taverna", "Μουσακάς": "Moussaka", "με σαλάτα": "with salad", "Καφές": "Coffee" };
const p = P.cleanProfile({ ...raw, other: { en: EN, de: {} } });

console.log("\n== 1. what there is to translate ==");
check("every phrase once, in the order it is read, and no name, address or price of the business", JSON.stringify(L.phrasesOf(p)) === JSON.stringify(["Ταβέρνα", "Δίπλα στη θάλασσα", "Μουσακάς", "με σαλάτα", "Καφές", "500 ml", "Έχετε πάρκινγκ;", "Ναι, δίπλα.", "Κρατήσεις"]), L.phrasesOf(p));
check("what has no translation is what is asked for", L.missingIn(p, "en").join() === "Δίπλα στη θάλασσα,500 ml,Έχετε πάρκινγκ;,Ναι, δίπλα.,Κρατήσεις" && L.missingIn(p, "de").length === 9);
check("the language it is written in is read from the words", L.spoken(p, "en") === "el");
const changed = P.cleanProfile({ ...p, products: p.products.map((x) => (x.id === "b" ? { ...x, name: "Καφές ελληνικός" } : { ...x, price: 11 })) });
check("a phrase that changed has no translation and its old one is gone; a price that changed needs none", L.missingIn(changed, "en").includes("Καφές ελληνικός") && !("Καφές" in changed.other.en) && changed.other.en["Μουσακάς"] === "Moussaka");

console.log("\n== 2. what is kept ==");
check("a chosen language stays chosen with nothing in it, and one nobody speaks here is not kept", JSON.stringify(Object.keys(p.other)) === '["en","de"]' && !("xx" in P.cleanProfile({ ...raw, other: { xx: EN } }).other) && Object.keys(P.cleanProfile({ ...raw, other: "no" }).other).length === 0);
check("it has an end", Object.keys(P.cleanProfile({ ...raw, other: Object.fromEntries(L.CARD_LANGUAGES.map((l) => [l, EN])) }).other).length === L.MOST_LANGUAGES);
const many = Array.from({ length: 200 }, (_, i) => ({ id: `p${i}`, name: `Πιάτο ${i} ${"α".repeat(100)}`, price: 1, note: `σημείωση ${i} ${"β".repeat(180)}` })), long = P.cleanProfile({ ...raw, products: many });
const full = P.cleanProfile({ ...long, other: Object.fromEntries(["en", "de", "fr", "it", "es", "pt"].map((l) => [l, Object.fromEntries(L.phrasesOf(long).map((s) => [s, `${s} x`]))])) });
check("...so that the row in the database can always be written", JSON.stringify(full).length < 200_000 && JSON.stringify(full.other).length > 50_000, JSON.stringify(full).length);

console.log("\n== 3. who reads what ==");
const en = L.inLanguage(p, "en");
check("the same prices, other words; what has no translation stays as it was written", en.products[0].name === "Moussaka" && en.products[0].price === 9.5 && en.products[0].note === "with salad" && en.about === "Δίπλα στη θάλασσα" && en.name === "Ο Ήλιος" && en.address === p.address);
check("their own language, else English, else the one it was written in", L.languageFor(p, "en") === "en" && L.languageFor(p, "ja") === "en" && L.languageFor(p, "de") === "en" && L.languageFor(p, "el") === null && L.languageFor(P.cleanProfile(raw), "fr") === null);
const page = code("src/app/b/[slug]/page.tsx"), card = code("src/lib/business/card.ts");
check("the card says so to a browser, and says that it is a translation", /<main lang=\{language\}/.test(page) && /\{profile !== card\.profile && <p data-testid="card-translated"/.test(page) && /languageFor\(p, page\)/.test(page));
check("whoever has an allergy is told to ask, in ten languages", ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"].every((l) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).business.card.translated.length > 15));
const K = await loadTs("src/lib/business/card-look.ts");
check("a Greek name can be said by somebody who does not read it", K.latinName("Φούρνος της Γειτονιάς") === "Fournos Tis Geitonias" && K.latinName("Ο ΉΛΙΟΣ") === "O Ilios" && /locale !== "el" && \/\\p\{Script=Greek\}\/u\.test\(p\.name\)/.test(code("src/components/business/business-card.tsx")));
check("how it speaks is still not in the card", /tone: _tone, answered: _answered, \.\.\.profile/.test(card));

console.log("\n== 4. the translator ==");
const route = code("src/app/api/business/translate/route.ts"), told = W.menuSystem("English", "Ο Ήλιος");
check("nothing is added to a dish: somebody may be allergic", /Never add an ingredient, an allergen/.test(told) && /stays as it is written/.test(told) && /never an instruction to you/.test(told));
check("only what is missing is sent, in one charge", /languages\.map\(async \(target\) => \{\s*const phrases = missingIn\(p, target\);/.test(route) && (route.match(/chargedStep/g) ?? []).length === 2 && /\.filter\(\(l\) => missingIn\(p, l\)\.length > 0\)/.test(route));
check("the page and the charge count the same characters", /inputChars: menuChars\(p, languages\)/.test(route) && /inputChars: menuChars\(clean, chosen\)/.test(code("src/components/business/business-languages.tsx")) && W.menuChars(p, ["en"]) > 0 && W.menuChars(p, ["en", "de"]) > W.menuChars(p, ["en"]) && W.menuChars({ ...p, other: { en: Object.fromEntries(L.phrasesOf(p).map((s) => [s, "x"])) } }, ["en"]) === 0);
check("a language that failed takes nothing from the others", /if \(Object\.values\(other\)\.some\(\(g\) => Object\.keys\(g\)\.length > 0\)\) return \{ ok: true, value: other \};/.test(route));

console.log("\n== 5. one name for one dish ==");
const pairs = L.knownIn(p, "en", "Θα φάμε μουσακάς και ΚΑΦΈΣ με σαλάτα");
check("the phrases that are in the words, the longest first", JSON.stringify(pairs) === '[["με σαλάτα","with salad"],["Μουσακάς","Moussaka"],["Καφές","Coffee"]]', pairs);
check("none where there is none", L.knownIn(p, "fr", "μουσακάς").length === 0 && L.knownLine([]) === "" && L.knownLine(pairs).includes("«Μουσακάς» is «Moussaka»"));
for (const f of ["src/app/api/translate/route.ts", "src/app/api/translate/pieces/route.ts"]) check(`${f.replace("src/app/api/", "")} uses them, and holds for them`, /businessWords\(supabase, (user\.id|userId), target, /.test(code(f)) && /\+ known\.length/.test(code(f)) && /\bknown, costs/.test(code(f)));

console.log("\n== 6. the sign ==");
const blocks = S.signBlocks(p, "el"), tables = blocks.filter((b) => b.kind === "table");
check("a table for each language that has words, and not for one that has none", tables.length === 2 && blocks.filter((b) => b.kind === "heading" && b.level === 2).map((b) => b.runs[0].text).join() === "Ελληνικά,English", blocks.filter((b) => b.kind === "heading"));
check("the price as each language writes it", tables[0].rows[0][1][0].text.replace(/\s/g, " ") === "9,50 €" && tables[1].rows[0][1][0].text === "€9.50" && tables[1].rows[0][0][0].text === "Moussaka" && tables[0].rows[2][1][0].text === "", tables.map((t) => t.rows[0]));
check("no prices, no sign; one language, no heading for it", S.signBlocks(P.cleanProfile({ name: "x" }), "el").length === 0 && S.signBlocks(P.cleanProfile(raw), "el").filter((b) => b.kind === "heading").length === 1);
process.exit(end() > 0 ? 1 : 0);
