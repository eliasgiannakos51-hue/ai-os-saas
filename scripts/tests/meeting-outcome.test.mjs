/*
 * WHAT A MEETING DECIDED AND LEFT OPEN, AND A WORD INSIDE ALL OF THEM (docs/BUILD-SPECS.md 3Γ Συναντήσεις, scenarios 3
 * and 5; the switch "meeting-outcome").
 *
 * Run: node scripts/tests/meeting-outcome.test.mjs
 *
 * On the screen: scripts/tests/meeting-outcome.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const O = await loadTsLinked("src/lib/meetings/outcome.ts"), A = await loadTsLinked("src/lib/meetings/meeting-analysis.ts"), S = await loadTsLinked("src/lib/meetings/stage.ts"), I = await loadTsLinked("src/lib/meetings/inside.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const analyse = code("src/app/api/meetings/[id]/analyse/route.ts"), call = code("src/lib/meetings/meeting-analyse-call.ts"), search = code("src/app/api/meetings/search/route.ts"), minutes = code("src/app/api/meetings/[id]/document/route.ts"), ui = code("src/components/meetings/meeting-stage.tsx"), page = code("src/app/dashboard/meetings/page.tsx"), column = code("src/components/shell/shell-history-column.tsx");

console.log("\n== 1. the two lists ==");
const read = (o) => O.readOutcome(o);
ok("each on its own, clean", JSON.stringify(read({ decisions: ["Ανοίγουμε  Δευτέρα\n"], open: ["Ποιος πληρώνει;"] })) === JSON.stringify({ decisions: ["Ανοίγουμε Δευτέρα"], open: ["Ποιος πληρώνει;"] }));
ok("what is in both is settled, and nothing is said twice", JSON.stringify(read({ decisions: ["Ανοίγουμε Δευτέρα", "ΑΝΟΊΓΟΥΜΕ ΔΕΥΤΈΡΑ"], open: ["ανοιγουμε δευτερα", "Η τιμή"] })) === JSON.stringify({ decisions: ["Ανοίγουμε Δευτέρα"], open: ["Η τιμή"] }));
ok("nothing decided is an answer, and no lists at all is none", JSON.stringify(read({ decisions: [], open: [] })) === '{"decisions":[],"open":[]}' && read({}) === null && read(null) === null && read("x") === null);
ok("no more than twelve, none longer than it may be, and only words", read({ decisions: [...Array.from({ length: 30 }, (_, i) => `α${i}`), 5, null] }).decisions.length === 12 && read({ decisions: ["α".repeat(999)] }).decisions[0].length === 300 && read({ decisions: [5, {}, " "] }).decisions.length === 0);
ok("they come in the same one answer as the summary, and only when they are asked for", A.parseAnalysis('{"summary":"Μιλήσαμε.","actions":[],"decisions":["Ναι"],"open":[]}').outcome.decisions[0] === "Ναι" && !("outcome" in A.parseAnalysis('{"summary":"Μιλήσαμε.","actions":[]}')) && /systemPrompt\(languageNameFor\(detectedLanguage\)\) \+ \(options\.outcome \? OUTCOME_RULES : ""\)/.test(call));
ok("what one person wants is not a decision, and who does what is an action", /is not settled/.test(O.OUTCOME_RULES) && /never an action in either/.test(O.OUTCOME_RULES));

console.log("\n== 2. kept, and carried along ==");
ok("before its column is there the summary is kept all the same", /update\(\{ outcome: found \}\)/.test(analyse) && analyse.indexOf("update({ outcome: found })") < analyse.indexOf("summary: outcome.analysis.summary") && /outcomeKept = !outcomeError/.test(analyse) && !/throw outcomeError/.test(analyse));
ok("asked for alone, the actions that are ticked and ring stay as they are", analyse.indexOf("if (onlyOutcome) return") > 0 && analyse.indexOf("if (onlyOutcome) return") < analyse.indexOf("proposed_actions: outcome.analysis.actions") && /only: "outcome"/.test(ui));
const doc = (outcome) => S.minutesOf({ summary: "Σ", outcome, actions: [], lines: [], names: [], facts: "" }, { summary: "Περίληψη", decisions: "Αποφασίστηκε", open: "Ανοιχτά", actions: "Ενέργειες", transcript: "Κείμενο", unnamed: (x) => x }).map((b) => (b.runs ?? []).map((r) => r.text).join(""));
ok("in the minutes, under their own names, and no empty heading", JSON.stringify(doc({ decisions: ["Ναι"], open: [] })) === JSON.stringify(["", "Περίληψη", "Σ", "Αποφασίστηκε", "Ναι"]) && doc(null).length === 3 && /outcome: readOutcome\(more\?\.outcome\)/.test(minutes) && /outcome: open\.outcome/.test(ui));
ok("an empty list says so on the screen", /list\.length === 0 \? <p[^>]*>\{none\}<\/p>/.test(ui));

console.log("\n== 3. a word inside every meeting ==");
const like = (q) => new RegExp(`^${I.loosePattern(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, "[\\s\\S]*").replace(/_/g, ".")}$`, "iu");
ok("accents and the last sigma do not hide a word from the database", ["Η Παρασκευή μας", "ΠΑΡΑΣΚΕΥΗ", "την παρασκευη"].every((t) => like("παρασκευη").test(t)) && like("προμηθευτής").test("ο ΠΡΟΜΗΘΕΥΤΗΣ") && like("presupuésto").test("el presupuesto") && !like("παρασκευη").test("Τετάρτη"));
ok("a sign of the database in what was typed is not an order", !/%%.*%%|\\/.test(I.loosePattern("50%_\\x")) && I.loosePattern("α β") === "%_%β%");
const row = (id, more) => ({ id, title: `Συνάντηση ${id}`, lines: [], transcript: "", summary: null, ...more });
const hits = I.hitsIn([row("1", { lines: [{ who: 0, start: 12.5, end: 15, text: "Ο προμηθευτής θα φέρει το αλεύρι." }, { who: 1, start: 20, end: 22, text: "Ωραία." }] }), row("2", { transcript: "Καλημέρα. Ο προμηθευτης αργεί! Τέλος." }), row("3", { transcript: "Τίποτα.", summary: "Συζητήθηκε ο προμηθευτής." }), row("4", { transcript: "Άσχετο." })], "προμηθευτής");
ok("the line and its second where there are seconds, the sentence where there are none, and the summary", hits.map((h) => `${h.id}@${h.at}`).join() === "1@12.5,2@null,3@null" && hits[1].text === "Ο προμηθευτης αργεί!");
ok("no more than three from one meeting, and twenty in all", I.hitsIn([row("1", { transcript: "καφές. ".repeat(40) })], "καφές").length === 3 && I.hitsIn(Array.from({ length: 30 }, (_, i) => row(String(i), { transcript: "καφές." })), "καφές").length === 20);
const long = I.hitsIn([row("1", { transcript: `${"λέξη ".repeat(60)}προϋπολογισμός ${"λέξη ".repeat(60)}` })], "προϋπολογισμος")[0].text;
ok("a long line is shown around the word, in whole words", long.includes("προϋπολογισμός") && long.startsWith("…") && long.endsWith("…") && long.length < 160 && !/…\S*λέξ…|…έξη|…ξη/.test(long));
ok("only the person's own, behind the switch, and nothing is charged", (search.match(/\.eq\("user_id", user\.id\)/g) ?? []).length === 1 && /isFeatureOn\("meeting-outcome", user\)/.test(search) && !/chargedStep|runCompletion/.test(search) && /outcomes = await isFeatureOn\("meeting-outcome", user\)/.test(page) && /withOutcome = await isFeatureOn\("meeting-outcome", user\)/.test(analyse));
ok("a meeting older than the list opens from a hit, as its owner's", /\.eq\("id", asked\)\.eq\("user_id", user\.id\)/.test(page) && /window\.location\.assign\(`\/dashboard\/meetings\?record=\$\{hit\.rowId\}`\)/.test(ui));
ok("an answer to an older word is thrown away, and a search that failed is not «nowhere»", /found\?\.query === query/.test(column) && /found\.hits \? inside\.none : inside\.failed/.test(column));

process.exit(end() > 0 ? 1 : 0);
