-- ============================================================================
-- HOW BUSY THE CONNECTED COMPUTER IS (the owner, 2026-12-31: processor and
-- memory on the Assistant's screen, as in his pictures).
--
-- Two columns on iowork_devices: the last reading the IOWork app sent — five
-- numbers: processor, memory used and total, disk free and total
-- (load.rs in the IOWork agent crate, apps/iowork/agent) — and when. Only the last is kept, so there
-- is no history of what a computer was doing.
--
-- Written by the service role alone (src/app/api/iowork/device/poll/route.ts):
-- 20261031000000_iowork_devices.sql already took insert and update from the
-- signed-in role, and its select policy lets the person read their own row.
--
-- BEFORE IT IS RUN the app's reading is dropped and the Assistant shows no
-- processor and no memory, as before.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.iowork_devices drop column if exists load, drop column if exists load_at;
-- ============================================================================

alter table public.iowork_devices add column if not exists load jsonb;
alter table public.iowork_devices add column if not exists load_at timestamptz;
