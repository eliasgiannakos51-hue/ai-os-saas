-- WHO SAID WHAT AND WHEN, KEPT WITH THE MEETING (docs/design/approved/03-Meetings.png,
-- the switch "meeting-stage"). Until now the seconds of each line lived only in the tab
-- that had just transcribed it, and a speaker was a letter for ever.
--
-- lines     [{ who, start, end, text }]: `who` is a number, and the seconds are of the
--           recording. The sound itself is still stored nowhere here.
-- speakers  the names the person gave, by that number; '' until one is given.
-- told      whether the person said, before it was transcribed, that everybody in the
--           recording knows of it.
--
-- RLS: public.meetings has its four own-row policies and its grants already
-- (20261006000000_meetings.sql); new columns fall under them.
--
-- How to undo: alter table public.meetings drop column if exists lines, drop column if
-- exists speakers, drop column if exists told; — the text of each meeting stays in
-- `transcript`, which is written as before.

alter table public.meetings add column if not exists lines jsonb not null default '[]'::jsonb;
alter table public.meetings add column if not exists speakers jsonb not null default '[]'::jsonb;
alter table public.meetings add column if not exists told boolean not null default false;

alter table public.meetings drop constraint if exists meetings_lines_check;
alter table public.meetings add constraint meetings_lines_check
  check (jsonb_typeof(lines) = 'array' and jsonb_typeof(speakers) = 'array');
