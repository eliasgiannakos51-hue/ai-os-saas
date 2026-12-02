// Run: node scripts/tests/greek-keyboard.test.mjs
// Greek typed with the English layout active (src/lib/text/greek-keyboard.ts):
// read as Greek where it is, left alone where it is not, and handed to every
// model call (src/lib/ai/providers/complete.ts, src/app/api/chat/route.ts).
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }

const g = await loadTs("src/lib/text/greek-keyboard.ts");

console.log("\n== 1. the owner's own messages, as he typed them (2026-12-01/02) ==");
const OWNER = [
  "uelv na anoijeis to telegram na pas sto group grwm kai na pas sht. hmerominia 17 noembrioy",
  "re me doyelbeis paloi dne exei",
  "dhaldh tvra to eftiajes",
  "uelv na tsekareis t apanta ti xoyme pei se aythn thn sinomilia",
  "ftiaxto kala dne to eftiajes toso grhgora",
  "peirmene kane oll to ionexa na katalebnei greeklisg kai olla ayta",
];
for (const m of OWNER) check(`read as Greek: «${m.slice(0, 40)}…»`, g.looksLikeGreekKeyboard(m));
check("phonetic greeklish is Greek too (it decides the answer language)", g.looksLikeGreekKeyboard("thelo na pas sto magazi"));
check("uelv reads θέλω (θελω, unaccented as typed)", g.decodeGreekKeyboard("uelv") === "θελω");
check("a final s becomes ς", g.decodeGreekKeyboard("pas") === "πας");
check("tvra reads τωρα", g.decodeGreekKeyboard("tvra") === "τωρα");
check("anoijeis reads ανοιξεις", g.decodeGreekKeyboard("anoijeis") === "ανοιξεις");
check("a link and a number are kept as typed", g.decodeGreekKeyboard("pas sto https://t.me/grwm 17") === "πας στο https://t.me/grwm 17");

console.log("\n== 2. what must NOT be read that way ==");
const NOT = [
  "Open YouTube and search for lofi music",
  "Write a short brief for the morning meeting",
  "I like soy sauce and my toy car",
  "Θέλω να ανοίξεις το Telegram",       // already Greek
  "marketing 2026",
  "",
];
for (const m of NOT) check(`left alone: «${m.slice(0, 40)}»`, !g.looksLikeGreekKeyboard(m));

console.log("\n== 3. the note a model receives ==");
const prompt = "You write a short title for this request. Keep it under six words.\n\nRequest: uelv na ftiajeis mia selida gia to magazi moy";
const note = g.greekKeyboardNote(prompt);
check("only the line typed that way is decoded, not the route's English instructions",
  note !== null && note.includes("θελω να φτιαξεις") && !note.includes("ςριτε"), note ?? "(null)");
check("no note for English", g.greekKeyboardNote("Summarise the three sources above.") === null);
check("withGreekKeyboardNote keeps the original first", g.withGreekKeyboardNote("uelv na pas sto").startsWith("uelv na pas sto\n\n["));

console.log("\n== 4. it is wired where the models are called ==");
const complete = readFileSync("src/lib/ai/providers/complete.ts", "utf8").replace(/\/\/.*$/gm, "");
check("runCompletion notes the last user message before any provider sees it",
  /withGreekKeyboardNote/.test(complete) && /const request = withNotedLastUserMessage\(incoming\)/.test(complete));
const chat = readFileSync("src/app/api/chat/route.ts", "utf8").replace(/\/\/.*$/gm, "");
check("Chat's own call notes the person's message too", /withGreekKeyboardNote\(/.test(chat));
const lang = readFileSync("src/lib/text/resolve-language.ts", "utf8").replace(/\/\/.*$/gm, "");
check("the answer language is Greek for a text typed that way", /looksLikeGreekKeyboard\(text\)\) return "el"/.test(lang));
const r = await loadTs("src/lib/text/resolve-language.ts");
check("…measured: resolveLanguage gives el with an English interface",
  r.resolveLanguage("uelv na ftiajeis mia selida gia to magazi moy", "en") === "el");

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
