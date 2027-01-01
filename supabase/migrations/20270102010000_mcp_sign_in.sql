-- ============================================================================
-- AN APP CONNECTED BY SIGNING IN TO IT, AND WHAT EACH APP WAS ASKED (the
-- owner's «12. CONNECT: ΝΕΑ ΟΘΟΝΗ», 2027-01-02;
-- docs/design/approved/02-Connect.png).
--
--   1. mcp_servers.oauth_encrypted — what it takes to keep a signed-in
--      connection alive and to end it: the refresh token and where to send it
--      (src/lib/mcp/oauth.ts). Encrypted with the person's own binding, as the
--      access token beside it is, and readable by the service role alone.
--   2. mcp_servers.activity — the last twenty things the app was asked:
--      when, which of its tools, whether the person pressed for it, whether it
--      worked. Never what was sent or what came back.
--
-- BEFORE IT IS RUN apps are connected by address and token as before, and
-- signing in to one says it could not be stored.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.mcp_servers drop column if exists oauth_encrypted;
--              alter table public.mcp_servers drop column if exists activity;
--              (an app that was signed in to stops working when its access runs out;
--              it is connected again from the same page)
-- ============================================================================

alter table public.mcp_servers add column if not exists oauth_encrypted text;
alter table public.mcp_servers add column if not exists activity jsonb not null default '[]'::jsonb;

alter table public.mcp_servers drop constraint if exists mcp_servers_activity_check;
alter table public.mcp_servers add constraint mcp_servers_activity_check
  check (jsonb_typeof(activity) = 'array' and jsonb_array_length(activity) <= 20);

-- The account reads its activity. It never reads oauth_encrypted: select is
-- granted column by column (20261026000000_mcp_servers.sql), and this one is not.
grant select (activity) on public.mcp_servers to authenticated;
