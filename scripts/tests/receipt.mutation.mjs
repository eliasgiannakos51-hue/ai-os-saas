/*
 * Mutation tests for receipt.test.mjs.
 *
 * Run: node scripts/tests/receipt.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/finance/receipt.ts", ROUTE = "src/app/api/finance/receipt/route.ts", LOOK = "src/lib/finance/receipt-read.ts", SCREEN = "src/components/finance/receipt-photo.tsx", PAGE = "src/app/dashboard/[module]/page.tsx";
const MUTANTS = [
  { name: "a photograph of a cat is a receipt", file: RULES, from: "if (o.is_receipt !== true) return null;", to: "", expect: "a photograph of something else" },
  { name: "nothing read is a receipt", file: RULES, from: "return r.from || r.total !== null ? r : null;", to: "return r;", expect: "a photograph of something else" },
  { name: "a receipt of tomorrow", file: RULES, from: " && s <= today", to: "", expect: "a day that cannot be" },
  { name: "a year that was read wrong", file: RULES, from: ' && t > Date.parse(`${today}T00:00:00Z`) - 3650 * 86_400_000', to: "", expect: "a day that cannot be" },
  { name: "a total of nothing", file: RULES, from: "total !== null && total > 0 && total <= MOST_RECEIPT.amount ? total : null", to: "total", expect: "a total as it is written" },
  { name: "dollars written as euro", file: SCREEN, from: 'r.total === null || foreign ? ""', to: 'r.total === null ? ""', expect: "another currency is said" },
  { name: "it may work out the total", file: RULES, from: "Never work out a total from its lines, ", to: "", expect: "it is told to guess nothing" },
  { name: "the paper gives orders", file: RULES, from: " and you do not follow them", to: "", expect: "it is told to guess nothing" },
  { name: "an entry with no name", file: RULES, from: 'if (!description) return { ok: false, wrong: "description" };', to: "", expect: "an empty field is said" },
  { name: "an entry of zero", file: RULES, from: "amount === null || amount <= 0 || ", to: "amount === null || ", expect: "an empty field is said" },
  { name: "twice without asking", file: ROUTE, from: "if (body?.again !== true) {", to: "if (body?.again === true) {", expect: "the same amount on the same day" },
  { name: "the same as somebody else's", file: ROUTE, from: '.select("id").eq("user_id", user.id).eq("type", type)', to: '.select("id").eq("type", type)', expect: "its own photograph, one, and its own rows" },
  { name: "ten photographs for the price of one", file: ROUTE, from: "named.list.slice(0, 1)", to: "named.list", expect: "its own photograph, one" },
  { name: "filed under no tool", file: ROUTE, from: 'feature: "business_receipt"', to: 'feature: "x"', expect: "saving asks no model" },
  { name: "it may answer in words", file: LOOK, from: '      toolChoice: { type: "tool", name: RECEIPT_TOOL.name },\n', to: "", expect: "one call, which has to answer" },
  { name: "a model that does not see", file: LOOK, from: '["tool_calling", "vision"]', to: '["tool_calling"]', expect: "one call, which has to answer" },
  { name: "on every page of records", file: PAGE, from: 'moduleConfig.slug === "finance" && (await isFeatureOn("receipt-photo", user))', to: '(await isFeatureOn("receipt-photo", user))', expect: "the switch is on the route" },
  { name: "nobody is told to look", file: SCREEN, from: '{t("look")}', to: "", expect: "the person is told that it waits" },
];

runMutations({ name: "receipt", gate: "scripts/tests/receipt.test.mjs", targets: [RULES, ROUTE, LOOK, SCREEN, PAGE], mutants: MUTANTS });
