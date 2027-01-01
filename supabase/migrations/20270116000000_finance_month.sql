-- ============================================================================
-- THE MONTH, BY CATEGORY, AND SALES THAT WRITE THEMSELVES (docs/QUEUE.md FS47.2
-- and FS47.3; 2027-01-01).
-- ============================================================================
--
-- finance_entries.category: what an entry is for, when the person has said it.
-- Empty means that it is read from its words each time (src/lib/finance/month.ts).
--
-- finance_entries.source_ref: where an entry came from by itself: a payment that
-- went through on Ionexa Payments, its fee, or its refund
-- (src/lib/finance/sales.ts). One of each for each payment, whatever is
-- delivered twice. Empty for everything a person wrote.
--
-- BEFORE THIS IS RUN the month is shown, a category cannot be changed, and no
-- sale writes itself. Nothing that is there changes.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop index if exists public.finance_entries_source_idx;
--              alter table public.finance_entries drop column if exists source_ref;
--              alter table public.finance_entries drop column if exists category;
--              (the entries stay; what was said of their category goes)
-- ============================================================================

alter table public.finance_entries add column if not exists category text;
alter table public.finance_entries add column if not exists source_ref text;

alter table public.finance_entries drop constraint if exists finance_entries_category_check;
alter table public.finance_entries add constraint finance_entries_category_check
  check (category is null or category in ('sales', 'other_income', 'goods', 'rent', 'utilities', 'staff', 'taxes', 'marketing', 'travel', 'equipment', 'services', 'other'));
alter table public.finance_entries drop constraint if exists finance_entries_source_check;
alter table public.finance_entries add constraint finance_entries_source_check
  check (source_ref is null or char_length(source_ref) between 1 and 120);

create unique index if not exists finance_entries_source_idx on public.finance_entries (user_id, source_ref) where source_ref is not null;

comment on column public.finance_entries.category is 'What it is for, when the person has said it; null is read from its words (src/lib/finance/month.ts).';
comment on column public.finance_entries.source_ref is 'The payment it came from by itself: payment:<session>, payment:<session>:fee or payment:<session>:refund (src/lib/finance/sales.ts); null when a person wrote it.';
