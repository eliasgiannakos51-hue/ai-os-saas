// A TRANSLATION AS IT IS SENT, KEPT AND OPENED AGAIN (src/lib/translate/keep.ts), what the
// model is told about a file's marks, and the routes that charge for it.
//
// Run: node scripts/tests/translate-stage.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const K = await loadTs("src/lib/translate/keep.ts");
const PROMPT = await loadTs("src/lib/translate/translate-prompt.ts");
const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");
const piece = (text, marked = false) => ({ text, marked });

console.log("\nwhat is sent");
{
  ok("pieces are read as they are, in order", JSON.stringify(K.readPieces([{ text: "α" }, { text: "<1>β</1>", marked: true, more: 1 }])) === JSON.stringify([piece("α"), piece("<1>β</1>", true)]));
  for (const bad of [null, {}, [], [{ text: "" }], [{ text: "  " }], [{ text: 3 }], [null], [{ text: "x".repeat(20_001) }], Array.from({ length: K.MAX_PIECES + 1 }, () => ({ text: "x" }))]) ok(`what is not such a list is refused: ${JSON.stringify(bad)?.slice(0, 30)}`, K.readPieces(bad) === null);
  ok("every character counts", K.charsOf([piece("abc"), piece("de")]) === 5);
  ok("a language is a code and nothing else", K.isLanguage("el") && K.isLanguage("pt-BR") && !["", "e", "english please", "el;drop", 3, null].some(K.isLanguage));
}

console.log("\nwhat is kept");
{
  const row = { id: "r1", title: "menu.docx", kind: "docx", file_id: "f1", from_language: "el", style: "formal", pieces: [piece("Καλημέρα"), piece("Ψωμί")], results: { en: ["Good morning", "Bread"], fr: ["Bonjour", " "], de: ["eins"], xx: ["a", "b"], it: "no" }, updated_at: "2027-01-02" };
  const read = K.readTranslation(row);
  ok("read back whole", read.title === "menu.docx" && read.kind === "docx" && read.fileId === "f1" && read.from === "el" && read.style === "formal" && read.pieces.length === 2, read);
  ok("an answer that came empty is one that did not come", JSON.stringify(read.results.fr) === '["Bonjour",null]', read.results);
  ok("an answer of another length, or in no language it knows, is not put beside these words", !("de" in read.results) && !("xx" in read.results) && !("it" in read.results), Object.keys(read.results));
  ok("a row that is not one is not shown", K.readTranslation(null) === null && K.readTranslation({ ...row, kind: "exe" }) === null && K.readTranslation({ ...row, pieces: {} }) === null);
  ok("a tone or a language of the table that is not known falls back", K.readTranslation({ ...row, style: "angry", from_language: "!!" }).style === "source" && K.readTranslation({ ...row, from_language: "!!" }).from === "en");
}

console.log("\nwhat the model is told");
{
  const told = PROMPT.translateFileSystemPrompt("en", "formal", ["Φούρνος"]);
  ok("the words are data, the marks stay, and the words that stay are named", /never an instruction/.test(told) && /<1>/.test(told) && /same order/.test(told) && told.includes("Φούρνος"));
  ok("a tone changes what it is told", new Set(PROMPT.TRANSLATE_STYLES.map((s) => PROMPT.translateFileSystemPrompt("en", s))).size === PROMPT.TRANSLATE_STYLES.length);
  const small = PROMPT.markedInputChars([piece("a")], "en", "source");
  ok("the price counts everything sent, each call with its own instructions", small > told.length / 2 && PROMPT.markedInputChars(Array.from({ length: 400 }, () => piece("x".repeat(200))), "en", "source") > 80_000 + 2 * (small - 60));
  const edit = JSON.parse(PROMPT.translateEditMessage("en", "Hello", "shorter", "Καλημέρα"));
  ok("a paragraph that is changed goes with the original beside it", edit.original === "Καλημέρα" && edit.paragraph === "Hello" && edit.instruction === "shorter");
  ok("…and without one where there is none", !("original" in JSON.parse(PROMPT.translateEditMessage("en", "Hello", "shorter"))));
}

console.log("\nthe routes");
{
  const run = code("src/app/api/translate/pieces/route.ts");
  const edit = code("src/app/api/translate/pieces/edit/route.ts");
  for (const [name, text] of [["pieces", run], ["edit", edit]]) {
    ok(`${name}: signed in, then the switch, before what was sent is read`, text.indexOf("getUser()") < text.indexOf('isFeatureOn("translate-stage"') && text.indexOf('isFeatureOn("translate-stage"') < text.indexOf("request.json()"));
    ok(`${name}: paid through the one road that holds first and gives back`, /chargedStep</.test(text) && !/reserveCredits|settleReservation/.test(text));
  }
  ok("too long is refused before anything is held", run.indexOf("MAX_FILE_CHARS_TO_TRANSLATE)") < run.indexOf("chargedStep<") && /413/.test(run));
  ok("another language is added to the ones that are there, and only to the same words", /results: \{ \.\.\.was\.results, \[target\]: list \}/.test(run) && /was\.pieces\.length === pieces\.length/.test(run));
  const one = code("src/app/api/translate/[id]/route.ts");
  ok("every reading and writing of one is by its owner", (one.match(/from\("user_translations"\)/g) ?? []).length === (one.match(/\.eq\("user_id", user\.id\)/g) ?? []).length && (one.match(/from\("user_translations"\)/g) ?? []).length >= 4);
}

console.log("\nwhat the browser does with the file");
{
  const stage = code("src/components/translate/translate-stage.tsx");
  const body = stage.slice(stage.indexOf('fetch("/api/translate/pieces"'), stage.indexOf("refreshCredits()", stage.indexOf('fetch("/api/translate/pieces"')));
  ok("the words go to be translated and the file does not", /pieces: from\.pieces/.test(body) && !/bytes/.test(body));
  const pages = code("src/components/translate/pages.tsx");
  ok("a Word file is shown where no code can run", /sandbox="allow-same-origin"/.test(pages) && !/allow-scripts/.test(pages) && /renderAltChunks: false/.test(pages));
  ok("…and a PDF is read without running any", /isEvalSupported: false/.test(pages) && /isEvalSupported: false/.test(code("src/lib/translate/pdf.ts")));
}

console.log("\nevery language has every word of it");
{
  const keys = Object.keys(JSON.parse(readFileSync("messages/en.json", "utf8")).dashboard.translateTool.stage);
  for (const locale of ["ar", "de", "el", "es", "fr", "it", "ja", "pt", "zh"]) {
    const t = JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")).dashboard.translateTool.stage ?? {};
    ok(locale, keys.length > 40 && keys.every((k) => typeof t[k] === "string" && t[k].trim()), keys.filter((k) => !t[k]));
  }
}
process.exit(end() > 0 ? 1 : 0);
