-- ============================================================================
-- IOWORK COMMANDS: the status "running", for a screen task.
-- ============================================================================
--
-- A screen task (src/lib/iowork/commands.ts kind "screen_task", the owner's
-- «να ελέγχει όλο τον υπολογιστή», 2026-12-03) is approved once on the
-- computer and then works for minutes, look by look. While it does, the
-- computer reports "running" (src/app/api/iowork/device/result/route.ts),
-- so Pilot's screen can say «ο Pilot χειρίζεται τον υπολογιστή» instead of
-- «περιμένει έγκριση».
--
-- Only the check constraint of 20261204000000_iowork_commands.sql changes:
-- one more allowed value. No row is touched.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.iowork_commands drop constraint if exists iowork_commands_status_check;
--              alter table public.iowork_commands add constraint iowork_commands_status_check
--                check (status in ('pending', 'delivered', 'awaiting_approval', 'done', 'refused', 'failed', 'cancelled', 'expired'));
--              (first set any 'running' row to 'failed')
-- ============================================================================

alter table public.iowork_commands drop constraint if exists iowork_commands_status_check;
alter table public.iowork_commands add constraint iowork_commands_status_check
  check (status in ('pending', 'delivered', 'awaiting_approval', 'running', 'done', 'refused', 'failed', 'cancelled', 'expired'));
