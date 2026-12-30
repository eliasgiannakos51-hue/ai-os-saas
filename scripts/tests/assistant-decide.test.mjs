// THE ASSISTANT'S FIRST DECISION, ON REAL SENTENCES (src/lib/assistant/decide.ts).
//
// What it does with one sentence decides whether a model is paid for,
// whether a tool opens, and whether the computer is touched — so every
// branch is held here on the way people actually say it: Greek with and
// without accents, English, a name heard by a recogniser of the other
// language.
//
// Run: node scripts/tests/assistant-decide.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

const D = await loadTs("src/lib/assistant/decide.ts");
const { ALL_TOOLS } = await loadTs("src/lib/nav/all-tools.ts");
const el = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.tools.names;
const en = JSON.parse(readFileSync("messages/en.json", "utf8")).dashboard.tools.names;
const TOOLS = ALL_TOOLS.map((t) => ({ key: t.name, href: t.href, labels: [el[t.name], en[t.name]].filter(Boolean) }));

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${detail}`}`); }
}
const kind = (s) => D.decide(s, TOOLS).kind;
const show = (s) => JSON.stringify(D.decide(s, TOOLS));

// 1. stop
for (const s of ["Σταμάτα", "σταματα!", "Stop", "άκυρο"]) check(`«${s}» stops`, kind(s) === "stop", show(s));

// 1b. greeklish (Greek in Latin letters) — the screenshot bug: «geia» answered.
check("«geia» is a greeting, answered on the device (not sent to Chat)", D.decide("geia", TOOLS).kind === "say" && D.decide("geia", TOOLS).key === "hello", show("geia"));
check("«ti wra einai» is the time", D.decide("ti wra einai", TOOLS).key === "time");
check("«stamata» stops", kind("stamata") === "stop");
check("«efxaristo» thanks", D.decide("efxaristo", TOOLS).key === "thanks");

// 2. instant answers, no model
check("«Τι ώρα είναι;» is answered on the device", show("Τι ώρα είναι;") === JSON.stringify({ kind: "say", key: "time" }));
check("«τι μέρα είναι σήμερα» too", D.decide("τι μέρα είναι σήμερα", TOOLS).key === "date");
check("\"what's your name\" too", D.decide("What's your name?", TOOLS).key === "name");
check("«ευχαριστώ πολύ» too", D.decide("Ευχαριστώ πολύ!", TOOLS).key === "thanks");
check("...but a question about time is a question", kind("τι ώρα ανοίγει το φαρμακείο;") === "ask", show("τι ώρα ανοίγει το φαρμακείο;"));

// 3. a tile by its name
const open = D.decide("Άνοιξε τις Αναρτήσεις", TOOLS);
check("«Άνοιξε τις Αναρτήσεις» opens Posts", open.kind === "open" && open.href === "/dashboard/posts", JSON.stringify(open));
check("\"open the whiteboard\" opens the Whiteboard", D.decide("open the whiteboard", TOOLS).href === "/dashboard/whiteboard", show("open the whiteboard"));
check("«πήγαινε στη Μάθηση» opens Learn", D.decide("πήγαινε στη Μάθηση", TOOLS).href === "/dashboard/learn", show("πήγαινε στη Μάθηση"));
for (const lang of [["Greek", el, "άνοιξε"], ["English", en, "open"]]) {
  const [label, names, verb] = lang;
  const missed = TOOLS.filter((t) => D.decide(`${verb} ${names[t.key]}`, TOOLS).href !== t.href);
  check(`every tile can be opened by its ${label} name`, missed.length === 0, missed.map((t) => names[t.key]).join(", "));
}

// 4. a job for a tool, with the request carried
const img = D.decide("Φτιάξε μου μια εικόνα για καφετέρια στη θάλασσα", TOOLS);
check("«φτιάξε μου μια εικόνα…» opens Image with the request in its field",
  img.kind === "make" && img.href === `/dashboard/images?ask=${encodeURIComponent("Φτιάξε μου μια εικόνα για καφετέρια στη θάλασσα")}`, JSON.stringify(img));
check("«κάνε μια παρουσίαση…» opens Slides with ?brief=", D.decide("κάνε μια παρουσίαση για τα έσοδα", TOOLS).href.startsWith("/dashboard/presentations?brief="));
check("\"make me a website for a bakery\" opens Site", D.decide("make me a website for a bakery", TOOLS).href.startsWith("/dashboard/website-builder?brief="));
check("«κάνε έρευνα για τον ανταγωνισμό» opens Deep research", D.decide("κάνε έρευνα για τον ανταγωνισμό", TOOLS).href.startsWith("/dashboard/deep-research?brief="));

// 5. the computer's own
for (const s of ["Άνοιξε το Safari", "χαμήλωσε την ένταση στο 20", "φτιάξε φάκελο Τιμολόγια στην επιφάνεια εργασίας", "close Spotify"]) {
  check(`«${s}» goes to the computer`, kind(s) === "computer", show(s));
}
check("«φτιάξε φάκελο» is the computer's, not a tool's", kind("φτιάξε ένα αρχείο με τις τιμές στον υπολογιστή") === "computer");

