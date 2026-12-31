-- ============================================================================
-- THE ASSISTANT'S REMINDERS RING WITH THE PAGE CLOSED (the owner, 2026-12-31:
-- «κάντα όλα», after «υπενθυμίσεις στο κινητό με κλειστή σελίδα»).
--
-- One column on assistant_tasks (20261231000000_assistant_tasks.sql, which has
-- to be run first): when a task's reminder was sent. The cron
-- src/app/api/cron/assistant-reminders/route.ts reads the tasks whose spoken
-- hour has come and that have not been sent, marks them here and sends the
-- notification, so each one is said once.
--
-- NO CLIENT WRITES IT: the signed-in role keeps update on the columns the
-- Assistant changes and loses it on this one, so a page cannot silence or
-- repeat a reminder behind the cron's back.
--
-- BEFORE IT IS RUN the cron finds no column, sends nothing and says
-- `not_ready`; reminders still ring in an open page as before.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.assistant_tasks drop column if exists reminded_at;
--              grant update on public.assistant_tasks to authenticated;
-- ============================================================================

alter table public.assistant_tasks add column if not exists reminded_at timestamptz;

create index if not exists assistant_tasks_ring_idx
  on public.assistant_tasks (due_at)
  where timed and not done and reminded_at is null;

revoke update on public.assistant_tasks from authenticated;
grant update (title, due_at, timed, done, done_at) on public.assistant_tasks to authenticated;
