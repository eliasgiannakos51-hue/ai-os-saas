-- ============================================================================
-- A NUMBER THAT IS WATCHED (docs/QUEUE.md DB49.4; 2027-01-01).
-- ============================================================================
--
-- dashboard_alerts: one big number of one of the person's dashboards, the limit
-- they set for it, and whether it was past it the last time it was worked out
-- (src/lib/dashboards/source.ts, api/cron/dashboard-alerts, every quarter of an
-- hour). One for each number. The dashboard goes, its alerts go.
--
-- Read and written by its owner through row level security (api/dashboards/alerts).
--
-- BEFORE THIS IS RUN the button says that a step is missing, and nobody is told
-- about a number. Nothing that is there changes.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.dashboard_alerts;
--              (the dashboards stay; what was watched is forgotten)
-- ============================================================================

create table if not exists public.dashboard_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  canvas_id uuid not null references public.user_canvases(id) on delete cascade,
  tile_id text not null check (char_length(tile_id) between 1 and 40),
  above boolean not null,
  limit_value numeric not null,
  timezone text not null check (char_length(timezone) between 1 and 64),
  passed boolean not null default false,
  last_value numeric,
  checked_at timestamptz,
  told_at timestamptz,
  created_at timestamptz not null default now(),
  unique (canvas_id, tile_id)
);

create index if not exists dashboard_alerts_user_idx on public.dashboard_alerts (user_id);
create index if not exists dashboard_alerts_checked_idx on public.dashboard_alerts (checked_at nulls first);

alter table public.dashboard_alerts enable row level security;

revoke all on public.dashboard_alerts from anon, authenticated;
grant select, insert, update, delete on public.dashboard_alerts to authenticated;

drop policy if exists "select_own_dashboard_alerts" on public.dashboard_alerts;
create policy "select_own_dashboard_alerts" on public.dashboard_alerts
  for select using (auth.uid() = user_id);

-- On one's own dashboard and no other: the account of the dashboard is asked as well.
drop policy if exists "insert_own_dashboard_alerts" on public.dashboard_alerts;
create policy "insert_own_dashboard_alerts" on public.dashboard_alerts
  for insert with check (auth.uid() = user_id and exists (select 1 from public.user_canvases c where c.id = canvas_id and c.user_id = auth.uid()));

drop policy if exists "update_own_dashboard_alerts" on public.dashboard_alerts;
create policy "update_own_dashboard_alerts" on public.dashboard_alerts
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id and exists (select 1 from public.user_canvases c where c.id = canvas_id and c.user_id = auth.uid()));

drop policy if exists "delete_own_dashboard_alerts" on public.dashboard_alerts;
create policy "delete_own_dashboard_alerts" on public.dashboard_alerts
  for delete using (auth.uid() = user_id);

comment on table public.dashboard_alerts is
  'A number of a dashboard that is watched, its limit and whether it was past it when last worked out (api/dashboards/alerts, api/cron/dashboard-alerts).';
