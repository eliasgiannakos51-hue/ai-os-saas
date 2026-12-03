-- ============================================================================
-- IOWORK COMMANDS — what Pilot asked one computer to do, and what happened.
-- (owner, 2026-12-03: «θέλω το Pilot να κάνει όλο αυτό» — the capability
-- table in docs/IOWORK-SECURITY-PLAN.md §9.)
-- ============================================================================
--
-- One row per named operation (src/lib/iowork/commands.ts IOWORK_COMMAND_KINDS):
-- created by POST /api/iowork/commands (src/app/api/iowork/commands/route.ts)
-- for a computer of the signed-in account, collected by that computer
-- through POST /api/iowork/device/poll (its device token), answered through
-- POST /api/iowork/device/result.
--
-- THE SERVER NEVER DECIDES WHAT RUNS. A row is a request. The desktop app
-- checks it against its own rules (apps/iowork/core) and, for anything that
-- changes something, waits for a press on the computer itself (plan §2,
-- rule 2). So `status` moves pending → delivered → awaiting_approval →
-- done | refused | failed, and only the computer writes the last three.
--
-- Paths are folder LABELS ("Documents/report.pdf"), never full paths: the
-- computer maps a label to a folder the person picked (plan §4).
--
-- The person reads their own rows; nobody writes from a browser — every
-- write is a route with the service role, bound to the user or the device.
-- Rows older than 7 days are removed by the poll route.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.iowork_commands;
--              (only the command history is lost; devices and pairings stay)
-- ============================================================================

create table if not exists public.iowork_commands (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null references public.iowork_devices(id) on delete cascade,
  kind text not null check (char_length(kind) <= 40),
  args jsonb not null default '{}'::jsonb check (pg_column_size(args) <= 1100000),
  summary text not null default '' check (char_length(summary) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'delivered', 'awaiting_approval', 'done', 'refused', 'failed', 'cancelled', 'expired')),
  result jsonb check (result is null or pg_column_size(result) <= 300000),
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  finished_at timestamptz
);

create index if not exists iowork_commands_device_idx on public.iowork_commands (device_id, status, created_at);
create index if not exists iowork_commands_user_idx on public.iowork_commands (user_id, created_at desc);

alter table public.iowork_commands enable row level security;

drop policy if exists "select_own_iowork_commands" on public.iowork_commands;
create policy "select_own_iowork_commands" on public.iowork_commands
  for select using (auth.uid() = user_id);

revoke insert, update, delete on public.iowork_commands from anon, authenticated;

comment on table public.iowork_commands is
  'Named operations Pilot asked a paired computer to do (src/lib/iowork/commands.ts). Requests only: the desktop app checks and asks the person before any change. Written by api/iowork only.';
