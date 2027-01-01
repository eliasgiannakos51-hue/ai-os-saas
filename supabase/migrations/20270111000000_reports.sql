-- ============================================================================
-- WHAT PEOPLE REPORT (docs/QUEUE.md H41.3, H41.4, CM43.4, AD42.8; 2027-01-01):
-- «Πρόβλημα;» from inside the app, what was wrong with an answer of Chat, and
-- a report of something published, by anybody, with an account or without.
-- One list for the owner, with an answer that goes back. And beside it which
-- accounts asked again and again for what is not made (CM43.5).
-- ============================================================================
--
-- THE SERVER WRITES IT, after its own limits (src/app/api/reports). The one who
-- wrote it reads their own rows and the answer, and changes nothing.
--
-- AN ACCOUNT THAT GOES takes its problems and its answers along. A report of
-- something published carries no account at all, only the address it was asked
-- to be answered at, and that is emptied when the report is closed.
--
-- BEFORE THIS IS RUN «Πρόβλημα;» and the report page say that they are not
-- ready yet, and the Contact page works as it did.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.reports;
--              drop table if exists public.content_refusals;
--              (what was reported and counted goes with them)
-- ============================================================================

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('problem', 'answer', 'content')),
  user_id uuid references auth.users(id) on delete cascade,
  -- Only on a report of something published, and only until it is closed.
  email text not null default '' check (length(email) <= 200),
  reason text not null default '' check (length(reason) <= 30),
  body text not null default '' check (length(body) <= 2000),
  -- The page it is about: a path inside the app, or the published address.
  page text not null default '' check (length(page) <= 300),
  -- An answer of Chat, only when its person ticked that it may be read.
  quoted text not null default '' check (length(quoted) <= 8000),
  picture text not null default '' check (length(picture) <= 300),
  device text not null default '' check (length(device) <= 200),
  reply text not null default '' check (length(reply) <= 2000),
  replied_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists reports_open_idx on public.reports (created_at desc) where closed_at is null;
create index if not exists reports_user_idx on public.reports (user_id);

alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;

drop policy if exists "select_own_reports" on public.reports;
create policy "select_own_reports" on public.reports
  for select using (auth.uid() = user_id);

-- Who, in which tool, for what, and not one word of what was asked. Read by the
-- server for the owner's list, and by no account. Nothing is closed by it.
create table if not exists public.content_refusals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tool text not null check (length(tool) <= 20),
  reason text not null check (length(reason) <= 20),
  created_at timestamptz not null default now()
);

create index if not exists content_refusals_user_idx on public.content_refusals (user_id, created_at desc);

alter table public.content_refusals enable row level security;
revoke all on public.content_refusals from anon, authenticated;
