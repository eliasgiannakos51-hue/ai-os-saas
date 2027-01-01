-- ============================================================================
-- WHERE A REMINDER OPENS (the owner's «5. POSTS: ΝΕΑ ΟΘΟΝΗ», 2027-01-01: an
-- approved post rings at its hour). A reminder made by another tool carries
-- the page it is about, so a press on the notification opens the post with its
-- text ready to copy, instead of the Assistant's day.
--
-- One column on assistant_tasks (20261231000000_assistant_tasks.sql, which has
-- to be run first), written when the row is made
-- (src/app/api/posts/[id]/route.ts) and read by the cron
-- src/app/api/cron/assistant-reminders/route.ts. Only this app's own pages: the
-- check refuses anything that is not under /dashboard/.
--
-- BEFORE IT IS RUN the reminder is made without it and opens the Assistant's day.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.assistant_tasks drop column if exists url;
-- ============================================================================

alter table public.assistant_tasks add column if not exists url text;

alter table public.assistant_tasks drop constraint if exists assistant_tasks_url_check;
alter table public.assistant_tasks add constraint assistant_tasks_url_check
  check (url is null or (url like '/dashboard/%' and length(url) <= 300));
