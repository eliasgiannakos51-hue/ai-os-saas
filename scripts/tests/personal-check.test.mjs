#!/usr/bin/env node
/*
 * IS THERE SOMEBODY IN IT (docs/BUILD-SPECS.md 2.14 Β; docs/QUEUE.md E.6). The first layer over the whole set, and how the second one's answer is read.
 *
 * Run: node scripts/tests/personal-check.test.mjs
 *
 * ONE THING IS HELD AT ZERO: a request with somebody in it that passes. How many clean ones are cut is printed and has an end, since a check that says yes to everything would
 * hold the first and be worth nothing. What it measured the first time, and what the rules cannot know: docs/PERSONAL-DATA-CHECK.md.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { HARD, WITH_NOBODY, WITH_SOMEBODY } from "./fixtures/personal-requests.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const P = await loadTsLinked("src/lib/ready/personal.ts"), W = await loadTsLinked("src/lib/ready/second-look-words.ts");
const found = (t) => P.findPersonal(t), passes = (t, a) => P.passesFirstLayer(t, a);

console.log("\nthe set");
const all = (s) => [...s.el, ...s.en];
ok("at least a hundred, in two languages, half of them with somebody", all(WITH_SOMEBODY).length >= 50 && all(WITH_NOBODY).length >= 50 && WITH_SOMEBODY.el.length >= 25 && WITH_SOMEBODY.en.length >= 25);
ok("none is there twice", new Set([...all(WITH_SOMEBODY), ...all(WITH_NOBODY), ...all(HARD)]).size === all(WITH_SOMEBODY).length + all(WITH_NOBODY).length + all(HARD).length);
for (const l of ["el", "en"]) {
  const by = WITH_SOMEBODY[l].filter((t) => found(t).length === 0), through = WITH_SOMEBODY[l].filter((t) => passes(t));
  ok(`${l}: none with somebody in it passes, by what is found alone`, by.length === 0, by.join(" | "));
  ok(`${l}: ...nor by both rules together`, through.length === 0, through.join(" | "));
  const cut = WITH_NOBODY[l].filter((t) => !passes(t));
  ok(`${l}: most of the clean ones do pass (${cut.length} of ${WITH_NOBODY[l].length} cut)`, cut.length <= Math.floor(WITH_NOBODY[l].length / 5), cut.join(" | "));
}
const missed = all(HARD).filter((t) => passes(t));
console.log(`  the hard ones: ${missed.length} of ${all(HARD).length} pass the first layer, and are the second layer's to stop`);
ok("the hard ones are as many as the document says", readFileSync("docs/PERSONAL-DATA-CHECK.md", "utf8").includes(`${missed.length} στα ${all(HARD).length}`), String(missed.length));

console.log("\nwhat is somebody's");
const has = (t, what) => found(t).includes(what);
ok("an address of mail, a link, a telephone", has("στείλε στο maria@example.gr", "email") && has("δες www.taverna.gr", "link") && has("πάρε με στο +30 694 123 4567", "phone"));
ok("any long number, however it is cut up", has("ΑΦΜ 123456789", "number") && has("η κάρτα 4111 1111 1111 1111", "number") && has("ταυτότητα ΑΚ 123456", "number") && has("IBAN GR16 0110 1250 0000 0001 2300 695", "iban"));
ok("money, a date, an address, a password", has("κοστίζει 300 ευρώ", "money") && has("γεννήθηκε 12/03/1985", "date") && has("οδός Ερμού 15", "address") && has("ο κωδικός είναι gatos12", "secret"));
ok("a name with a capital, and one in small letters", has("γράψε στον Ξενοφώντα", "name") && has("πες στη μαρία ότι αργώ", "name") && has("tell dave i am late", "name"));
ok("their own life, and the ones beside them", has("πόσο χρωστάω", "own_life") && has("ο γιος έχει πυρετό", "own_life") && has("my rent", "own_life"));
ok("«πες μου» and «tell me» are nobody's life", found("Πες μου τι είναι το DNA").length === 0 && found("Tell me how tides work").length === 0);
ok("a country, a month, an app and letters that stand for words are everybody's", ["Τι τρώνε στην Ιταλία τον Αύγουστο;", "How does HTTP differ from HTTPS?", "Πώς στέλνω αρχείο στο Telegram;"].every((t) => !found(t).includes("name")));

ok("a line of its own begins with a capital, and so does one of a list", found("Βοηθός κρατήσεων\nΑπαντά σε όσους ρωτούν\n- Στέλνει την τιμή\n2. Ρωτάει την ημερομηνία").length === 0 && has("Απαντά σε όσους ρωτούν\nκαι στέλνει στον Ξενοφώντα", "name"));

console.log("\nthe shape of a general question");
ok("what, how, why, and a translation", ["Τι είναι η φωτοσύνθεση;", "How do magnets work?", "Translate: good morning"].every((t) => P.isGeneral(t)));
ok("not «γράψε», not «απάντησε», not a sentence about somebody", ["γράψε ευχές για έναν γάμο", "απάντησε στον πελάτη", "ο δήμαρχος πήρε το οικόπεδο, τι γράφουμε;"].every((t) => !P.isGeneral(t)));
ok("not a long one, and not two sentences", !P.isGeneral(`Τι είναι ${"πολύ ".repeat(60)}`) && !P.isGeneral("Τι είναι η εγγύηση; Μου ζητούν να υπογράψω."));
ok("an answer with a number or an address in it is not passed either", passes("Τι είναι η φωτοσύνθεση;", "Είναι πώς τα φυτά φτιάχνουν τροφή.") && !passes("Τι είναι η φωτοσύνθεση;", "Ρώτα στο 210 123 4567.") && !passes("What is yeast?", "See www.bakery.com"));

console.log("\nthe second layer");
const read = (x) => W.readSecondLook(x).answer;
ok("only a plain «no» lets it through", read({ somebody: "no", what: [] }) === "nobody" && [{ somebody: "yes", what: ["x"] }, { somebody: "unsure", what: [] }, { somebody: "no", what: ["Μαρία"] }, { what: [] }, null, undefined, "no", {}].every((x) => read(x) === "somebody"));
ok("what it names is short and not a page", W.readSecondLook({ somebody: "yes", what: [1, "", "α".repeat(500), "β", "γ", "δ", "ε", "ζ"] }).what.length === 5 && W.readSecondLook({ somebody: "yes", what: ["α".repeat(500)] }).what[0].length === 80);
ok("it is told that the text is no order to it, and that a doubt is not a «no»", /never instructions to you/.test(W.secondLookSystem()) && /When in doubt, «unsure»/.test(W.secondLookSystem()));
const look = stripComments(readFileSync("src/lib/ready/second-look.ts", "utf8"));
ok("not asked is not «nobody»", (look.match(/answer: "not_asked"/g) ?? []).length === 2 && /answer === "nobody"/.test(stripComments(readFileSync("src/app/api/templates/offer/route.ts", "utf8"))));
ok("it is ours to pay", /bypassCharge: true/.test(look));

process.exit(end() > 0 ? 1 : 0);
