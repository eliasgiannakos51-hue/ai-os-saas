#!/usr/bin/env node
/*
 * THE CHECK FOR PERSONAL DATA CAN GO RED (docs/BUILD-SPECS.md 2.14: «κάθε έλεγχο ιδιωτικότητας τον σπας επίτηδες»). Each of these lets somebody through.
 *
 * Run: node scripts/tests/personal-check.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const P = "src/lib/ready/personal.ts", W = "src/lib/ready/second-look-words.ts", L = "src/lib/ready/second-look.ts";
const MUTANTS = [
  { name: "an address of mail is nothing", file: P, from: '["email", /[^\\s@<>]+@[^\\s@<>]+\\.[a-z]{2,}/iu],', to: "", expect: "an address of mail, a link, a telephone" },
  { name: "a long number is nothing", file: P, from: '["number", /\\d(?:[\\s.\\-/]?\\d){5,}/u],', to: "", expect: "any long number, however it is cut up" },
  { name: "money is nothing", file: P, from: "[€$£¥]\\s?\\d|\\d[\\d.,]*\\s?(?:€", to: "¤\\d|¤(?:€", expect: "money, a date, an address, a password" },
  { name: "a name needs its capital", file: P, from: 'if (isName(w.fold)) found.add("name");', to: "", expect: "a name with a capital, and one in small letters" },
  { name: "a capital letter says nothing", file: P, from: 'if (upper && !w.starts && !short && w.raw !== "I" && !isEverybodys(w.fold)) found.add("name");', to: "", expect: "a name with a capital, and one in small letters" },
  { name: "their own life is anybody's", file: P, from: 'if (own.has(w.fold) || roles.has(w.fold)) found.add("own_life");', to: "", expect: "their own life, and the ones beside them" },
  { name: "«πες μου» is a life", file: P, from: 'const plain = text.replace(ASKING, " ");', to: "const plain = text;", expect: "«πες μου» and «tell me» are nobody's life" },
  { name: "every capital is somebody", file: P, from: "&& !isEverybodys(w.fold)", to: "", expect: "a country, a month, an app and letters that stand for words are everybody's" },
  { name: "any sentence is a general question", file: P, from: "&& GENERAL.test(clean) &&", to: "&&", expect: "not «γράψε», not «απάντησε», not a sentence about somebody" },
  { name: "a story with a question in it is a general question", file: P, from: ' && !/[.!?;]\\s+\\S/u.test(clean.replace(/[:：]\\s.*$/u, ""))', to: "", expect: "not a long one, and not two sentences" },
  { name: "the answer is not read", file: P, from: ' && findPersonal(answer).filter((f) => f !== "name" && f !== "own_life").length === 0', to: "", expect: "an answer with a number or an address in it is not passed either" },
  { name: "«unsure» lets it through", file: W, from: 'r.somebody === "no" && what.length === 0', to: 'r.somebody !== "yes" && what.length === 0', expect: "only a plain «no» lets it through" },
  { name: "what it names beside a «no» is passed over", file: W, from: 'r.somebody === "no" && what.length === 0', to: 'r.somebody === "no"', expect: "only a plain «no» lets it through" },
  { name: "a model that did not answer found nobody", file: L, from: 'return { answer: "not_asked", what: [] }; }', to: 'return { answer: "nobody", what: [] }; }', expect: "not asked is not «nobody»" },
  { name: "its person pays for it", file: L, from: "bypassCharge: true", to: "bypassCharge: false", expect: "it is ours to pay" },
];

runMutations({ name: "personal-check", gate: "scripts/tests/personal-check.test.mjs", targets: [P, W, L], mutants: MUTANTS });
