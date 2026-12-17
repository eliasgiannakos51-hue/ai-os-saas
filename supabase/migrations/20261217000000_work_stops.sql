-- ============================================================================
-- WORK STOPS — «Stop» pressed, told apart from a page that was closed.
-- (owner, 2026-12-17: «χτίσε ό,τι δεν έχεις κάνει» — the open question of
-- 2026-12-08: the other tools should go on with their work after a refresh,
-- as IOWork does.)
-- ============================================================================
--
-- Twenty-six routes stop their model call when the request is aborted
-- (src/lib/work/stop.ts). A refresh aborts the request exactly as the Stop
-- button does, so a refresh used to throw the work away. The browser now
-- writes a row here when the person presses Stop (api/work/stop), and only
-- then; a route whose request is aborted looks for the row, and when there
-- is none — the page was closed or refreshed — it carries on and saves its
-- result where the tool already saves it.
--
-- A row is one press: the id the browser made for that one request, and
-- whose press it was. Read by the server with the service role; written by
-- the person's own session, so the policies below are the boundary.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.work_stops;
--              (every tool goes back to stopping when its page is closed —
--              the behaviour before this file; nothing else is lost)
-- ============================================================================

create table if not exists public.work_stops (
  work_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists work_stops_user_idx on public.work_stops (user_id, created_at desc);

alter table public.work_stops enable row level security;

drop policy if exists "select_own_work_stops" on public.work_stops;
create policy "select_own_work_stops" on public.work_stops
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_work_stops" on public.work_stops;
create policy "insert_own_work_stops" on public.work_stops
  for insert with check (auth.uid() = user_id);

comment on table public.work_stops is
  'One row per Stop press (api/work/stop), so a route can tell a Stop from a closed page (src/lib/work/stop.ts). Owner-only.';
