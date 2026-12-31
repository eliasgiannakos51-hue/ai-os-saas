/*
 * INTERRUPTING IT — src/lib/assistant/barge.ts (the owner, 2026-12-31: «να τον
 * διακόπτεις με τη φωνή όσο μιλά»). Its own voice comes back through the
 * microphone, so the half that matters most is what does NOT stop it.
 *
 * Run: node scripts/tests/assistant-barge.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const B = await loadTs("src/lib/assistant/barge.ts");
const SAYING = "Ο καιρός στην Αθήνα είναι ηλιόλουστος. Η θερμοκρασία θα φτάσει τους δεκαπέντε βαθμούς. Αύριο θα βρέξει το απόγευμα.";
const hear = (text, final = true, name = "Jarvis", saying = SAYING, asked = false) => { const h = B.heardOver(text, final, name, saying, asked); return h === null ? "null" : h.kind === "stop" ? `stop:${h.rest}` : h.kind === "say" ? `say:${h.text}` : h.kind; };

console.log("== its own voice does not stop it ==");
for (const echo of ["ο καιρός στην Αθήνα είναι ηλιόλουστος", "θερμοκρασία θα φτάσει", "καιρό στην Αθήνα", "αύριο θα βρέξει το απόγευμα", "βαθμούς", "θα βρέξει", "", "   ", "…"]) {
  check(`«${echo}»`, hear(echo) === "null" && hear(echo, false) === "null", `${hear(echo)} ${hear(echo, false)}`);
}
check("a word or two misheard out of its own sentence is still its own", hear("ο καιρός στην Αθήνα είναι λούστρος") === "null", hear("ο καιρός στην Αθήνα είναι λούστρος"));
check("two words of somebody in the room are not a question", hear("πού είσαι") === "null");
check("its own name inside its own sentence does not wake it", hear("είμαι ο Jarvis", true, "Jarvis", "Γεια. Είμαι ο Jarvis.") === "null" && hear("Jarvis", false, "Jarvis", "Γεια. Είμαι ο Jarvis.") === "null");
check("a stop word it is saying itself does not stop it", hear("πες σταμάτα", false, "Jarvis", "Αν θέλεις να σωπάσω, πες σταμάτα.") === "null", hear("πες σταμάτα", false, "Jarvis", "Αν θέλεις να σωπάσω, πες σταμάτα."));
check("and one inside a long sentence is part of the sentence", hear("δεν θέλω να σταματήσει ποτέ στοπ λέω στον φίλο μου εδώ δίπλα", false) === "null");

console.log("\n== the person does ==");
for (const [said, final, want] of [
  ["σταμάτα", false, "stop:"], ["Στοπ", false, "stop:"], ["stop", false, "stop:"], ["περίμενε", false, "stop:"], ["στην Αθήνα είναι σταμάτα", false, "stop:"],
  ["σταμάτα", true, "stop:"], ["σταμάτα και πες μου τα νέα", true, "stop:και πες μου τα νέα"],
  ["Jarvis", false, "call"], ["Jarvis", true, "call"], ["στην Αθήνα είναι Jarvis", false, "call"],
  ["Jarvis τι ώρα είναι;", false, "call"], ["Jarvis τι ώρα είναι;", true, "say:τι ώρα είναι;"], ["στην Αθήνα Jarvis, άνοιξε τις Ρυθμίσεις", true, "say:άνοιξε τις Ρυθμίσεις"],
  ["Jarvis σταμάτα", false, "stop:"], ["τζάρβις", true, "null"],
  ["όχι πες μου καλύτερα για το Παρίσι", true, "say:όχι πες μου καλύτερα για το Παρίσι"], ["όχι πες μου καλύτερα για το Παρίσι", false, "null"],
  ["ο καιρός στην Αθήνα είναι πες μου καλύτερα για το Παρίσι και τη Ρώμη", true, "say:πες μου καλύτερα για το Παρίσι και τη Ρώμη"],
]) check(`«${said}» ${final ? "at its end" : "while it is heard"} → ${want}`, hear(said, final) === want, hear(said, final));
check("a yes counts only when it has asked for one", hear("ναι") === "null" && hear("ναι", true, "Jarvis", "Να ξεκινήσω;", true) === "say:ναι" && hear("ναι", false, "Jarvis", "Να ξεκινήσω;", true) === "null");
check("and not when it is the one saying it", hear("ναι", true, "Jarvis", "Πες ναι ή όχι.", true) === "null");
check("a name written in Greek is heard in Greek", hear("Άρη τι ώρα είναι", true, "Άρη") === "say:τι ώρα είναι");
for (const [word, saying] of [["warte", "Das Wetter ist schön."], ["arrête", "Il fait beau."], ["para", "Hace sol."], ["basta", "C'è il sole."], ["توقف", "الطقس جميل"], ["停", "今天天气很好"], ["ストップ", "今日は晴れです"], ["止めて", "今日は晴れです"], ["stopp", "Das Wetter ist schön."]]) check(`«${word}»${word === "para" ? " is also «for», and does not stop it" : " stops it"}`, (hear(word, false, "Jarvis", saying) === "stop:") === (word !== "para"));
// Settings tells the person which word to say, in their language: that word has to be one of these.
for (const l of ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"]) {
  const why = JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).dashboard.assistant.set.interruptWhy;
  const word = /[«“„「]\s*([^»”“」]+?)\s*[»”“」]/.exec(why)?.[1] ?? "";
  check(`${l}: the word Settings tells you to say, «${word}», stops it`, word !== "" && hear(word, false, "Jarvis", "") === "stop:", hear(word, false, "Jarvis", ""));
}

console.log("\n== right after it spoke ==");
const own = (text, saying = "Έχω ανοίξει το πρόγραμμα. Τι θέλεις να κάνω;", asked = false) => B.ownPart(text, "Jarvis", saying, asked);
check("the tail of its own voice is nothing", own("τι θέλεις να κάνω") === "" && own("θέλεις να κάνω") === "" && own("") === "");
check("an answer given at once is heard whole", own("ποια είναι η πρωτεύουσα της Αυστραλίας") === "ποια είναι η πρωτεύουσα της Αυστραλίας" && own("Τι ώρα είναι;") === "Τι ώρα είναι;", own("Τι ώρα είναι;"));
check("its voice and then the person: the person's part", own("τι θέλεις να κάνω άνοιξε τη Μουσική παρακαλώ") === "άνοιξε τη Μουσική παρακαλώ" || own("τι θέλεις να κάνω άνοιξε τη Μουσική παρακαλώ") === "τη Μουσική παρακαλώ", own("τι θέλεις να κάνω άνοιξε τη Μουσική παρακαλώ"));
check("its name survives, for whoever listens for it", own("να κάνω Jarvis τι ώρα είναι") === "Jarvis τι ώρα είναι", own("να κάνω Jarvis τι ώρα είναι"));
check("an answer that repeats the question counts when it had asked", own("ναι άνοιξέ το", "Μία εργασία έχει αργήσει. Να το ανοίξω;", true) === "ναι άνοιξέ το" && own("να το ανοίξω", "Να το ανοίξω;", true) === "");

console.log("\n== the end of the sentence that cut it off ==");
const rest = (t) => B.restOfInterruption(t, "Jarvis");
check("only the name or only the word: nothing is left to do", rest("Jarvis") === "" && rest("σταμάτα") === "" && rest("Jarvis, σταμάτα.") === "" && rest("στην Αθήνα είναι Jarvis") === "");
check("what follows them is the question, in its own letters", rest("Jarvis, τι ώρα είναι;") === "τι ώρα είναι;" && rest("Σταμάτα και άνοιξε το Chat") === "και άνοιξε το Chat" && rest("είναι Jarvis σταμάτα, πες μου τα νέα") === "πες μου τα νέα", [rest("Jarvis, τι ώρα είναι;"), rest("Σταμάτα και άνοιξε το Chat"), rest("είναι Jarvis σταμάτα, πες μου τα νέα")].join(" | "));
check("a new sentence is left whole", rest("Τι ώρα είναι;") === "Τι ώρα είναι;");

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
