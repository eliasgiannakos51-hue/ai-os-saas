-- ============================================================================
-- THE MORNING NOTE (docs/MASTER.md, Part 18 §5.11 and §5.12; 2027-01-01): who
-- wants one, at what hour of their own day, and the last day one went out.
-- ============================================================================
--
-- NOTHING IS IN HERE BUT THE WISH. What a note says is read from the account's
-- own tables at the hour it is sent (src/lib/morning/collect.ts) and is kept in
-- user_notifications as every other bell.
--
-- OFF UNTIL SOMEBODY TURNS IT ON. `last_day` is the server's: it is claimed in
-- one statement before a note is made, so two runs never send two.
--
-- BEFORE THIS IS RUN the setting says that it is not ready yet.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.morning_notes;
--              (nobody gets a morning note; the ones that were sent stay in the bell)
-- ============================================================================

create table if not exists public.morning_notes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  wanted boolean not null default false,
  hour smallint not null default 8 check (hour between 5 and 11),
  timezone text not null default 'Europe/Athens' check (length(timezone) between 1 and 60),
  telegram boolean not null default false,
  last_day date,
  updated_at timestamptz not null default now()
);

create index if not exists morning_notes_wanted_idx on public.morning_notes (hour) where wanted;

alter table public.morning_notes enable row level security;
revoke all on public.morning_notes from anon, authenticated;
grant select, insert (user_id, wanted, hour, timezone, telegram, updated_at), update (user_id, wanted, hour, timezone, telegram, updated_at) on public.morning_notes to authenticated;

drop policy if exists "own_morning_note" on public.morning_notes;
create policy "own_morning_note" on public.morning_notes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
