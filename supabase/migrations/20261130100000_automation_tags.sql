-- ---------------------------------------------------------------------------
-- AUTOMATION TAGS + FOLDERS (feature #11 from n8n/Zapier/Make comparison).
--
-- A lightweight tagging system: each automation can have multiple tags
-- stored as a JSONB array of strings. No separate table needed — tags
-- are simple labels like "sales", "marketing", "daily", "critical".
--
-- How to check: npm run db:pending
-- How to undo: ALTER TABLE public.automation_flows
--              DROP COLUMN IF EXISTS tags;
-- ---------------------------------------------------------------------------

alter table public.automation_flows
  add column if not exists tags jsonb default '[]'::jsonb;

-- Index for tag-based filtering
create index if not exists idx_automation_flows_tags
  on public.automation_flows using gin (tags);