// 5b. a VIDEO from files on the computer opens the Auto Edit (owner, 2026-12-30),
// NOT the computer command chain — even though it names a folder/photos.
const vidFolder = D.decide("κάνε ένα βίντεο με τις φωτογραφίες στον φάκελο Διακοπές", TOOLS);
check("«κάνε βίντεο με τις φωτογραφίες στον φάκελο» opens the Auto Edit from the computer", vidFolder.kind === "make" && vidFolder.href === "/dashboard/editing?cine=1&from=computer", show("κάνε ένα βίντεο με τις φωτογραφίες στον φάκελο Διακοπές"));
check("«φτιάξε ένα μοντάζ από τα βίντεο στον υπολογιστή» too", D.decide("φτιάξε ένα μοντάζ από τα βίντεο στον υπολογιστή μου", TOOLS).href === "/dashboard/editing?cine=1&from=computer");
check("English «make a video from my photos» too", D.decide("make a video from my photos", TOOLS).href === "/dashboard/editing?cine=1&from=computer");
check("«φτιάξε ένα βίντεο» with no source just opens the Auto Edit", D.decide("φτιάξε ένα βίντεο", TOOLS).href === "/dashboard/editing?cine=1");
check("the Auto-edit route carries the editing tile key, so the reply names Editing", vidFolder.key === "editing");
// ...and it does NOT swallow a still-image request.
check("«φτιάξε μου μια εικόνα» still opens Images, not the editor", D.decide("φτιάξε μου μια εικόνα για το μαγαζί", TOOLS).href.startsWith("/dashboard/images?ask="));
// videoEditHref is pure and testable on its own.
check("videoEditHref: a bare image request is not a video", D.videoEditHref("φτιαξε μου εικονα") === null);

// 5c. research / deep explanation → Deep Research (owner, 2026-12-30: space,
// maths, physics, the complex ones); a quick question stays a spoken answer.
check("«κάνε μου έρευνα για τις μαύρες τρύπες» opens Deep Research", D.decide("κάνε μου έρευνα για τις μαύρες τρύπες", TOOLS).href.startsWith("/dashboard/deep-research?brief="));
check("«μελέτησε τη σχετικότητα» too", D.decide("μελέτησε τη σχετικότητα", TOOLS).href.startsWith("/dashboard/deep-research?brief="));
check("«εξήγησέ μου διεξοδικά την κβαντική φυσική» too", D.decide("εξήγησέ μου διεξοδικά την κβαντική φυσική", TOOLS).href.startsWith("/dashboard/deep-research?brief="));
check("English «research the James Webb telescope» too", D.decide("research the James Webb telescope", TOOLS).href.startsWith("/dashboard/deep-research?brief="));
check("the Deep Research route carries the research tile key", D.decide("ερεύνησε τον ανταγωνισμό", TOOLS).key === "research");
check("researchHref is pure and null on a plain question", D.researchHref("ποσο μακρια ειναι ο αρησ", "πόσο μακριά είναι ο Άρης") === null);

// 5d. more knowledge on the top tier: a substantive science question is sent to
// Deep Research for Ultimate, but answered quickly on lower tiers.
check("Ultimate: «τι είναι οι μαύρες τρύπες» goes to Deep Research", D.decide("τι είναι η κβαντική φυσική", TOOLS, "ultimate").href?.startsWith("/dashboard/deep-research"));
check("Premium: the same science question stays a quick answer", D.decide("τι είναι η κβαντική φυσική", TOOLS, "premium").kind === "ask");
check("Basic: the same science question stays a quick answer", D.decide("τι είναι η κβαντική φυσική", TOOLS, "basic").kind === "ask");
check("Ultimate: a quick fact is NOT escalated (no explain/what marker)", D.decide("ο αρης", TOOLS, "ultimate").kind !== "make");
check("explicit «κάνε έρευνα» still works on every tier", D.decide("κάνε έρευνα για τον ανταγωνισμό", TOOLS, "basic").href?.startsWith("/dashboard/deep-research"));
// ...but a quick science question is just answered, not a heavy research run.
check("«πόσο μακριά είναι ο Άρης;» stays a spoken answer (ask)", kind("πόσο μακριά είναι ο Άρης;") === "ask", show("πόσο μακριά είναι ο Άρης;"));

// 6. everything else is a question
for (const s of ["Ποια είναι η πρωτεύουσα της Αυστραλίας;", "πες μου τα νέα για την αγορά ακινήτων", "how do I raise prices without losing customers"]) {
  check(`«${s}» is asked`, kind(s) === "ask", show(s));
}

// the name
check("\"Hey Ionexa, open notes\" wakes it, with the rest kept", D.heardName("Hey Ionexa, open notes", "Ionexa") === "open notes");
check("«Έι Ιόνεξα τι ώρα είναι» wakes «Ionexa» (Greek heard, Latin name)", D.heardName("Έι Ιόνεξα τι ώρα είναι", "Ionexa") === "τι ωρα ειναι");
check("«Μάξ, άνοιξε το Safari» wakes «Max»", D.heardName("Μαξ άνοιξε το Safari", "Max") === "ανοιξε το safari");
check("a sentence that merely contains the name does not", D.heardName("I told Ionexa yesterday", "Ionexa") === null);
check("a two-word name must be said whole", D.heardName("hey Mister", "Mister Fox") === null && D.heardName("hey mister fox stop", "Mister Fox") === "stop");
check("names: 2-24 letters, no symbols", D.cleanAssistantName(" Ελένη ") === "Ελένη" && D.cleanAssistantName("J") === null && D.cleanAssistantName("<b>x</b>") === null && D.cleanAssistantName("a".repeat(25)) === null);

console.log(failures.length ? `\nFAILURES: ${failures.length}\n${failures.join("\n")}` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length ? 1 : 0);
