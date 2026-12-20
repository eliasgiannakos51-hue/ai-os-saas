#!/usr/bin/env node
/*
 * LEARN AND CONTRACTS, THE TWO NEW TILES OF 2026-12-20 (the owner's list
 * of 510: the parts that fitted no other square).
 *
 * Learn's promise is that answers are graded by code: a choice by its
 * index, a number within its tolerance, a short answer folded. Contracts'
 * promise is that a quoted clause is in the document word for word, or
 * says that it is not. Both are run here on real inputs, not read from
 * the comments above them; the routes are held to the pipeline every
 * paid maker keeps (switch, hold before the model, charge after).
 *
 * Run: node scripts/tests/learn-contracts.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`);
  }
}
const read = (p) => readFileSync(p, "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const L = await loadTs("src/lib/learn/lesson.ts");
const C = await loadTs("src/lib/contracts/review.ts");

console.log("== 1. Learn: what comes back is checked before it is drawn ==");
const raw = {
  kind: "test",
  title: "Κλάσματα",
  reply: "Δέκα ερωτήσεις.",
  questions: [
    { kind: "choice", q: "1/2 + 1/4 = ;", options: ["3/4", "2/6", "1/6"], answer: 0, why: "Κοινός παρονομαστής 4." },
    { kind: "choice", q: "dangling", options: ["a", "b"], answer: 5, why: "x" },
    { kind: "choice", q: "twins", options: ["Ναι", "ναι"], answer: 0, why: "x" },
    { kind: "number", q: "0,75 ως ποσοστό", answer: 75, tolerance: 0, unit: "%", why: "×100" },
    { kind: "number", q: "no value", answer: "seventy", why: "x" },
    { kind: "short", q: "Πρωτεύουσα της Ελλάδας", accepted: ["Αθήνα", "Athens"], why: "." },
    { kind: "short", q: "nothing accepted", accepted: [], why: "x" },
    { kind: "essay", q: "an opinion", why: "x" },
  ],
};
const lesson = L.readLesson(raw);
check("a test is read", lesson && lesson.kind === "test" && lesson.title === "Κλάσματα");
check("a choice whose answer is not one of its options is dropped", !lesson.questions.some((q) => q.q === "dangling"));
check("a choice with two options that read the same is dropped", !lesson.questions.some((q) => q.q === "twins"));
check("a number with no number is dropped", !lesson.questions.some((q) => q.q === "no value"));
check("a short answer with nothing accepted is dropped", !lesson.questions.some((q) => q.q === "nothing accepted"));
check("a kind of question nobody can grade is dropped", !lesson.questions.some((q) => q.q === "an opinion"));
check(`exactly the three gradable questions are kept (${lesson.questions.length})`, lesson.questions.length === 3);
check("a test with no gradable question is no test", L.readLesson({ kind: "test", title: "x", reply: "", questions: [raw.questions[1]] }) === null);
check("a lesson with no steps is no lesson", L.readLesson({ kind: "lesson", title: "x", reply: "", steps: [] }) === null);
check("a plan with no study day in range is no plan", L.readLesson({ kind: "plan", title: "x", reply: "", weeks: [{ label: "w", days: [{ day: 9, minutes: 30, task: "t" }] }] }) === null);

console.log("\n== 2. Learn: grading is code ==");
const [choice, number, short] = lesson.questions;
check("the right option is right", L.grade(choice, 0) === true);
check("another option is wrong", L.grade(choice, 1) === false);
check("an empty answer is neither", L.grade(choice, null) === null && L.grade(short, "") === null);
check("a number with a comma is read", L.grade(number, "75") === true && L.grade({ ...number, answer: 0.5 }, "0,5") === true);
check("a number outside its tolerance is wrong", L.grade(number, "74") === false && L.grade({ ...number, tolerance: 1 }, "74") === true);
check("words where a number belongs are wrong, not an error", L.grade(number, "πολλά") === false);
check("the unit or a percent sign after a right number is still right", L.grade(number, "75 %") === true && L.grade(number, "75%") === true && L.grade({ ...number, unit: "cm", answer: 12 }, "12 cm") === true);
check("...but another unit is not read as the number", L.grade({ ...number, unit: "cm", answer: 12 }, "12 kg") === false);
check("a short answer is folded: case, accents, punctuation", L.grade(short, "  ΑΘΗΝΑ. ") === true && L.grade(short, "athens") === true);
check("...but a different word is still wrong", L.grade(short, "Αθήναι") === false);

console.log("\n== 3. Learn: a plan becomes a calendar ==");
const plan = L.readLesson({ kind: "plan", title: "Αγγλικά, B2", reply: "", weeks: [{ label: "Εβδομάδα 1", days: [{ day: 1, minutes: 30, task: "Λεξιλόγιο, ταξίδια" }, { day: 3, minutes: 45, task: "Ακρόαση; podcast" }] }, { label: "Εβδομάδα 2", days: [{ day: 2, minutes: 30, task: "Γραφή" }] }] });
const ics = L.planToIcs(plan, new Date(2027, 0, 4), 18);
check("one event per study day", (ics.match(/BEGIN:VEVENT/g) ?? []).length === 3);
check("a calendar file, with CRLF line ends", ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
check("a semicolon in a task is escaped", ics.includes("Ακρόαση\\; podcast"));
check("an event lasts the minutes it says", (() => {
  const s = /DTSTART:(\d{8}T\d{4})/.exec(ics)[1];
  const e = /DTEND:(\d{8}T\d{4})/.exec(ics)[1];
  const m = (x) => +x.slice(9, 11) * 60 + +x.slice(11, 13);
  return m(e) - m(s) === 30;
})());

console.log("\n== 4. Contracts: every quote is checked against the document ==");
const text = "Άρθρο 5. Ο Μισθωτής  οφείλει να καταβάλει\nποινική ρήτρα ίση με έξι (6) μισθώματα σε περίπτωση πρόωρης λύσης.";
const review = C.readReview(
  {
    mode: "review",
    title: "Μισθωτήριο",
    summary: "Μίσθωση κατοικίας.",
    risks: [
      { title: "Ρήτρα", quote: "«ο μισθωτής οφείλει να καταβάλει ποινική ρήτρα ίση με έξι (6) μισθώματα»", why: "Βαριά.", severity: "high", doc: 1 },
      { title: "Invented", quote: "ο εκμισθωτής μπορεί να αυξήσει το μίσθωμα κατά βούληση", why: "x", severity: "medium", doc: 1 },
      { title: "Tiny", quote: "Ο", why: "x", severity: "low", doc: 1 },
      { title: "No reason", quote: "Άρθρο 5", why: "", severity: "high" },
    ],
    dates: [{ what: "Έναρξη", date: "2027-02-01" }, { what: "Λήξη", date: "2027-02-30" }, { what: "Πληρωμή", date: "την 5η κάθε μήνα" }],
  },
  1,
);
const checked = C.checkQuotes(review, [text]);
const find = (t) => checked.risks.find((r) => r.title === t);
check("a quote across a line break, in other quote marks and case, is found", find("Ρήτρα")?.found === true);
check("an invented clause is marked not found", find("Invented")?.found === false);
check("a quote too short to mean anything is not found", find("Tiny")?.found === false);
check("a finding with no reason is dropped", !checked.risks.some((r) => r.title === "No reason"));
check("risks are ordered serious first", checked.risks[0].severity === "high");
check("a quote checked against the wrong document is not found", C.checkQuotes({ ...review, risks: [{ ...review.risks[0], doc: 2 }] }, [text, "άλλο κείμενο"]).risks[0].found === false);
check("a real day is a day; a 30th of February is not", C.isoDay("2027-02-01") === "2027-02-01" && C.isoDay("2027-02-30") === "");
const cal = C.datesToIcs(checked);
check("only real days go to the calendar", (cal.match(/BEGIN:VEVENT/g) ?? []).length === 1 && cal.includes("DTSTART;VALUE=DATE:20270201") && cal.includes("DTEND;VALUE=DATE:20270202"));
check("a review with no summary is no review", C.readReview({ mode: "review", title: "x", summary: "" }, 1) === null);

console.log("\n== 5. the routes keep the pipeline ==");
for (const [file, flag, feature, est, reader] of [
  ["src/app/api/learn/route.ts", "learn-tool", "learn_lesson", "learnLesson", "readLesson("],
  ["src/app/api/contracts/review/route.ts", "contracts-tool", "contract_review", "contractReview", "readReview("],
]) {
  const src = code(read(file));
  const at = (s) => src.indexOf(s);
  check(`${file}: behind ${flag}`, at(`isFeatureOn("${flag}", user)`) > 0 && at(`isFeatureOn("${flag}", user)`) < at("runCompletion("));
  check(`${file}: priced on ${est}`, new RegExp(`estimateForAction\\(\\s*"${est}"`).test(src));
  check(`${file}: the hold before the model, the charge after`, at(`reserveCredits(user.id, estimate.reserveCredits, "${feature}"`) > 0 && at("reserveCredits(") < at("runCompletion(") && at("runCompletion(") < at("settleReservation("));
  check(`${file}: settled as ${feature}`, src.includes(`feature: "${feature}"`));
  check(`${file}: the answer is read before it is sent`, src.lastIndexOf(reader) > at("runCompletion(") && src.lastIndexOf(reader) < at("settleReservation("));
}
const review_ = code(read("src/app/api/contracts/review/route.ts"));
check("the review checks every quote before it answers", /const review = read \? checkQuotes\(read, texts\) : null;/.test(review_));
check("a comparison needs two documents", /mode === "compare" && texts\.length !== 2\) return/.test(review_));
const reader = code(read("src/app/api/contracts/read/route.ts"));
const cshell_raw = code(read("src/components/contracts/contracts-shell.tsx"));
check("reading a file is behind the switch and calls no model", /isFeatureOn\("contracts-tool", user\)/.test(reader) && !/runCompletion|reserveCredits/.test(reader));
check("the file limit said is the one the host enforces (4 MB), on the page and on the server", /const MAX_BYTES = 4 \* 1024 \* 1024;/.test(reader) && /file\.size > 4 \* 1024 \* 1024/.test(cshell_raw));
check("reading a file stores nothing", !/supabase\.from\(|createAdminClient|storage/.test(reader));

console.log("\n== 6. the tiles ==");
const tiles = read("src/lib/nav/all-tools.ts");
check("Learn is the big tile of the Learn heading, behind its switch", /\{ name: "learn", group: "learn", href: "\/dashboard\/learn", ready: true, switch: "learn-tool" \}/.test(tiles));
check("Contracts sits with Ask, behind its switch", /\{ name: "contracts", group: "ask", href: "\/dashboard\/contracts", ready: true, switch: "contracts-tool" \}/.test(tiles));
const shell = code(read("src/components/learn/learn-shell.tsx"));
check("a new answer from the model starts a fresh set of answers", /<QuestionSet key=\{version\}/.test(shell) && /setVersion\(\(v\) => v \+ 1\)/.test(shell));
check("the test page grades with grade(), not with the model", /grade\(q, given\[i\]\)/.test(shell) && !/fetch\([^)]*grade/.test(shell));
const cshell = code(read("src/components/contracts/contracts-shell.tsx"));
check("a quote that was not found says so on the page", /!f\.found \? <span[^>]*>\(\{t\("notFound"\)\}\)<\/span>/.test(cshell));
check("the page says it is not legal advice", /t\("notAdvice"\)/.test(cshell));
check("what the model wrote takes its own direction, so Greek in an Arabic interface reads right", /data-testid="contracts-review" data-mode=\{review\.mode\} dir="auto"/.test(cshell) && /data-testid="learn-work" data-kind=\{lesson\.kind\} dir="auto"/.test(shell));

console.log(`\n${failed ? "FAILURES" : "ALL PASS"}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
