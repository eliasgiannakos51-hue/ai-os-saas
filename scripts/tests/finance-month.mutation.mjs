/*
 * Mutation tests for finance-month.test.mjs.
 *
 * Run: node scripts/tests/finance-month.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULES = "src/lib/finance/month.ts", LOAD = "src/lib/finance/load-month.ts", SALES = "src/lib/finance/sales.ts", ROUTE = "src/app/api/finance/month/route.ts", HOOK = "src/app/api/webhooks/stripe/route.ts", PAY = "src/lib/payments/checkout.ts", PAGE = "src/app/dashboard/[module]/page.tsx";
const MUTANTS = [
  { name: "a short word anywhere", file: RULES, from: "w.length <= 3 ? ` ${said} `.includes(` ${w} `)", to: "w.length <= 3 ? said.includes(w)", expect: "a short word is matched whole" },
  { name: "every income a sale", file: RULES, from: 'told(said, SALES) ? "sales" : "other_income"', to: '"sales"', expect: "what comes in is a sale" },
  { name: "the oldest word wins", file: RULES, from: " && !out.has(key)) out.set", to: ") out.set", expect: "put right once" },
  { name: "what the person said is not asked", file: RULES, from: "category: own ?? learned.get", to: "category: learned.get", expect: "put right once" },
  { name: "all of it is the person's word", file: RULES, from: "guessed: own === null", to: "guessed: false", expect: "it is known which the person has said" },
  { name: "floating point money", file: RULES, from: "entries.reduce((n, e) => n + cents(e.amount), 0) / 100", to: "entries.reduce((n, e) => n + e.amount, 0)", expect: "summed to the cent" },
  { name: "small changes are news", file: RULES, from: ".filter((c) => Math.abs(c.by) >= 5)", to: "", expect: "what changed" },
  { name: "what went away is not said", file: RULES, from: "[...now.shares, ...before.shares]", to: "[...now.shares]", expect: "what changed" },
  { name: "the file's sums cover every kind", file: RULES, from: '=SUMIFS(${range("E")},${range("B")},"${of.replace(/"/g, \'""\')}")`));', to: '=SUM(${range("E")})`));', expect: "its sums are formulas" },
  { name: "what was written becomes a formula", file: RULES, from: 'for (const c of ["A", "C", "G"]) words.add(`${c}${r}`);', to: 'words.add(`A${r}`);', expect: "what somebody wrote is never a formula" },
  { name: "the sums open at nothing", file: RULES, from: 'for (const c of ["A", "C", "G"]) words.add(`${c}${r}`);', to: 'for (const c of ["A", "B", "C", "D"]) words.add(`${c}${r}`);', expect: "its sums are formulas" },
  { name: "the income's VAT among the expenses'", file: RULES, from: 'e.type === type && e.vat !== null', to: 'e.vat !== null', expect: "their VAT added by a formula, once" },
  { name: "two empty columns for everybody", file: RULES, from: "  if (tax) Object.assign(list", to: "  Object.assign(list", expect: "with no receipt the file is as it was" },
  { name: "the first zero is lost", file: RULES, from: 'for (const c of ["A", "C", "G"]) words.add(`${c}${r}`);', to: 'for (const c of ["A", "C"]) words.add(`${c}${r}`);', expect: "the VAT and the tax number of each receipt" },
  { name: "Greenwich's month", file: LOAD, from: "localNow(new Date(iso), timezone).date", to: 'localNow(new Date(iso), "UTC").date', expect: "the month is the person's own" },
  { name: "without the migration no month", file: LOAD, from: "if (said.error && !isMissingColumn(said.error)) throw said.error;", to: "if (said.error) throw said.error;", expect: "before the migration" },
  { name: "dollars written as euro", file: SALES, from: 's.currency.toLowerCase() !== "eur" || ', to: "", expect: "only in euro" },
  { name: "the fee has no number of its own", file: SALES, from: "source_ref: `payment:${s.session}:fee`", to: "source_ref: null", expect: "once each" },
  { name: "sales for everybody", file: SALES, from: '&& (await isFeatureOn("finance-month", data!.user as User))', to: "", expect: "only behind the switch" },
  { name: "a checkout that is not paid is a sale", file: HOOK, from: "          if (!sessionIsPaid(session, event.id)) break;\n", to: "", expect: "a payment is written when the money is there" },
  { name: "renewals go nowhere", file: HOOK, from: 'invoice.billing_reason !== "subscription_cycle" || ', to: "true || ", expect: "a subscription's next months" },
  { name: "twice delivered, twice written", file: PAY, from: "    if (there?.length) return { ok: true };\n", to: "", expect: "the same payment delivered again" },
  { name: "anybody's entry", file: ROUTE, from: '.update({ category: body.category, updated_at: new Date().toISOString() }).eq("id", body.id).eq("user_id", a.userId)', to: '.update({ category: body.category, updated_at: new Date().toISOString() }).eq("id", body.id)', expect: "only their own rows" },
  { name: "any word a category", file: ROUTE, from: 'if (!isCategory(body.category, entry.type as "income" | "expense")) return no("invalid", 400);', to: "", expect: "only a category of its kind" },
  { name: "for everybody", file: PAGE, from: '(await isFeatureOn("finance-month", user)) ? <FinanceMonth', to: "true ? <FinanceMonth", expect: "behind its switch" },
];

runMutations({ name: "finance-month", gate: "scripts/tests/finance-month.test.mjs", targets: [RULES, LOAD, SALES, ROUTE, HOOK, PAY, PAGE], mutants: MUTANTS });
