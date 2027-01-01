-- ============================================================================
-- THE EVENING NOTE (docs/QUEUE.md GO45.4; 2027-01-01): who wants one, at what hour
-- of their own day, and the last evening one went out. Beside the morning's wish,
-- in the same row (20270112000000, src/lib/evening/note.ts).
-- ============================================================================
--
-- OFF UNTIL SOMEBODY TURNS IT ON. `last_evening` is the server's: it is claimed
-- in one statement before a note is made, so two runs never send two.
--
-- BEFORE THIS IS RUN the setting says that it is not ready yet, and the morning
-- note goes on as it was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.morning_notes drop column if exists evening,
--                drop column if exists evening_hour, drop column if exists last_evening;
--              (nobody gets an evening note; the ones that were sent stay in the bell)
-- ============================================================================

alter table public.morning_notes add column if not exists evening boolean not null default false;
alter table public.morning_notes add column if not exists evening_hour smallint not null default 20;
alter table public.morning_notes add column if not exists last_evening date;
alter table public.morning_notes drop constraint if exists morning_notes_evening_hour_check;
alter table public.morning_notes add constraint morning_notes_evening_hour_check check (evening_hour between 17 and 23);

create index if not exists morning_notes_evening_idx on public.morning_notes (evening_hour) where evening;

grant insert (evening, evening_hour), update (evening, evening_hour) on public.morning_notes to authenticated;

comment on column public.morning_notes.evening is 'Whether an evening note is wanted (src/lib/evening/note.ts).';
comment on column public.morning_notes.last_evening is 'The last day an evening note was made for: the server''s alone.';
