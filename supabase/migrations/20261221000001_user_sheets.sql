-- ============================================================================
-- SHEETS, KEPT (2026-12-19, the owner: «να λειτουργούν», the 510 list's
-- Φύλλα items). Until now a sheet lived only in the open page: a reload
-- lost it. One row per workbook — every sheet's typed cells, exactly as
-- typed («=SUM(B2:B9)», never the shown value), so reopening works every
-- formula out again (src/lib/sheets/engine.ts).
--
-- Written and read by src/app/api/sheets/route.ts and
-- src/app/api/sheets/[id]/route.ts with the person's own client; the books
-- are checked first (src/lib/sheets/saved.ts readBooks).
--
-- The person owns every row: select, insert, update and delete are their
-- own, scoped by auth.uid() — the same shape as user_notes
-- (20261203000000_user_notes.sql).
--
-- How to undo: drop table if exists public.user_sheets;
--              (saved sheets are lost; the tool goes back to forgetting on reload)
-- ============================================================================

create table if not exists public.user_sheets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '' check (char_length(title) <= 120),
  books jsonb not null default '{}'::jsonb check (pg_column_size(books) <= 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_sheets_user_updated_idx on public.user_sheets (user_id, updated_at desc);

alter table public.user_sheets enable row level security;

revoke all on public.user_sheets from anon, authenticated;
grant select, insert, update, delete on public.user_sheets to authenticated;

drop policy if exists "select_own_user_sheets" on public.user_sheets;
create policy "select_own_user_sheets" on public.user_sheets
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_user_sheets" on public.user_sheets;
create policy "insert_own_user_sheets" on public.user_sheets
  for insert with check (auth.uid() = user_id);

drop policy if exists "update_own_user_sheets" on public.user_sheets;
create policy "update_own_user_sheets" on public.user_sheets
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete_own_user_sheets" on public.user_sheets;
create policy "delete_own_user_sheets" on public.user_sheets
  for delete using (auth.uid() = user_id);

comment on table public.user_sheets is
  'Workbooks made in /dashboard/sheets: each sheet''s typed cells (formulas as typed), saved as the person works (api/sheets, api/sheets/[id]).';
