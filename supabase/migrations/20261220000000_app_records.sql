-- ============================================================================
-- THE ROWS AN APP KEEPS (2026-12-19, the owner's list of 510: «Δημιουργία
-- εφαρμογών», «συστημάτων κρατήσεων», «εφαρμογών διαχείρισης έργων» —
-- numbers 163-165, 170, 171). docs/APPS-ISOLATION.md §3 layer 1: every row
-- of every app in one table, keyed by app, the content in jsonb.
--
-- Written by src/app/api/apps/[id]/records/route.ts only, which checks the
-- row against the app's own definition first (src/lib/apps/app-records.ts
-- readRecord): only fields the collection declares, each of its own type,
-- required ones present. Read and deleted by the account that owns the app.
--
-- Erased with the app (app_id cascades from user_apps) and with the account
-- (user_id cascades from auth.users).
--
-- How to undo: drop table if exists public.app_records;
--              (every row every app saved is lost; the apps themselves stay)
-- ============================================================================

create table if not exists public.app_records (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.user_apps(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  collection text not null check (char_length(collection) <= 40),
  data jsonb not null check (pg_column_size(data) <= 20000),
  created_at timestamptz not null default now()
);

create index if not exists app_records_app_collection_idx on public.app_records (app_id, collection, created_at desc);
create index if not exists app_records_user_idx on public.app_records (user_id);

alter table public.app_records enable row level security;

drop policy if exists "select_own_app_records" on public.app_records;
create policy "select_own_app_records" on public.app_records
  for select using (auth.uid() = user_id);

drop policy if exists "delete_own_app_records" on public.app_records;
create policy "delete_own_app_records" on public.app_records
  for delete using (auth.uid() = user_id);

revoke insert, update on public.app_records from anon, authenticated;

comment on table public.app_records is
  'The rows each app keeps (bookings, orders, tasks), one row per record, checked against the app definition before it is written (api/apps/[id]/records). Read and deleted by the app owner.';
