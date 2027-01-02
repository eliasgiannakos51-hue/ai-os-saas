// The month in Finances, against a real PostgreSQL (supabase/migrations/20270116000000_finance_month.sql).
//
// What only a database can say: that a payment is written once whatever is delivered twice, that two people
// may have the same one, and that a category is one of those the screen has.
//
// Run: npm run test:db -- finance-month
//      DATABASE_URL=... node scripts/tests/finance-month.dbtest.mjs
import { execFileSync } from "node:child_process";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const { ok, end } = tally(), { INCOME_KINDS, EXPENSE_KINDS } = await loadTs("src/lib/finance/month.ts");
const sql = (q) => execFileSync("psql", ["-d", DB, "-v", "ON_ERROR_STOP=1", "-tAqF|", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const A = "a1111111-0000-4000-8000-000000000092", B = "b2222222-0000-4000-8000-000000000093";
const as = (who, q) => sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${who}'; ${q}; commit;`);
const refused = (f, why) => { try { f(); return false; } catch (e) { return why.test(String(e.stderr ?? e)); } };
const clean = () => sql(`delete from auth.users where id in ('${A}','${B}');`);
const write = (who, ref, category = "sales") => sql(`insert into public.finance_entries (user_id, description, type, amount, category, source_ref) values ('${who}', 'Πώληση', 'income', 10, ${category ? `'${category}'` : "null"}, ${ref ? `'${ref}'` : "null"})`);

clean();
sql(`insert into auth.users (id, email) values ('${A}', 'month-a@example.com'), ('${B}', 'month-b@example.com')`);
try {
  write(A, "payment:cs_1"); write(A, "payment:cs_1:fee"); write(B, "payment:cs_1");
  ok("a payment is written once, its fee is another entry, and another account may have the same", refused(() => write(A, "payment:cs_1"), /duplicate key/) && sql(`select count(*) from public.finance_entries where user_id = '${A}'`) === "2");
  write(A, null); write(A, null);
  ok("what a person writes is never held to be the same", sql(`select count(*) from public.finance_entries where user_id = '${A}' and source_ref is null`) === "2");
  ok("every category the screen has is taken, none is fine, and another word is not", [...INCOME_KINDS, ...EXPENSE_KINDS].every((k) => { write(A, null, k); return true; }) && (write(A, null, null), true) && refused(() => write(A, null, "fun"), /check/));
  ok("its owner puts one right, and nobody else's", as(A, "with x as (update public.finance_entries set category = 'other_income' where source_ref = 'payment:cs_1' returning 1) select count(*) from x") === "1" && sql(`select category from public.finance_entries where user_id = '${B}'`) === "sales");
  // 20270120000000_receipt_tax.sql: what a receipt says of VAT and who issued it.
  const paper = (vat, number) => sql(`insert into public.finance_entries (user_id, description, type, amount, vat, tax_number) values ('${B}', 'ΔΕΗ', 'expense', 10, ${vat}, ${number}) returning tax_number`);
  ok("a receipt's VAT and tax number, its first zero with it; none of them is fine", paper("1.94", "'090000045'").startsWith("090000045") && (paper("null", "null"), true));
  ok("a VAT of nothing and words for a tax number are not taken", refused(() => paper("0", "null"), /finance_entries_vat_check/) && refused(() => paper("null", "'άγνωστο'"), /finance_entries_tax_number_check/));
  ok("an amount can be put right under its VAT", sql(`update public.finance_entries set amount = 1 where user_id = '${B}' and vat = 1.94 returning amount`).startsWith("1.00"));
} finally {
  clean();
}
process.exit(end() > 0 ? 1 : 0);
