/*
 * A FIGURE WITH NO SOURCE IS SAID TO HAVE NONE (docs/MASTER.md, Part 18 §4.12; the switch "research-sources").
 *
 * Run: node scripts/tests/research-sources.test.mjs
 *
 * Which sentences are marked and which are let be, in Greek and in scripts that end a sentence otherwise;
 * and where the searcher is sent first for Greece. On the screen: scripts/tests/research-sources.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const U = await loadTs("src/lib/research/unsourced.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const article = code("src/components/research/report-article.tsx"), research = code("src/lib/research/research.ts"), page = code("src/app/dashboard/deep-research/page.tsx");
const n = (body) => U.unsourced(body).length;

console.log("\n== 1. what is marked ==");
check("a figure that cites nothing", U.unsourced("Ο τουρισμός έφερε 20,6 δισ. ευρώ. Οι αφίξεις ανέβηκαν [1].").join("|") === "Ο τουρισμός έφερε 20,6 δισ. ευρώ.", U.unsourced("Ο τουρισμός έφερε 20,6 δισ. ευρώ. Οι αφίξεις ανέβηκαν [1]."));
check("a year, a share, a sum, a count", ["Άλλαξε το 2024.", "Είναι το 24% του συνόλου.", "Κοστίζει €5.", "Έχει 1.200 μέλη.", "Κοστίζει 7 ευρώ."].every((s) => n(s) === 1), ["Άλλαξε το 2024.", "Είναι το 24% του συνόλου.", "Κοστίζει €5.", "Έχει 1.200 μέλη.", "Κοστίζει 7 ευρώ."].map(n));
check("in scripts that end a sentence otherwise", U.unsourced("売上は12%増えた。来店は増えた。").join("|") === "売上は12%増えた。" && n("收入增长了12%。") === 1 && n("ارتفعت المبيعات ٪12. ثم استقرت.") === 1 && n("Umsatz: 3,5 Mio. Euro. Gut.") >= 1);

console.log("\n== 2. what is let be ==");
check("cited before the stop or after it, from the web or from their own entries", n("Έφτασε το 12% [1]. Έπεσε στο 8%. [2][3] Ήταν 450 € [E1].") === 0, U.unsourced("Έφτασε το 12% [1]. Έπεσε στο 8%. [2][3] Ήταν 450 € [E1]."));
check("a sentence with no figure, and «3 λόγοι»", n("Οι γνώμες διαφέρουν. Υπάρχουν 3 λόγοι. Δες πιο κάτω.") === 0);
check("the number of a list, a heading, a table, a link's address", n("12. Πρώτα η άδεια.\n## Το 2024\n| 2024 | 12% |\n- Δες [εδώ](https://x.gr/2024)") === 0, U.unsourced("12. Πρώτα η άδεια.\n## Το 2024\n| 2024 | 12% |\n- Δες [εδώ](https://x.gr/2024)"));
check("a stop inside a number or an abbreviation ends nothing", U.sentencesOf("Ο κ. Νίκος πλήρωσε 1.200,50 € π.χ. για ενοίκιο [1]. Τέλος.").length === 2, U.sentencesOf("Ο κ. Νίκος πλήρωσε 1.200,50 € π.χ. για ενοίκιο [1]. Τέλος."));

console.log("\n== 3. the mark ==");
const body = "Έφερε 20 δισ. ευρώ. Ανέβηκε 12% [1].\n\n- Το 2025 άλλαξε.\nΤέλος.";
check("it stands after the sentence, and not a word is changed", U.markUnsourced(body, "χωρίς πηγή") === "Έφερε 20 δισ. ευρώ. *(χωρίς πηγή)* Ανέβηκε 12% [1].\n\n- Το 2025 άλλαξε. *(χωρίς πηγή)*\nΤέλος." && U.markUnsourced(body, "χ").replaceAll(" *(χ)*", "") === body, U.markUnsourced(body, "χωρίς πηγή"));
check("as many as are counted", (U.markUnsourced(body, "χ").match(/\*\(χ\)\*/g) ?? []).length === n(body));
check("a section that is an estimate is not marked, and the others only with the switch", /marks && label !== "estimate" \? markUnsourced\(section\.body, t\("unsourced\.mark"\)\) : section\.body/.test(article) && /labelOf\(s, sources\) !== "estimate"/.test(article) && /<ReportArticle[\s\S]{0,160}marks=\{marks\}/.test(code("src/components/research/research-shell.tsx")) && /marks=\{await isFeatureOn\("research-sources", user\)\}/.test(page));
check("marked on the screen and not in what is stored", !/markUnsourced/.test(research) && !/markUnsourced/.test(code("src/lib/research/run-research.ts")));

console.log("\n== 4. where Greece is looked up ==");
check("in Greek, or about Greece in any language", U.aboutGreece("επιδοτήσεις", "el") && U.aboutGreece("VAT rates in Greece", "en") && U.aboutGreece("الضرائب في اليونان", "ar") && U.aboutGreece("希腊税收", "zh") && !U.aboutGreece("VAT rates in France", "fr"));
check("the state's own pages first, and the date of what is found", /gov\.gr/.test(U.greekSourcesRule()) && /aade\.gr/.test(U.greekSourcesRule()) && /statistics\.gr/.test(U.greekSourcesRule()) && /Say what date a rule or a figure is from/.test(U.greekSourcesRule()));
check("the searcher is told, for each question", /\.\.\.\(aboutGreece\(topic, language\) \? \[greekSourcesRule\(\)\] : \[\]\)/.test(research) && /questionSystemPrompt\(params\.language, params\.topic\)/.test(research));
process.exit(end() > 0 ? 1 : 0);
