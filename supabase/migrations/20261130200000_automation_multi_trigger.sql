-- ---------------------------------------------------------------------------
-- MULTI-TRIGGER support (feature #18 from n8n/Make comparison).
--
-- An automation can fire from multiple triggers: webhook + schedule,
-- email + file upload, etc. The existing start box stays as the primary;
-- this column holds additional triggers as JSONB array.
--
-- How to check: npm run db:pending
-- How to undo: ALTER TABLE public.automation_flows
--              DROP COLUMN IF EXISTS extra_triggers;
-- ---------------------------------------------------------------------------

alter table public.automation_flows
  add column if not exists extra_triggers jsonb default '[]'::jsonb;
