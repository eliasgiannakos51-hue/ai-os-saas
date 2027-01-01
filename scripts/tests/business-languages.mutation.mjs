/*
 * Mutation tests for business-languages.test.mjs.
 *
 * Run: node scripts/tests/business-languages.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const LANG = "src/lib/business/other-languages.ts", WORDS = "src/lib/business/menu-words.ts", SIGN = "src/lib/business/sign.ts", ROUTE = "src/app/api/business/translate/route.ts", CARD = "src/app/b/[slug]/page.tsx", PIECES = "src/app/api/translate/pieces/route.ts";
const MUTANTS = [
  { name: "the links are never translated", file: LANG, from: ", ...p.links.map((l) => l.label)]", to: "]", expect: "every phrase once" },
  { name: "a phrase with no letters is paid for", file: LANG, from: "all.filter((s) => /\\p{L}/u.test(s))", to: "all.filter((s) => s !== undefined)", expect: "every phrase once" },
  { name: "translations of words that are gone stay", file: LANG, from: "    for (const s of phrases) {", to: "    for (const s of Object.keys(given)) {", expect: "a phrase that changed has no translation and its old one is gone" },
  { name: "a chosen language with nothing in it is forgotten", file: LANG, from: "    out[language] = mine;", to: "    if (Object.keys(mine).length) out[language] = mine;", expect: "a chosen language stays chosen" },
  { name: "ten languages", file: LANG, from: "Object.keys(out).length >= MOST_LANGUAGES", to: "false", expect: "it has an end" },
  { name: "a row too long to be written", file: LANG, from: "if (said && left > 0) mine[s] = said;", to: "if (said) mine[s] = said;", expect: "...so that the row in the database can always be written" },
  { name: "a dish with no translation is not on the menu", file: LANG, from: "const to = (s: string) => g[s] ?? s;", to: 'const to = (s: string) => g[s] ?? "";', expect: "the same prices, other words" },
  { name: "a Japanese reads Greek though there is English", file: LANG, from: 'has(page) ? page : has("en") ? "en" : null', to: "has(page) ? page : null", expect: "their own language, else English" },
  { name: "a Greek reads English", file: LANG, from: "  if (spoken(p, page) === page) return null;\n", to: "", expect: "their own language, else English" },
  { name: "the short words go first and cut the long ones", file: LANG, from: ".sort((a, b) => b[0].length - a[0].length)", to: "", expect: "the phrases that are in the words, the longest first" },
  { name: "it may add what is in a dish", file: WORDS, from: "Never add an ingredient, an allergen,", to: "Add", expect: "nothing is added to a dish" },
  { name: "what is already translated is paid again", file: ROUTE, from: "const phrases = missingIn(p, target);", to: "const phrases = [p.name];", expect: "only what is missing is sent" },
  { name: "one language that fails loses them all", file: ROUTE, from: "if (Object.values(other).some((g) => Object.keys(g).length > 0)) return { ok: true, value: other };", to: "if (!failed) return { ok: true, value: other };", expect: "a language that failed takes nothing from the others" },
  { name: "nobody is told that it is a translation", file: CARD, from: "{profile !== card.profile && <p data-testid=\"card-translated\"", to: "{false && <p data-testid=\"card-translated\"", expect: "the card says so to a browser" },
  { name: "a file calls the dish something else", file: PIECES, from: "glossary, known, costs,", to: "glossary, costs,", expect: "translate/pieces/route.ts uses them" },
  { name: "the sign in one way of writing prices", file: SIGN, from: "priceText(x.price, p.currency, l)", to: 'priceText(x.price, p.currency, "el")', expect: "the price as each language writes it" },
  { name: "a table for a language with no words", file: SIGN, from: " && Object.keys(p.other[l]).length > 0", to: "", expect: "a table for each language that has words" },
];

runMutations({ name: "business-languages", gate: "scripts/tests/business-languages.test.mjs", targets: [LANG, WORDS, SIGN, ROUTE, CARD, PIECES], mutants: MUTANTS });
