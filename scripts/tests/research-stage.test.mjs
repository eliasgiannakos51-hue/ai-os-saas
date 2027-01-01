/*
 * WHAT A REPORT'S SECTIONS MAY BE CALLED, AND WHAT A CHANGE IS PRICED ON
 * (src/lib/research/labels.ts, src/lib/research/stage.ts).
 *
 * Run: node scripts/tests/research-stage.test.mjs
 *
 * What the screen does with them: scripts/tests/research-stage.prodtest.mjs.
 */
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const L = await loadTs("src/lib/research/labels.ts");
const S = await loadTs("src/lib/research/stage.ts");
const { ok, end } = tally();
const sources = [{ title: "α", url: "https://www.one.example/a" }, { title: "β", url: "https://one.example/b" }, { title: "γ", url: "https://two.example/" }];
const label = (body, said) => L.labelOf({ heading: "", body, ...(said ? { label: said } : {}) }, sources);

console.log("\n== the writer proposes, the citations decide ==");
ok("a fact has two different sites behind it", label("Έπεσαν [1][3].", "fact") === "fact");
ok("two pages of one site are one voice", label("Έπεσαν [1][2].", "fact") === "source");
ok("one source, or a number that is on no list, is never a fact", label("Έπεσαν [1].", "fact") === "source" && label("Έπεσαν [1][9].", "fact") === "source");
ok("a claim with no source is called nothing, an estimate stays an estimate", label("Έπεσαν.", "fact") === null && label("Θα πέσουν.", "estimate") === "estimate");
ok("a disagreement needs two sides", label("Διαφωνούν [1][3].", "disagree") === "disagree" && label("Διαφωνούν [1].", "disagree") === "source");
ok("an old report, or a label nobody knows, is read by its citations", label("Έπεσαν [1][3].") === "source" && label("Έπεσαν [1].", "certain") === "source");

console.log("\n== the label lines ==");
const taken = L.takeLabels("Περίληψη [1].\n\n## Ένα\n{fact}\nΚείμενο [1].\n## Δύο\nΚείμενο.\n{estimate}\n## Τρία\n\n{DISAGREE}\nΚείμενο.");
ok("taken out of the text, each to its own heading", JSON.stringify(taken.labels) === '["fact",null,"disagree"]' && !/[{}]/.test(taken.markdown), taken);
ok("words in braces inside a sentence stay", L.takeLabels("## Α\nΈνα {fact} μέσα.").markdown.includes("{fact} μέσα"));

console.log("\n== the rest ==");
ok("the sources of a section, once each and in order", JSON.stringify(L.citedIn("[3] και [1] και [3] και [0] και [12]", 3)) === "[1,3]");
ok("minutes to read: one at least, by words in Greek and in Arabic, by characters in Japanese", L.minutesToRead([{ heading: "", body: "كلمة ".repeat(1100) }]) === 5 && L.minutesToRead([{ heading: "", body: "α" }]) === 1 && L.minutesToRead([{ heading: "", body: "λέξη ".repeat(1100) }]) === 5 && L.minutesToRead([{ heading: "", body: "漢".repeat(1350) }]) === 3);
ok("what a column holds is read safely", S.validResearchSections([{ body: "α" }, { heading: "β" }, null, 4]).length === 1 && S.validResearchSources("x").length === 0);
const sections = [{ heading: "", body: "α".repeat(5000) }, { heading: "Β", body: "β".repeat(400) }];
ok("the section being changed counts twice, the others are cut short", S.sectionEditChars(sections, 1, [], 10) - S.sectionEditChars([{ heading: "", body: "" }, sections[1]], 1, [], 10) === 1200 && S.sectionEditChars(sections, 1, [], 110) - S.sectionEditChars(sections, 1, [], 10) === 100);
process.exit(end() > 0 ? 1 : 0);
