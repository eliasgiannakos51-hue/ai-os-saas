/*
 * WHAT THE ASSISTANT DOES TO ITS OWN SCREEN — src/lib/assistant/skills.ts
 * (2026-12-31): each sentence to its place, and an ordinary question to none.
 *
 * Run: node scripts/tests/assistant-skills.test.mjs
 */
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const K = await loadTs("src/lib/assistant/skills.ts");
const now = new Date(2026, 11, 31, 15, 20);
const hear = (s) => { const k = K.hearSkill(s, now); return k ? [k.kind, k.view ?? k.at ?? k.op ?? k.accent ?? k.core ?? (k.kind === "hands" ? k.on : "")].join(":") : "null"; };
for (const [said, want] of [
  ["Τι έχω σήμερα;", "agenda:"], ["what do I have today", "agenda:"], ["ti exw simera", "agenda:"], ["Κάνε μου μια σύντομη ενημέρωση", "agenda:"],
  ["κάνε έλεγχο συστήματος", "status:"], ["δουλεύουν όλα;", "status:"],
  ["δείξε μου τους agents", "view:agents"], ["άνοιξε τις ρυθμίσεις", "view:settings"], ["πήγαινε στη μνήμη", "view:memory"], ["άνοιξε την κάμερα", "view:vision"], ["show my day", "view:day"],
  ["κοίτα την οθόνη μου και πες μου τι λάθος βγάζει", "look:screen"], ["what is on my screen", "look:screen"], ["εξήγησέ μου το λάθος στην οθόνη", "look:screen"],
  ["τι κρατάω;", "look:camera"], ["what do you see", "look:camera"],
  ["μεγάλωσε τον πυρήνα", "core:bigger"], ["πιο μικρό", "core:smaller"], ["πλήρης οθόνη", "core:full"], ["βγες από την πλήρη οθόνη", "core:exit"],
  ["άλλαξε χρώμα σε μωβ", "color:violet"], ["γίνε πράσινο", "color:emerald"], ["change color to blue", "color:cyan"], ["κάνε τον πυρήνα μαργαριτάρι", "shape:pearl"],
  ["άνοιξε τα χέρια", "hands:true"], ["turn off hands", "hands:false"],
  ["βάλε τους agents να φτιάξουν πλάνο για καφετέρια", "team:"], ["νέα αποστολή έρευνα αγοράς για καφέ", "team:"], ["ask the team to plan a launch", "team:"],
  ["παρακολούθα την οθόνη και πες μου όταν τελειώσει η λήψη", "watch:screen"], ["watch my screen and tell me when it finishes", "watch:screen"], ["παρακολούθησε την κάμερα", "watch:camera"], ["έχε το νου σου στην οθόνη", "watch:screen"],
  ["σταμάτα να παρακολουθείς", "unwatch:"], ["stop watching my screen", "unwatch:"],
  ["θύμισέ μου σε 5 λεπτά το τσάι", "task:"],
]) check(`«${said}» → ${want}`, hear(said) === want, hear(said));
for (const said of ["τι είναι η σχετικότητα;", "φτιάξε μου μια μπλε εικόνα με θάλασσα", "άνοιξε το Safari", "άνοιξε τις Αναρτήσεις", "ποιο είναι το χρώμα του ουρανού στον Άρη και γιατί συμβαίνει αυτό", "σταμάτα", "παρακολούθα τις τιμές του καφέ", "watch a film with me", "γεια σου", "πες μου για τους agents της αγοράς ακινήτων"]) check(`«${said}» is left for the rest of it`, hear(said) === "null", hear(said));
for (const [said, want] of [["βάλε όλους τους agents να φτιάξουν πλάνο", true], ["βάλε 16 agents να φτιάξουν πλάνο", true], ["βάλε τη μεγάλη ομάδα να γράψει βιβλίο", true], ["ask all my agents to plan a launch", true], ["βάλε τους agents να φτιάξουν πλάνο", false], ["βάλε τους agents να βρουν 16 καφετέριες", false]]) {
  const k = K.hearSkill(said, now);
  check(`«${said}» asks for the ${want ? "big" : "usual"} team`, k?.kind === "team" && k.big === want, JSON.stringify(k));
}
check("a view from an address is one of the nine, or Home", K.readView("agents") === "agents" && K.readView("../x") === "home" && K.readView(undefined) === "home" && K.VIEWS.length === 9);

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
