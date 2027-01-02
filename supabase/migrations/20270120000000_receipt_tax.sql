-- ============================================================================
-- THE VAT AND THE TAX NUMBER THAT A RECEIPT SAYS (docs/QUEUE.md FS47.1;
-- 2027-01-02).
-- ============================================================================
--
-- finance_entries.vat: the VAT that the paper itself says is inside the amount,
-- in euro, as the person left it in the field before pressing «save»
-- (src/lib/finance/receipt.ts). Never worked out from a rate. Empty when the
-- paper does not say it, and for every entry written in words. It is not held to
-- be under the amount here: the amount can be put right later on its own, and that
-- must not fail because of it.
--
-- finance_entries.tax_number: the tax number of whoever issued it, for the
-- accountant's file (src/lib/finance/month.ts).
--
-- BEFORE THIS IS RUN a receipt is read and written as it is today, without the
-- two fields. Nothing that is there changes.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.finance_entries drop column if exists vat;
--              alter table public.finance_entries drop column if exists tax_number;
--              (the entries stay; the VAT and the tax numbers go)
-- ============================================================================

alter table public.finance_entries add column if not exists vat numeric(14, 2);
alter table public.finance_entries add column if not exists tax_number text;

alter table public.finance_entries drop constraint if exists finance_entries_vat_check;
alter table public.finance_entries add constraint finance_entries_vat_check check (vat is null or vat > 0);
alter table public.finance_entries drop constraint if exists finance_entries_tax_number_check;
alter table public.finance_entries add constraint finance_entries_tax_number_check check (tax_number is null or tax_number ~ '^[A-Z0-9]{5,16}$');

comment on column public.finance_entries.vat is 'The VAT that the receipt itself says is inside the amount (src/lib/finance/receipt.ts); null when it does not say.';
comment on column public.finance_entries.tax_number is 'The tax number of whoever issued the receipt (src/lib/finance/receipt.ts).';
