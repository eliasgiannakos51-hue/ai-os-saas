-- ============================================================================
-- IOWORK WORK ON A SCHEDULE (2026-12-18, the owner's list «Αυτοματισμοί»:
-- «Να δημιουργεί προγραμματισμένες εργασίες», «Να κάνει καθημερινές
-- αναφορές»). A list of steps the person already confirmed once in IOWork
-- runs again on the days and at the time they chose — «κάθε Δευτέρα 09:00».
--
-- Written by src/app/api/iowork/schedules/route.ts (the person's own
-- schedules, copied from a command of theirs) and read by
-- src/app/api/cron/iowork-schedules/route.ts, which stores a new
-- iowork_commands row for the same computer when next_run_at has come.
-- The steps are checked again (src/lib/iowork/commands.ts readCommand) at
-- every run, and the computer checks them once more, as always.
--
-- How to undo: drop table if exists public.iowork_schedules;
--              (only the schedules are lost; past runs stay in iowork_commands)
-- ============================================================================

create table if not exists public.iowork_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null references public.iowork_devices(id) on delete cascade,
  kind text not null check (char_length(kind) <= 40),
  args jsonb not null default '{}'::jsonb check (pg_column_size(args) <= 1100000),
  summary text not null default '' check (char_length(summary) <= 500),
  -- 0 = Sunday … 6 = Saturday, as JavaScript's getDay().
  days smallint[] not null check (cardinality(days) between 1 and 7),
  at_minute smallint not null check (at_minute between 0 and 1439),
  time_zone text not null default 'Europe/Athens' check (char_length(time_zone) <= 64),
  next_run_at timestamptz not null,
  last_run_at timestamptz,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists iowork_schedules_due_idx on public.iowork_schedules (enabled, next_run_at);
create index if not exists iowork_schedules_user_idx on public.iowork_schedules (user_id, created_at desc);

alter table public.iowork_schedules enable row level security;

drop policy if exists "select_own_iowork_schedules" on public.iowork_schedules;
create policy "select_own_iowork_schedules" on public.iowork_schedules
  for select using (auth.uid() = user_id);

drop policy if exists "delete_own_iowork_schedules" on public.iowork_schedules;
create policy "delete_own_iowork_schedules" on public.iowork_schedules
  for delete using (auth.uid() = user_id);

revoke insert, update on public.iowork_schedules from anon, authenticated;

comment on table public.iowork_schedules is
  'IOWork steps the person confirmed once, run again on chosen days at a chosen time (api/iowork/schedules, api/cron/iowork-schedules). Each run is a new iowork_commands row the computer checks as always.';
