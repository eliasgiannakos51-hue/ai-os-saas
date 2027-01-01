/*
 * A MEETING TELLS THE CONTACT (docs/MASTER.md, Part 18 §4.3; the switch "meeting-contact").
 *
 * Run: node scripts/tests/meeting-contact.test.mjs
 *
 * Who is offered, what is put in front of the person, and that nothing that was there is lost. Pressed in the
 * built app: scripts/tests/meeting-contact.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const M = await loadTs("src/lib/meetings/meeting-contact.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/meetings/[id]/contact/route.ts"), panel = code("src/components/meetings/meeting-contact.tsx"), stage = code("src/components/meetings/meeting-stage.tsx"), page = code("src/app/dashboard/meetings/page.tsx");
const C = (id, lead_name, s = "new") => ({ id, lead_name, stage: s });

console.log("\n== 1. who it was with ==");
const all = [C("1", "Ελένη Μαυρίδου"), C("2", "Νίκος Παπαδόπουλος"), C("3", "Café Löwe GmbH")];
const first = (said) => M.contactsFor(said, all).filter((c) => c.named).map((c) => c.id).join();
check("a name as it is bent in a sentence", first("Μίλησα με τον Νίκο Παπαδόπουλο για την προσφορά") === "2" && first("Η πρόταση της κυρίας Μαυρίδου") === "1", [first("Μίλησα με τον Νίκο Παπαδόπουλο"), first("της κυρίας Μαυρίδου")]);
check("in capitals, without accents, in another script", first("ΠΑΠΑΔΟΠΟΥΛΟΣ: ΣΥΜΦΩΝΩ") === "2" && first("we met Löwe at the café") === "3" && M.contactsFor("今日は田中商店さんと話した", [C("j", "田中商店株")]).length === 1 && M.contactsFor("اجتماع مع محمود الخطيب", [C("a", "محمود الخطيب")])[0].named);
check("the one named with most of its name is on top, and nobody is left out", M.contactsFor("Νίκος Μαυρίδης και Νίκος Παπαδόπουλος", [C("x", "Νίκος Αλλος"), ...all]).map((c) => c.id)[0] === "2" && M.contactsFor("", all).map((c) => c.id).join() === "1,2,3");
check("a short word names nobody", !M.contactsFor("με την ΑΕ και τον Άρη", [C("s", "Άρη ΑΕ")])[0].named);

console.log("\n== 2. what goes in the card ==");
const note = M.noteFor({ title: "Προσφορά για γάμο", day: "3 Ιαν", summary: "Θέλει δύο δωμάτια. Το μπάτζετ είναι 400 €. Ρώτησε για πρωινό. Θα το σκεφτεί.", actions: [{ who: "Μαρία", what: "στέλνει προσφορά", when: "ως την Τετάρτη" }, { who: null, what: "κράτηση αίθουσας", when: null }] });
check("the day, the title, the first sentences and what was agreed", note === "3 Ιαν · Προσφορά για γάμο\nΘέλει δύο δωμάτια. Το μπάτζετ είναι 400 €. Ρώτησε για πρωινό.\n- Μαρία: στέλνει προσφορά (ως την Τετάρτη)\n- κράτηση αίθουσας", note);
check("with no summary it is still a note, and it has an end", M.noteFor({ title: "Α", day: "1", summary: null, actions: [] }) === "1 · Α" && M.noteFor({ title: "Α", day: "1", summary: "λ".repeat(9_000), actions: [] }).length === M.MAX_NOTE);
check("what the card said stays under it, whole", M.withNote("Παλιό σχόλιο\nδύο γραμμές", "Νέο") === "Νέο\n\nΠαλιό σχόλιο\nδύο γραμμές" && M.withNote(null, " Νέο ") === "Νέο" && M.withNote("Παλιό", "  ") === "Παλιό");
check("pressed twice it is written once", M.withNote(M.withNote("Παλιό", "Νέο"), "Νέο") === "Νέο\n\nΠαλιό" && M.withNote("Νέο", "Νέο") === "Νέο");
check("somebody new is «met», and nobody goes back", M.stageAfter("new") === "meeting" && M.stageAfter("contacted") === "meeting" && M.stageAfter(null) === "meeting" && ["meeting", "proposal", "won", "lost"].every((s) => M.stageAfter(s) === null));

console.log("\n== 3. nothing by itself, and nobody else's ==");
check("both switches, on the route and on the screen", /!\(await isFeatureOn\("meeting-contact", user\)\) \|\| !\(await isFeatureOn\("finance-sales", user\)\)\) return no\("not_enabled", 404\)/.test(route) && /contact=\{\(await isFeatureOn\("meeting-contact", user\)\) && \(await isFeatureOn\("finance-sales", user\)\)\}/.test(page) && /\.\.\.\(contact \? \[\{ id: "contact"/.test(stage));
check("the meeting and the contact are both theirs", /from\("meetings"\)\.select\("id, title, transcript, summary"\)\.eq\("id", id\)\.eq\("user_id", user\.id\)/.test(route) && (route.match(/\.eq\("id", body!\.leadId as string\)\.eq\("user_id", a\.userId\)/g) ?? []).length === 2 && /select\("id, lead_name, stage"\)\.eq\("user_id", a\.userId\)/.test(route));
check("no model and no charge", ![route, panel].some((c) => /runCompletion|chargedStep|reserveCredits/.test(c)));
check("the words are in a field, and go only with a press", /<textarea data-testid="meeting-contact-note" value=\{note\}/.test(panel) && /onClick=\{\(\) => void write\(\)\}/.test(panel) && (panel.match(/write\(\)/g) ?? []).length === 2);
check("between two that are named, the person says which", /all\.filter\(\(c\) => c\.named\)\.length === 1\) setChosen\(all\[0\]\.id\)/.test(panel));
check("no reminder leaves the one there was", /const now = new Date\(\)\.toISOString\(\), remind = reminder\.at \? \{ remind_at: reminder\.at, reminded_at: null \} : \{\};/.test(route));
process.exit(end() > 0 ? 1 : 0);
