-- ============================================================================
-- YOUR WEEK, IN CHAT (docs/BUILD-SPECS.md 3Γ Εβδομάδα, scenarios 1 to 4; 2027-01-02): who wants
-- it, on which day and at what hour of their own, and the last one that went out.
-- ============================================================================
--
-- NOTHING IS IN HERE BUT THE WISH, as with the morning and the evening
-- (20270112000000_morning_notes.sql). What a week says is read from the account's own tables
-- when it is sent (src/lib/week/send.ts) and is a message of a talk in Chat, which the person
-- may answer, and delete as every other.
--
-- OFF UNTIL SOMEBODY TURNS IT ON. `last_week` and `week_talk` are the server's.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.morning_notes drop column if exists weekly,
--                drop column if exists weekly_day, drop column if exists weekly_hour,
--                drop column if exists last_week, drop column if exists week_talk;
--              (nobody gets a week; the ones that were sent stay in Chat)
-- ============================================================================

alter table public.morning_notes add column if not exists weekly boolean not null default false;
alter table public.morning_notes add column if not exists weekly_day smallint not null default 1;
alter table public.morning_notes add column if not exists weekly_hour smallint not null default 9;
alter table public.morning_notes add column if not exists last_week date;
alter table public.morning_notes add column if not exists week_talk uuid references public.chat_conversations(id) on delete set null;
alter table public.morning_notes drop constraint if exists morning_notes_weekly_check;
alter table public.morning_notes add constraint morning_notes_weekly_check check (weekly_day between 0 and 6 and weekly_hour between 5 and 22);

create index if not exists morning_notes_weekly_idx on public.morning_notes (weekly_day, weekly_hour) where weekly;

grant insert (weekly, weekly_day, weekly_hour), update (weekly, weekly_day, weekly_hour) on public.morning_notes to authenticated;

comment on column public.morning_notes.weekly is 'Whether the week is wanted as a message in Chat (src/lib/week/note.ts). 0 is Sunday in weekly_day.';
comment on column public.morning_notes.last_week is 'The last day a week was made for: the server''s alone.';
