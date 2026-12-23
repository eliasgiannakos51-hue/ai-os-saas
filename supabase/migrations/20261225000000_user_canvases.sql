-- ============================================================================
-- WHITEBOARDS AND DASHBOARDS, KEPT (2026-12-23; the owner's specifications
-- 49 and 50, and his message of that day, «na telioseis to ionexa»). One
-- row per board; its kind in
-- a column, so the two tools share one table and one pair of routes:
-- src/app/api/canvases/route.ts and src/app/api/canvases/[id]/route.ts,
-- with the person's own client. What is stored is re-read first
-- (src/lib/canvases/saved.ts readContent).
--
-- The person owns every row: select, insert, update and delete are their
-- own, scoped by auth.uid() — the same shape as user_sheets
-- (20261221000001_user_sheets.sql).
--
-- One switch opened to everyone here: 'avatars-tool' (it needs no table;
-- the owner's standing answer for new switches, 2026-12-19: «Ναι, για
-- όλους»), as pressing «everyone» on /dashboard/system-health would.
-- 'whiteboard-tool' and 'dashboards-tool' are NOT opened: their queue rows
-- (docs/QUEUE.md DB49.1, WB50.1) carry a STOP-GATE — a screenshot, and a
-- stop until he says «εγκρίνω». They start at him and the test account
-- (src/lib/flags/flags.ts), and he opens them on /dashboard/system-health.
--
-- How to undo: drop table if exists public.user_canvases;
--              delete from public.feature_flags where key = 'avatars-tool';
--              (saved boards are lost; the Avatars tile goes back to the owner and the test account)
-- ============================================================================

create table if not exists public.user_canvases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('whiteboard', 'dashboard')),
  title text not null default '' check (char_length(title) <= 120),
  content jsonb not null default '{}'::jsonb check (pg_column_size(content) <= 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_canvases_user_kind_updated_idx on public.user_canvases (user_id, kind, updated_at desc);

alter table public.user_canvases enable row level security;

revoke all on public.user_canvases from anon, authenticated;
grant select, insert, update, delete on public.user_canvases to authenticated;

drop policy if exists "select_own_user_canvases" on public.user_canvases;
create policy "select_own_user_canvases" on public.user_canvases
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_user_canvases" on public.user_canvases;
create policy "insert_own_user_canvases" on public.user_canvases
  for insert with check (auth.uid() = user_id);

drop policy if exists "update_own_user_canvases" on public.user_canvases;
create policy "update_own_user_canvases" on public.user_canvases
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete_own_user_canvases" on public.user_canvases;
create policy "delete_own_user_canvases" on public.user_canvases
  for delete using (auth.uid() = user_id);

comment on table public.user_canvases is
  'Whiteboards (/dashboard/whiteboard) and dashboards (/dashboard/dashboards), saved as the person works (api/canvases, api/canvases/[id]).';

insert into public.feature_flags (key, audience, updated_at, updated_by)
values
  ('avatars-tool', 'everyone', now(), 'migration 20261225000000')
on conflict (key) do update
  set audience = excluded.audience,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;
