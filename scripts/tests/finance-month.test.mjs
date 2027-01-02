/*
 * THE MONTH IN FINANCES (docs/QUEUE.md FS47.2, FS47.3 and FS47.5; the switch "finance-month").
 *
 * Run: node scripts/tests/finance-month.test.mjs
 *
 * What a month is made of, what its words are told by, the file for the accountant worked out by our own
 * engine, and the sales that write themselves. On the screen, with a payment Stripe signed:
 * scripts/tests/finance-month.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs, loadTsLinked } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const M = await loadTs("src/lib/finance/month.ts"), { evaluateBook } = await loadTsLinked("src/lib/sheets/engine.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/finance/month/route.ts"), file = code("src/app/api/finance/month/export/route.ts"), load = code("src/lib/finance/load-month.ts"), sales = code("src/lib/finance/sales.ts"), hook = code("src/app/api/webhooks/stripe/route.ts"), pay = code("src/lib/payments/checkout.ts"), refund = code("src/lib/agents/agent-tool-executor.ts"), card = code("src/components/finance/finance-month.tsx"), page = code("src/app/dashboard/[module]/page.tsx"), sql = readFileSync("supabase/migrations/20270116000000_finance_month.sql", "utf8");
const row = (id, description, type, amount, day = "2027-01-05", category = null) => ({ id, description, type, amount, occurred_at: `${day}T10:00:00Z`, created_at: `${day}T10:00:00Z`, category });
const entry = (r, learned = new Map()) => M.toEntry(r, learned, (iso) => iso.slice(0, 10));

console.log("\n== 1. what an entry is for ==");
const SAID = [["ΔΕΗ Δεκεμβρίου", "utilities"], ["Ενοίκιο μαγαζιού", "rent"], ["Μισθός Άννας", "staff"], ["ΕΦΚΑ", "taxes", "staff"], ["Φόρος εισοδήματος", "taxes"], ["Facebook ads", "marketing"], ["βενζίνη", "travel"], ["Επισκευή φούρνου", "equipment"], ["Λογιστής", "services"], ["Αλεύρι από τον μύλο", "goods"], ["Miete Laden", "rent"], ["Facture d’électricité", "utilities"], ["家賃 1月", "rent"], ["إيجار المحل", "rent"], ["电费", "utilities"], ["Κάτι παράξενο", "other"]];
const wrong = SAID.filter(([words, ...may]) => !may.includes(M.categoryOf(words, "expense"))).map(([w]) => [w, M.categoryOf(w, "expense")]);
check("an expense is told by its words, in the language they are in, and what is not known is «other»", wrong.length === 0, wrong);
check("a short word is matched whole: «αναλογικά» is no tax and «Lads» no advertisement", M.categoryOf("Lads dinner", "expense") === "other" && M.categoryOf("αναλογικά", "expense") === "other" && M.categoryOf("VAT", "expense") === "taxes");
check("what comes in is a sale or something else, and never an expense's category", M.categoryOf("Πώληση τούρτας", "income") === "sales" && M.categoryOf("Επιστροφή ενοικίου", "income") === "other_income" && !M.isCategory("rent", "income") && !M.isCategory("sales", "expense") && M.isCategory("rent", "expense"));
const learned = M.learnedFrom([row("1", "Αγορά από Νίκο", "expense", 1, undefined, "goods"), row("2", "αγορά ΑΠΌ νίκο", "expense", 1, undefined, "services"), row("3", "Αγορά από Νίκο", "income", 1, undefined, "goods")]);
check("put right once, the next ones with the same words follow, and the newest word wins", entry(row("4", "ΑΓΟΡΑ ΑΠΟ ΝΙΚΟ", "expense", 5), learned).category === "goods" && entry(row("4", "Αγορά από Νίκο", "expense", 5, undefined, "rent"), learned).category === "rent" && learned.size === 1);
check("it is known which the person has said", entry(row("1", "ΔΕΗ", "expense", 1)).guessed && !entry(row("1", "ΔΕΗ", "expense", 1, undefined, "utilities")).guessed);

console.log("\n== 2. the month ==");
const now = [row("a", "Πώληση", "income", "100.10"), row("b", "Πώληση", "income", 0.2), row("c", "Ενοίκιο", "expense", 40), row("d", "ΔΕΗ", "expense", 30.05), row("e", "ΔΕΗ", "expense", 0.05)].map((r) => entry(r)), before = [row("f", "Ενοίκιο", "expense", 40), row("g", "ΔΕΗ", "expense", 12), row("h", "Λογιστής", "expense", 50), row("i", "Πώληση", "income", 98)].map((r) => entry(r));
const month = M.monthOf(now), was = M.monthOf(before);
check("summed to the cent: in, out and what is left", M.sumOf([{ amount: 0.1 }, { amount: 0.2 }]) === 0.3 && month.income === 100.3 && month.expense === 70.1 && month.left === 30.2, month);
check("the largest first, each with how many", JSON.stringify(month.shares.map((s) => [s.category, s.total, s.count])) === JSON.stringify([["sales", 100.3, 2], ["rent", 40, 1], ["utilities", 30.1, 2]]));
check("what changed: what moved most, what went away too, and nothing under five euro", JSON.stringify(M.changesSince(month, was)) === JSON.stringify([{ category: "services", type: "expense", by: -50 }, { category: "utilities", type: "expense", by: 18.1 }]), M.changesSince(month, was));
check("a month before January is December, and only a month is a month", M.monthBy("2027-01", -1) === "2026-12" && M.monthBy("2026-12", 1) === "2027-01" && M.MONTH.test("2027-01") && !M.MONTH.test("2027-13") && !M.MONTH.test("2027-01-01"));
check("the month is the person's own, and an entry with no day is of the day it was written", /startOf\(`\$\{monthBy\(month, -1\)\}-01`, timezone\)/.test(load) && /localNow\(new Date\(iso\), timezone\)\.date/.test(load) && /and\(occurred_at\.is\.null,created_at\.gte\.\$\{from\},created_at\.lt\.\$\{to\}\)/.test(load) && entry({ ...row("x", "α", "expense", 1), occurred_at: null, created_at: "2027-01-09T10:00:00Z" }).day === "2027-01-09");

console.log("\n== 3. the file for the accountant ==");
const names = Object.fromEntries([...M.INCOME_KINDS, ...M.EXPENSE_KINDS].map((k) => [k, `Κ «${k}» "x"`])), words = { summary: "Σύνοψη", entries: "Εγγραφές d'été", income: "Έσοδα", expense: "Έξοδα", left: "Μένουν", day: "Ημέρα", kind: "Είδος", what: "Τι", category: "Κατηγορία", amount: "Ποσό", note: "Σημείωση", names, vat: "ΦΠΑ", taxNumber: "ΑΦΜ", vatIncome: "ΦΠΑ εσόδων", vatExpense: "ΦΠΑ εξόδων" };
const sheets = M.monthSheets([...now, entry(row("z", "=HYPERLINK(\"http://x\")", "expense", 1))], M.monthOf([...now, entry(row("z", "=HYPERLINK(\"http://x\")", "expense", 1))]), words);
// As lib/sheets/xlsx.ts buildXlsx works it out: a cell that is only words is not read by a formula.
const worth = evaluateBook(sheets.map((s) => ({ name: s.name, data: Object.fromEntries(Object.entries(s.data).filter(([ref]) => !s.text.has(ref))) })));
const shown = (label) => { const ref = Object.keys(sheets[0].data).find((r) => r.startsWith("A") && sheets[0].data[r] === label); return Number(worth[0][`B${ref.slice(1)}`]); };
check("its sums are formulas over the entries, and come to what the screen says", sheets[0].data.B2.startsWith("=SUMIFS(") && shown(names.sales) === 100.3 && shown(names.utilities) === 30.1 && shown("Έσοδα") === 100.3 && shown("Έξοδα") === 71.1 && shown("Μένουν") === 29.2, worth[0]);
check("the entries by day, and what somebody wrote is never a formula", sheets[1].data.A2 === "2027-01-05" && Object.entries(sheets[1].data).every(([ref, v]) => !v.startsWith("=") || sheets[1].text.has(ref)) && /buildXlsx\(monthSheets\(/.test(file));
check("taxes are left to the accountant, on the screen and in the file", /t\("tax"\)/.test(card) && /note: t\("file\.note"\)/.test(file) && ["el", "en", "ar", "zh"].every((l) => { const w = JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).financeMonth; return w.tax.length > 5 && w.file.note.length > 5; }));

// What the receipts say of VAT and who issued them (src/lib/finance/receipt.ts).
const papers = [["p", 30.1, 5.83, "090000045"], ["q", 40, null, ""], ["r", 12.4, 2.4, "094014201"]].map(([id, amount, vat, tax_number]) => entry({ ...row(id, "Χαρτικά", "expense", amount), vat, tax_number }));
const withTax = M.monthSheets(papers, M.monthOf(papers), words), cells = withTax[1].data, said = evaluateBook(withTax.map((s) => ({ name: s.name, data: Object.fromEntries(Object.entries(s.data).filter(([ref]) => !s.text.has(ref))) })));
const vatLine = Object.keys(withTax[0].data).find((r) => withTax[0].data[r] === "ΦΠΑ εξόδων");
check("the VAT and the tax number of each receipt, each in its own column, with its first zero", cells.F1 === "ΦΠΑ" && cells.G1 === "ΑΦΜ" && [2, 3, 4].map((r) => `${cells[`F${r}`] ?? ""}:${cells[`G${r}`] ?? ""}`).sort().join() === "2.4:094014201,5.83:090000045,:" .split(",").sort().join() && [...withTax[1].text].includes("G2"), cells);
check("...their VAT added by a formula, once, for the expenses alone", withTax[0].data[vatLine.replace("A", "B")].startsWith("=SUMIFS(") && Number(said[0][vatLine.replace("A", "B")]) === 8.23 && !Object.values(withTax[0].data).includes("ΦΠΑ εσόδων") && M.vatOf(papers) === 8.23);
check("with no receipt the file is as it was", !("F1" in sheets[1].data) && !Object.values(sheets[0].data).includes("ΦΠΑ εξόδων") && M.vatOf(now) === 0);

console.log("\n== 4. a sale writes itself ==");
check("the payment, its fee, and its refund, once each whatever is delivered twice", /source_ref: `payment:\$\{s\.session\}`/.test(sales) && /source_ref: `payment:\$\{s\.session\}:fee`/.test(sales) && /source_ref: `payment:\$\{s\.session\}:refund`/.test(sales) && /error\.code !== "23505"/.test(sales) && /create unique index if not exists finance_entries_source_idx on public\.finance_entries \(user_id, source_ref\) where source_ref is not null/.test(sql));
check("only in euro, only behind the switch, and it never fails the payment", (sales.match(/s\.currency\.toLowerCase\(\) !== "eur" \|\| s\.amountCents <= 0 \|\| !\(await open\(s\.userId\)\)/g) ?? []).length === 2 && /isFeatureOn\("finance-month", data!\.user/.test(sales) && (sales.match(/catch \(err\)/g) ?? []).length === 2);
check("told by the payment that was written, and by the refund", pay.indexOf("await saleToFinances(") > pay.indexOf('from("payments_transactions").insert(') && /await refundToFinances\(\{ userId, session: String\(tx\.stripe_checkout_session_id\), amountCents: refund\.amount/.test(refund));
const ours = hook.slice(hook.indexOf('session.metadata?.platform === "ionexa_payments"'), hook.indexOf('session.mode === "subscription" && session.subscription) {\n          const subscriptionId'));
check("a payment is written when the money is there, not when the checkout closes", ours.indexOf("if (!sessionIsPaid(session, event.id)) break;") > 0 && ours.indexOf("if (!sessionIsPaid(session, event.id)) break;") < ours.indexOf("await recordPayment("));
check("the same payment delivered again is written once", /eq\("stripe_checkout_session_id", params\.stripeCheckoutSessionId\)\.limit\(1\);\s*if \(there\?\.length\) return \{ ok: true \};/.test(pay));
check("a subscription's next months are sales too", /sold\?\.platform !== "ionexa_payments"\) return false;\s*if \(invoice\.billing_reason !== "subscription_cycle"[\s\S]{0,900}stripeCheckoutSessionId: invoice\.id/.test(hook) && /if \(await recordSoldRenewal\(invoice\)\) break;/.test(hook));

console.log("\n== 5. whose it is ==");
check("only their own rows, and only a category of its kind", (load.match(/\.eq\("user_id", userId\)/g) ?? []).length === 2 && (route.match(/\.eq\("id", body\.id\)\.eq\("user_id", a\.userId\)/g) ?? []).length === 2 && /if \(!isCategory\(body\.category, entry\.type as "income" \| "expense"\)\) return no\("invalid", 400\)/.test(route));
check("before the migration the month is there and only the change is not", /if \(said\.error && !isMissingColumn\(said\.error\)\) throw said\.error;/.test(load) && /ready: !said\.error/.test(load) && /if \(isMissingColumn\(wrong\)\) return no\("not_ready", 503\)/.test(route));
check("no model and no charge", ![route, file, load, sales, card].some((c) => /runCompletion|chargedStep|reserveCredits/.test(c)));
check("behind its switch on the page, the route and the file", /\(await isFeatureOn\("finance-month", user\)\) \? <FinanceMonth /.test(page) && /\(await isFeatureOn\("finance-month", user\)\) \? \{ supabase, userId: user\.id \} : no\("not_enabled", 404\)/.test(route) && /if \(!\(await isFeatureOn\("finance-month", user\)\)\) return/.test(file));
process.exit(end() > 0 ? 1 : 0);
