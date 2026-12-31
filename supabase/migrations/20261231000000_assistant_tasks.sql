-- ============================================================================
-- THE ASSISTANT'S TASKS AND REMINDERS (the owner, 2026-12-31: «Σημερινές
-- Εργασίες», «Υπενθυμίσεις», on his three pictures).
--
-- One row per task a person says or types to the Assistant: a title, a day or
-- an hour if they said one, and whether it is done. No existing table fits:
-- meeting_actions belong to a meeting, ai_missions hold a plan the AI wrote,
-- user_notes are documents.
--
-- BEFORE IT IS RUN the Assistant keeps the tasks on the device and says so
-- (components/assistant/use-tasks.ts); once it has run, the first visit sends
-- them here and nothing is lost.
--
-- The person owns every row: select, insert, update and delete are their own,
-- scoped by auth.uid(). `timed` says the hour in due_at was spoken, not filled
-- in, so only those ring.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.assistant_tasks;
--              (only the Assistant's tasks are lost; nothing else reads it)
-- ============================================================================

create table if not exists public.assistant_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  due_at timestamptz,
  timed boolean not null default false,
  done boolean not null default false,
  done_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.assistant_tasks drop constraint if exists assistant_tasks_title_check;
alter table public.assistant_tasks add constraint assistant_tasks_title_check
  check (length(title) between 1 and 200);

create index if not exists assistant_tasks_user_due_idx
  on public.assistant_tasks (user_id, done, due_at);

alter table public.assistant_tasks enable row level security;

revoke all on public.assistant_tasks from anon, authenticated;
grant select, insert, update, delete on public.assistant_tasks to authenticated;

drop policy if exists "select_own_assistant_tasks" on public.assistant_tasks;
create policy "select_own_assistant_tasks" on public.assistant_tasks
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_assistant_tasks" on public.assistant_tasks;
create policy "insert_own_assistant_tasks" on public.assistant_tasks
  for insert with check (auth.uid() = user_id);

drop policy if exists "update_own_assistant_tasks" on public.assistant_tasks;
create policy "update_own_assistant_tasks" on public.assistant_tasks
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete_own_assistant_tasks" on public.assistant_tasks;
create policy "delete_own_assistant_tasks" on public.assistant_tasks
  for delete using (auth.uid() = user_id);
