/*
 * AN ANSWER MADE FIT TO BE HEARD — src/lib/assistant/speakable.ts
 * (2026-12-31): no stars, no addresses, whole sentences, the first of them
 * while the rest is still being written.
 *
 * Run: node scripts/tests/assistant-speakable.test.mjs
 */
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const S = await loadTs("src/lib/assistant/speakable.ts");
const all = (md) => S.sentences(S.speakable(md));

console.log("== the words without the marks ==");
check("bold, headings and lists", JSON.stringify(all("## Σχέδιο\n**Πρώτα** αυτό.\n- ένα\n- δύο;\n1. τρία")) === JSON.stringify(["Σχέδιο.", "Πρώτα αυτό.", "ένα.", "δύο;", "τρία."]), JSON.stringify(all("## Σχέδιο\n**Πρώτα** αυτό.\n- ένα\n- δύο;\n1. τρία")));
check("a link says its words, a bare address says nothing", S.speakable("Δες [το site](https://a.b/c) ή https://x.y/z?q=1 τώρα.") === "Δες το site ή τώρα.", S.speakable("Δες [το site](https://a.b/c) ή https://x.y/z?q=1 τώρα."));
check("code is not read out", !S.speakable("Τρέξε:\n```js\nconst a = 1;\n```\nΤέλος.").includes("const"));
check("a table is its cells", S.speakable("| Μήνας | Έσοδα |\n|---|---|\n| Μάιος | 200 |") === "Μήνας, Έσοδα. Μάιος, 200.", S.speakable("| Μήνας | Έσοδα |\n|---|---|\n| Μάιος | 200 |"));
check("faces are not words", S.speakable("Ωραία 😀👍!") === "Ωραία!", S.speakable("Ωραία 😀👍!"));

console.log("\n== sentences ==");
check("a decimal and a domain are not ends", JSON.stringify(all("Κοστίζει 3.5 ευρώ στο ionexa.ai. Τέλος.")) === JSON.stringify(["Κοστίζει 3.5 ευρώ στο ionexa.ai.", "Τέλος."]));
check("the Greek question mark ends one", all("Τι κάνεις; Όλα καλά.").length === 2);
const long = all(("λέξη ".repeat(120)).trim() + ".");
check(`a very long one is broken (${long.length} pieces) with no word lost`, long.length > 1 && long.every((s) => s.length <= S.MAX_PIECE) && long.join(" ").split(/\s+/).length === 120);

console.log("\n== while it is still being written ==");
const feed = new S.SentenceFeed();
const first = feed.push("Η πρωτεύουσα είναι η **Καμ");
check("half a sentence waits", first.length === 0, JSON.stringify(first));
check("a finished one is given as soon as the next begins", JSON.stringify(feed.push("πέρα**. Έχει")) === JSON.stringify(["Η πρωτεύουσα είναι η Καμπέρα."]));
check("...and never twice", feed.push(" περίπου 450.000 κατοίκους").length === 0);
check("the end gives what was left", JSON.stringify(feed.finish()) === JSON.stringify(["Έχει περίπου 450.000 κατοίκους"]));
const text = "Πρώτον, αυτό. Δεύτερον, εκείνο!\n\n- ένα στοιχείο\n- άλλο ένα\n\nΚαι τέλος; Ναι.";
let whole = [];
const one = new S.SentenceFeed();
for (const ch of text) whole.push(...one.push(ch));
whole.push(...one.finish());
check("letter by letter or all at once, the same words are said", whole.join(" ").replace(/[.\s]+/g, " ").trim() === all(text).join(" ").replace(/[.\s]+/g, " ").trim(), JSON.stringify({ whole, all: all(text) }));

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
