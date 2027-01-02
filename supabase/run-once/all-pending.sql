-- ============================================================================
-- ΟΛΑ ΤΑ MIGRATIONS ΠΟΥ ΠΕΡΙΜΕΝΟΥΝ, ΣΕ ΕΝΑ ΑΡΧΕΙΟ (52, από 20261208000000).
-- Επικόλλησέ το όλο στο Supabase SQL editor και πάτα Run, μία φορά.
-- Τρέχει όλο ή τίποτα (begin … commit). Στο τέλος βγαίνει ένας πίνακας:
-- μία γραμμή ανά migration, με «ok» δίπλα σε όσα είναι πια στη βάση.
-- Αν κάποιο είχε τρέξει ήδη, δεν πειράζει: κάθε αρχείο τρέχει και δεύτερη φορά.
--
-- Φτιάχνεται από το scripts/db/bundle-pending.mjs· μην το διορθώνεις με το χέρι.
-- ============================================================================

begin;

-- ───────────────────────────── 20261208000000_iowork_chats.sql ─────────────────────────────
-- ============================================================================
-- IOWORK CHATS — the IOWork conversations, kept with their history.
-- (owner, 2026-12-08: «μετά να είναι σαν chat αυτό, με το history».)
-- ============================================================================
--
-- One row per conversation on the IOWork page (src/components/pilot/
-- pilot-shell.tsx): its title and its messages as the page shows them,
-- including what each computer job answered. Read and written by
-- api/iowork/chats (src/app/api/iowork/chats/route.ts and [id]/route.ts),
-- with the person's own session, so the policies below are the whole
-- boundary: a person reads and writes their own rows and nothing else.
--
-- The messages carry what the jobs answered, so a job's result outlives
-- its iowork_commands row (the poll route clears those after 7 days).
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.iowork_chats;
--              (only the IOWork conversation history is lost; the page
--              keeps working on the conversation open in this browser)
-- ============================================================================

create table if not exists public.iowork_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'IOWork' check (char_length(title) <= 200),
  messages jsonb not null default '[]'::jsonb check (pg_column_size(messages) <= 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists iowork_chats_user_idx on public.iowork_chats (user_id, updated_at desc);

alter table public.iowork_chats enable row level security;

drop policy if exists "select_own_iowork_chats" on public.iowork_chats;
create policy "select_own_iowork_chats" on public.iowork_chats
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_iowork_chats" on public.iowork_chats;
create policy "insert_own_iowork_chats" on public.iowork_chats
  for insert with check (auth.uid() = user_id);

drop policy if exists "update_own_iowork_chats" on public.iowork_chats;
create policy "update_own_iowork_chats" on public.iowork_chats
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete_own_iowork_chats" on public.iowork_chats;
create policy "delete_own_iowork_chats" on public.iowork_chats
  for delete using (auth.uid() = user_id);

comment on table public.iowork_chats is
  'IOWork conversations with their history (src/components/pilot/pilot-shell.tsx), owner-only. Written by api/iowork/chats with the person''s own session.';

-- ───────────────────────────── 20261217000000_work_stops.sql ─────────────────────────────
-- ============================================================================
-- WORK STOPS — «Stop» pressed, told apart from a page that was closed.
-- (owner, 2026-12-17: «χτίσε ό,τι δεν έχεις κάνει» — the open question of
-- 2026-12-08: the other tools should go on with their work after a refresh,
-- as IOWork does.)
-- ============================================================================
--
-- Twenty-six routes stop their model call when the request is aborted
-- (src/lib/work/stop.ts). A refresh aborts the request exactly as the Stop
-- button does, so a refresh used to throw the work away. The browser now
-- writes a row here when the person presses Stop (api/work/stop), and only
-- then; a route whose request is aborted looks for the row, and when there
-- is none — the page was closed or refreshed — it carries on and saves its
-- result where the tool already saves it.
--
-- A row is one press: the id the browser made for that one request, and
-- whose press it was. Read by the server with the service role; written by
-- the person's own session, so the policies below are the boundary.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.work_stops;
--              (every tool goes back to stopping when its page is closed —
--              the behaviour before this file; nothing else is lost)
-- ============================================================================

create table if not exists public.work_stops (
  work_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists work_stops_user_idx on public.work_stops (user_id, created_at desc);

alter table public.work_stops enable row level security;

drop policy if exists "select_own_work_stops" on public.work_stops;
create policy "select_own_work_stops" on public.work_stops
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_work_stops" on public.work_stops;
create policy "insert_own_work_stops" on public.work_stops
  for insert with check (auth.uid() = user_id);

comment on table public.work_stops is
  'One row per Stop press (api/work/stop), so a route can tell a Stop from a closed page (src/lib/work/stop.ts). Owner-only.';

-- ───────────────────────────── 20261218000000_iowork_schedules.sql ─────────────────────────────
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

-- ───────────────────────────── 20261219000000_revoke_unargued_grants.sql ─────────────────────────────
-- ============================================================================
-- WHAT A SIGNED-IN USER COULD STILL CALL OR CHANGE, AND SHOULD NOT
-- (2026-12-19, found by scripts/tests/grants-and-policies.dbtest.mjs once
-- the mutation suites ahead of it in CI were green again and it ran).
--
-- 1. TWO BILLING FUNCTIONS WERE CALLABLE BY ANY SIGNED-IN USER.
--    20261117000000_billing_reversals.sql revoked them from PUBLIC and
--    granted them to service_role — but Supabase's default privileges hand
--    EXECUTE on every new function in `public` to anon and authenticated
--    BY NAME, and a revoke from PUBLIC does not touch a grant by name.
--    Both take a user id as an argument and are SECURITY DEFINER:
--      reverse_purchased_credits(p_user_id, p_amount, …) takes credits away,
--      clamp_credits_to_plan(p_user_id, p_monthly, …) cuts a balance down,
--    so a signed-in user could have called either on ANOTHER account.
--    Only the server calls them (src/lib/billing/credits.ts, admin client).
--
-- 2. THREE TABLE VERBS WITH A GRANT AND NO POLICY.
--    Row level security already refuses each (no policy = no row), so no
--    request worked through them; the grant goes so that a later
--    `disable row level security` finds nothing loaded — the rule of
--    20260926000000_revoke_authenticated_grants_without_policy.sql.
--      work_stops: update, delete   (only insert/select are the person's,
--                                    src/app/api/work/stop/route.ts)
--      agent_approvals: delete      (no screen deletes an approval)
--
-- business_contact_record stays callable by a signed-in user ON PURPOSE:
-- src/lib/chat/memory.ts calls it with the person's own session, it takes
-- no user id and writes only for auth.uid() — it is on the argued list in
-- grants-and-policies.dbtest.mjs now, with that reason.
--
-- How to undo:
--   grant execute on function public.reverse_purchased_credits(uuid, integer, text, text) to authenticated;
--   grant execute on function public.clamp_credits_to_plan(uuid, integer, text, text) to authenticated;
--   grant update, delete on public.work_stops to authenticated;
--   grant delete on public.agent_approvals to authenticated;
--   (each would only put the hole back; nothing in the app needs them)
-- ============================================================================

revoke execute on function public.reverse_purchased_credits(uuid, integer, text, text) from anon, authenticated, public;
revoke execute on function public.clamp_credits_to_plan(uuid, integer, text, text) from anon, authenticated, public;
grant execute on function public.reverse_purchased_credits(uuid, integer, text, text) to service_role;
grant execute on function public.clamp_credits_to_plan(uuid, integer, text, text) to service_role;

revoke update, delete on table public.work_stops from anon, authenticated;
revoke delete on table public.agent_approvals from anon, authenticated;

-- ───────────────────────────── 20261220000000_app_records.sql ─────────────────────────────
-- ============================================================================
-- THE ROWS AN APP KEEPS (2026-12-19, the owner's list of 510: «Δημιουργία
-- εφαρμογών», «συστημάτων κρατήσεων», «εφαρμογών διαχείρισης έργων» —
-- numbers 163-165, 170, 171). docs/APPS-ISOLATION.md §3 layer 1: every row
-- of every app in one table, keyed by app, the content in jsonb.
--
-- Written by src/app/api/apps/[id]/records/route.ts only, which checks the
-- row against the app's own definition first (src/lib/apps/app-records.ts
-- readRecord): only fields the collection declares, each of its own type,
-- required ones present. Read and deleted by the account that owns the app.
--
-- Erased with the app (app_id cascades from user_apps) and with the account
-- (user_id cascades from auth.users).
--
-- How to undo: drop table if exists public.app_records;
--              (every row every app saved is lost; the apps themselves stay)
-- ============================================================================

create table if not exists public.app_records (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.user_apps(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  collection text not null check (char_length(collection) <= 40),
  data jsonb not null check (pg_column_size(data) <= 20000),
  created_at timestamptz not null default now()
);

create index if not exists app_records_app_collection_idx on public.app_records (app_id, collection, created_at desc);
create index if not exists app_records_user_idx on public.app_records (user_id);

alter table public.app_records enable row level security;

drop policy if exists "select_own_app_records" on public.app_records;
create policy "select_own_app_records" on public.app_records
  for select using (auth.uid() = user_id);

drop policy if exists "delete_own_app_records" on public.app_records;
create policy "delete_own_app_records" on public.app_records
  for delete using (auth.uid() = user_id);

revoke insert, update on public.app_records from anon, authenticated;

comment on table public.app_records is
  'The rows each app keeps (bookings, orders, tasks), one row per record, checked against the app definition before it is written (api/apps/[id]/records). Read and deleted by the app owner.';

-- ───────────────────────────── 20261221000000_open_510_switches.sql ─────────────────────────────
-- ============================================================================
-- THE 510 LIST'S SWITCHES, OPEN TO EVERYONE (the owner, 2026-12-19: «Τα 51
-- που είναι χτισμένα αλλά ανοιχτά μόνο για σένα: να ανοίξουν για όλους;» —
-- «Ναι, για όλους»).
--
-- The same thing as pressing «everyone» on /dashboard/system-health for
-- each of these, done in one paste. The list of switches lives in
-- src/lib/flags/flags.ts; this only writes the owner's choice for them into
-- public.feature_flags (20261017000000_feature_flags.sql).
--
-- NOT HERE, ON PURPOSE: 'iowork-tool'. The IOWork desktop app is not yet
-- signed (Apple notarisation, Windows code signing), and an unsigned app
-- that controls a customer's computer is not something to hand to
-- customers. It opens on /dashboard/system-health the day it is signed.
--
-- How to undo: update public.feature_flags set audience = 'staff', updated_at = now()
--   where key in ('translate', 'translate-tool', 'sheets-tool', 'user-notes',
--                 'agent-teams', 'apps-tool', 'data-clean', 'audio-tool', 'video-tool', '3d-tool', 'editing-tool');
--   (each tool goes back to you and the test account; nothing anyone saved is lost)
-- ============================================================================

insert into public.feature_flags (key, audience, updated_at, updated_by)
values
  ('translate', 'everyone', now(), 'migration 20261221000000'),
  ('translate-tool', 'everyone', now(), 'migration 20261221000000'),
  ('sheets-tool', 'everyone', now(), 'migration 20261221000000'),
  ('user-notes', 'everyone', now(), 'migration 20261221000000'),
  ('agent-teams', 'everyone', now(), 'migration 20261221000000'),
  ('apps-tool', 'everyone', now(), 'migration 20261221000000'),
  ('data-clean', 'everyone', now(), 'migration 20261221000000'),
  ('audio-tool', 'everyone', now(), 'migration 20261221000000'),
  ('video-tool', 'everyone', now(), 'migration 20261221000000'),
  ('3d-tool', 'everyone', now(), 'migration 20261221000000'),
  ('editing-tool', 'everyone', now(), 'migration 20261221000000')
on conflict (key) do update
  set audience = excluded.audience,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;

-- ───────────────────────────── 20261221000001_user_sheets.sql ─────────────────────────────
-- ============================================================================
-- SHEETS, KEPT (2026-12-19, the owner: «να λειτουργούν», the 510 list's
-- Φύλλα items). Until now a sheet lived only in the open page: a reload
-- lost it. One row per workbook — every sheet's typed cells, exactly as
-- typed («=SUM(B2:B9)», never the shown value), so reopening works every
-- formula out again (src/lib/sheets/engine.ts).
--
-- Written and read by src/app/api/sheets/route.ts and
-- src/app/api/sheets/[id]/route.ts with the person's own client; the books
-- are checked first (src/lib/sheets/saved.ts readBooks).
--
-- The person owns every row: select, insert, update and delete are their
-- own, scoped by auth.uid() — the same shape as user_notes
-- (20261203000000_user_notes.sql).
--
-- How to undo: drop table if exists public.user_sheets;
--              (saved sheets are lost; the tool goes back to forgetting on reload)
-- ============================================================================

create table if not exists public.user_sheets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '' check (char_length(title) <= 120),
  books jsonb not null default '{}'::jsonb check (pg_column_size(books) <= 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_sheets_user_updated_idx on public.user_sheets (user_id, updated_at desc);

alter table public.user_sheets enable row level security;

revoke all on public.user_sheets from anon, authenticated;
grant select, insert, update, delete on public.user_sheets to authenticated;

drop policy if exists "select_own_user_sheets" on public.user_sheets;
create policy "select_own_user_sheets" on public.user_sheets
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_user_sheets" on public.user_sheets;
create policy "insert_own_user_sheets" on public.user_sheets
  for insert with check (auth.uid() = user_id);

drop policy if exists "update_own_user_sheets" on public.user_sheets;
create policy "update_own_user_sheets" on public.user_sheets
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete_own_user_sheets" on public.user_sheets;
create policy "delete_own_user_sheets" on public.user_sheets
  for delete using (auth.uid() = user_id);

comment on table public.user_sheets is
  'Workbooks made in /dashboard/sheets: each sheet''s typed cells (formulas as typed), saved as the person works (api/sheets, api/sheets/[id]).';

-- ───────────────────────────── 20261222000000_app_public.sql ─────────────────────────────
-- ============================================================================
-- AN APP AT A PUBLIC ADDRESS, WITH ITS OWN VISITORS (2026-12-20, the owner's
-- list of 510: «Δημιουργία συστημάτων διαχείρισης χρηστών» and «Δημιουργία
-- εφαρμογών SaaS», numbers 169 and 172).
--
-- Three things:
--
--   1. user_apps.public_slug — the app's address, /app/<slug>. NULL means
--      the app is not public, which is every app until its owner presses
--      «Δημόσια διεύθυνση» (api/apps/[id]/publish). Turning it off sets it
--      back to NULL and the address answers 404 from that moment.
--
--   2. app_visitors — the people who use a public app. NOT auth.users, for
--      the four reasons docs/APPS-ISOLATION.md §4 lists (a row there is an
--      Ionexa account, gets the weekly email, counts in the revenue
--      window, and has only one RLS axis). A visitor is a random key the
--      visitor's own browser keeps; only its SHA-256 is stored here, so a
--      copy of this table opens nobody's entries. Written by
--      api/app/[slug]/records only, with the service role; read and
--      removed by the app's owner (api/apps/[id]/visitors).
--
--   3. app_records.visitor_id — which visitor wrote a row. NULL for rows
--      the owner typed in. Removing a visitor keeps their rows for the
--      owner (on delete set null): a booking stays a booking.
--
-- Erased with the app (app_id cascades from user_apps) and with the
-- account (user_id cascades from auth.users).
--
-- How to undo:
--   alter table public.app_records drop column if exists visitor_id;
--   drop table if exists public.app_visitors;
--   alter table public.user_apps drop column if exists public_slug;
--   (every public address stops answering and every visitor key stops
--   working; the apps and every row they kept stay)
-- ============================================================================

alter table public.user_apps
  add column if not exists public_slug text unique
    check (public_slug is null or public_slug ~ '^[a-z0-9]{12}$');

create table if not exists public.app_visitors (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.user_apps(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

create index if not exists app_visitors_app_idx on public.app_visitors (app_id, created_at desc);
create index if not exists app_visitors_user_idx on public.app_visitors (user_id);

alter table public.app_visitors enable row level security;

drop policy if exists "select_own_app_visitors" on public.app_visitors;
create policy "select_own_app_visitors" on public.app_visitors
  for select using (auth.uid() = user_id);

drop policy if exists "delete_own_app_visitors" on public.app_visitors;
create policy "delete_own_app_visitors" on public.app_visitors
  for delete using (auth.uid() = user_id);

revoke insert, update on public.app_visitors from anon, authenticated;

alter table public.app_records
  add column if not exists visitor_id uuid references public.app_visitors(id) on delete set null;

create index if not exists app_records_visitor_idx on public.app_records (visitor_id) where visitor_id is not null;

comment on table public.app_visitors is
  'People who use an app at its public address (/app/<slug>): a random key kept by their browser, stored only as its SHA-256. Written by api/app/[slug]/records; read and removed by the app owner.';
comment on column public.user_apps.public_slug is
  'The app''s public address, /app/<slug>; NULL while the app is private. Set and cleared by api/apps/[id]/publish only.';
comment on column public.app_records.visitor_id is
  'The visitor who wrote the row at the app''s public address; NULL for rows the owner typed in.';

-- ───────────────────────────── 20261223000000_open_new_tools.sql ─────────────────────────────
-- ============================================================================
-- THREE MORE SWITCHES, OPEN TO EVERYONE (the owner, 2026-12-20: «Να ανοίξω
-- για όλους και τις δημόσιες διευθύνσεις εφαρμογών;» — «Ναι, για όλους»;
-- and the two new tiles of the same day, Learn and Contracts, for which
-- his answer of 2026-12-19 already stands: «Ναι, για όλους»).
--
-- The same thing as pressing «everyone» on /dashboard/system-health for
-- each of these, done in one paste. The switches are declared in
-- src/lib/flags/flags.ts; this writes the owner's choice for them into
-- public.feature_flags (20261017000000_feature_flags.sql).
--
--   apps-public     an approved app at its public address, with visitors
--                   (needs 20261222000000_app_public.sql run first)
--   learn-tool      Learn: lessons, tests, flashcards, study plans
--   contracts-tool  Contracts: review, compare, checklist
--
-- How to undo: update public.feature_flags set audience = 'staff', updated_at = now()
--   where key in ('apps-public', 'learn-tool', 'contracts-tool');
--   (each goes back to you and the test account; every public address
--   answers «not found» again at once; nothing anyone saved is lost)
-- ============================================================================

insert into public.feature_flags (key, audience, updated_at, updated_by)
values
  ('apps-public', 'everyone', now(), 'migration 20261223000000'),
  ('learn-tool', 'everyone', now(), 'migration 20261223000000'),
  ('contracts-tool', 'everyone', now(), 'migration 20261223000000')
on conflict (key) do update
  set audience = excluded.audience,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;

-- ───────────────────────────── 20261224000000_open_memory_import.sql ─────────────────────────────
-- ============================================================================
-- ONE MORE SWITCH, OPEN TO EVERYONE (2026-12-22; the owner's standing answer
-- for new switches, 2026-12-19: «Ναι, για όλους»).
--
-- The same as pressing «everyone» on /dashboard/system-health for it. The
-- switch is declared in src/lib/flags/flags.ts; this writes the owner's
-- choice into public.feature_flags (20261017000000_feature_flags.sql).
--
--   memory-import   bring a memory from ChatGPT or Gemini into AI memory,
--                   reviewed line by line before anything is saved
--
-- How to undo: update public.feature_flags set audience = 'staff', updated_at = now()
--   where key = 'memory-import';
--   (the import box goes back to you and the test account; lines already
--   saved stay in each person's memory, where they can delete them)
-- ============================================================================

insert into public.feature_flags (key, audience, updated_at, updated_by)
values ('memory-import', 'everyone', now(), 'migration 20261224000000')
on conflict (key) do update
  set audience = excluded.audience,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;

-- ───────────────────────────── 20261225000000_user_canvases.sql ─────────────────────────────
-- ============================================================================
-- WHITEBOARDS AND DASHBOARDS, KEPT (2026-12-23; the owner's specifications
-- 49 and 50, and his message of that day, «na telioseis to ionexa»). One
-- row per board; its kind in
-- a column, so the two tools share one table and one pair of routes:
-- src/app/api/canvases/route.ts and src/app/api/canvases/[id]/route.ts,
-- with the person's own client. What is stored is re-read first
-- (src/lib/canvases/saved.ts readContent).
--
-- The person owns every row: select, insert, update and delete are their
-- own, scoped by auth.uid() — the same shape as user_sheets
-- (20261221000001_user_sheets.sql).
--
-- One switch opened to everyone here: 'avatars-tool' (it needs no table;
-- the owner's standing answer for new switches, 2026-12-19: «Ναι, για
-- όλους»), as pressing «everyone» on /dashboard/system-health would.
-- 'whiteboard-tool' and 'dashboards-tool' are NOT opened: their queue rows
-- (docs/QUEUE.md DB49.1, WB50.1) carry a STOP-GATE — a screenshot, and a
-- stop until he says «εγκρίνω». They start at him and the test account
-- (src/lib/flags/flags.ts), and he opens them on /dashboard/system-health.
--
-- How to undo: drop table if exists public.user_canvases;
--              delete from public.feature_flags where key = 'avatars-tool';
--              (saved boards are lost; the Avatars tile goes back to the owner and the test account)
-- ============================================================================

create table if not exists public.user_canvases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('whiteboard', 'dashboard')),
  title text not null default '' check (char_length(title) <= 120),
  content jsonb not null default '{}'::jsonb check (pg_column_size(content) <= 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_canvases_user_kind_updated_idx on public.user_canvases (user_id, kind, updated_at desc);

alter table public.user_canvases enable row level security;

revoke all on public.user_canvases from anon, authenticated;
grant select, insert, update, delete on public.user_canvases to authenticated;

drop policy if exists "select_own_user_canvases" on public.user_canvases;
create policy "select_own_user_canvases" on public.user_canvases
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_user_canvases" on public.user_canvases;
create policy "insert_own_user_canvases" on public.user_canvases
  for insert with check (auth.uid() = user_id);

drop policy if exists "update_own_user_canvases" on public.user_canvases;
create policy "update_own_user_canvases" on public.user_canvases
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete_own_user_canvases" on public.user_canvases;
create policy "delete_own_user_canvases" on public.user_canvases
  for delete using (auth.uid() = user_id);

comment on table public.user_canvases is
  'Whiteboards (/dashboard/whiteboard) and dashboards (/dashboard/dashboards), saved as the person works (api/canvases, api/canvases/[id]).';

insert into public.feature_flags (key, audience, updated_at, updated_by)
values
  ('avatars-tool', 'everyone', now(), 'migration 20261225000000')
on conflict (key) do update
  set audience = excluded.audience,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;

-- ───────────────────────────── 20261226000000_revoke_maintain.sql ─────────────────────────────
-- ============================================================================
-- THE EIGHTH VERB: MAINTAIN, WHICH POSTGRES 17 ADDED TO "ALL"
-- ============================================================================
--
-- HOW THIS WAS FOUND (2026-12-24). The database job in CI went red on
-- every push from 2026-12-19, at scripts/tests/role-grants.dbtest.mjs:
--
--     FAIL  every holding is on the named list
--           authenticated MAINTAIN on default public.postgres:tables
--           anon MAINTAIN on relation public.help_articles
--           authenticated MAINTAIN on relation public.account_addons
--           ...
--     FAIL  anon reads exactly two relations, both argued for
--           MAINTAIN public.help_articles, SELECT public.help_articles, ...
--
-- The runner's `apt-get install postgresql` had moved to Postgres 18; this
-- machine tests on 16, where the verb does not exist, so the gate passed
-- here and failed there. 20260928000000_privileges_rls_cannot_scope.sql
-- says "`ALL` is seven verbs" — true on 16. From 17, ALL is eight, and
-- Supabase's
--
--     ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES
--         TO anon, authenticated, service_role
--
-- hands MAINTAIN to anon and authenticated on every table: VACUUM,
-- ANALYZE, REINDEX, CLUSTER, REFRESH MATERIALIZED VIEW and LOCK TABLE.
-- No policy covers it and nobody argued for it. The API cannot issue any
-- of those statements, so this is a privilege held, not a hole used — and
-- it is removed for the reason 20260928000000 removed TRUNCATE: a grant
-- nobody argued for is one nobody is watching.
--
-- ON POSTGRES 15 AND 16 THIS FILE DOES NOTHING. The word MAINTAIN is a
-- syntax error there, so every statement is built and run only when
-- server_version_num is 170000 or more. Which version the production
-- project runs is in Supabase → Project Settings → Infrastructure.
--
-- How to undo: on Postgres 17 or newer,
--              grant maintain on all tables in schema public to authenticated;
--              alter default privileges in schema public grant maintain on tables to authenticated, anon;
--              (not recommended: it gives back what this file argues against)
-- ============================================================================

do $$
declare
  r record;
  n int := 0;
begin
  if current_setting('server_version_num')::int < 170000 then
    raise notice 'Postgres % has no MAINTAIN privilege: nothing to revoke', current_setting('server_version');
    return;
  end if;

  -- Unconditional over every relation, not filtered by has_table_privilege,
  -- for the reason 20260928000000 gives: a no-op costs nothing.
  for r in
    select c.oid::regclass as ref
      from pg_class c
      join pg_namespace ns on ns.oid = c.relnamespace
     where ns.nspname = 'public'
       and c.relkind in ('r', 'p', 'v', 'm', 'f')
     order by 1
  loop
    execute format('revoke maintain on table %s from authenticated, anon', r.ref);
    n := n + 1;
  end loop;
  raise notice 'maintain revoked on % relation(s)', n;

  -- So the next table does not arrive holding it (the role running this
  -- file, as in 20260928000000 section 3).
  execute 'alter default privileges in schema public revoke maintain on tables from authenticated, anon';
end $$;

-- ───────────────────────────── 20261231000000_assistant_tasks.sql ─────────────────────────────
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

-- ───────────────────────────── 20261231010000_assistant_reminders.sql ─────────────────────────────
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

-- ───────────────────────────── 20261231020000_iowork_device_load.sql ─────────────────────────────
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

-- ───────────────────────────── 20270101000000_work_versions.sql ─────────────────────────────
-- ============================================================================
-- EARLIER VERSIONS OF A PIECE OF WORK (the owner's «ΕΚΔΟΣΕΙΣ» in Document,
-- 2027-01-01, and the same for Slides, Posts and Research): what a document or
-- a deck was before a change, so it can be brought back.
-- ============================================================================
--
-- ONE TABLE FOR EVERY TOOL. `tool` says which (any short name, so the next
-- tool needs no migration; VERSION_TOOLS in the file below is the list), `item_id` the row in that
-- tool's own table, `content` that row's body as it was
-- (src/lib/work/versions.ts names each tool's table and column). There is no
-- foreign key on item_id: it points at a different table for each tool. A
-- version whose piece was deleted is unreachable from the app and goes with
-- the account; the trigger below keeps the newest forty of each piece.
--
-- WRITTEN BY THE APP'S ROUTES as the signed-in person, so auth.uid() decides
-- whose it is. BEFORE THIS IS RUN every tool works as before: nothing is kept,
-- and «Versions» says so.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.work_versions;
--              drop function if exists public.work_versions_trim();
--              (only the earlier versions are lost; the work itself is elsewhere)
-- ============================================================================

create table if not exists public.work_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tool text not null,
  item_id uuid not null,
  title text not null default '',
  -- What the change that followed was: the words asked for, or nothing for one made by hand.
  note text not null default '',
  content jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.work_versions drop constraint if exists work_versions_tool_check;
alter table public.work_versions add constraint work_versions_tool_check
  check (tool ~ '^[a-z][a-z-]{1,23}$');

alter table public.work_versions drop constraint if exists work_versions_size_check;
alter table public.work_versions add constraint work_versions_size_check
  check (length(title) <= 300 and length(note) <= 300 and length(content::text) <= 1500000);

create index if not exists work_versions_item_idx
  on public.work_versions (user_id, tool, item_id, created_at desc);

alter table public.work_versions enable row level security;

revoke all on public.work_versions from anon, authenticated;
grant select, insert, delete on public.work_versions to authenticated;

drop policy if exists "select_own_work_versions" on public.work_versions;
create policy "select_own_work_versions" on public.work_versions
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_work_versions" on public.work_versions;
create policy "insert_own_work_versions" on public.work_versions
  for insert with check (auth.uid() = user_id);

drop policy if exists "delete_own_work_versions" on public.work_versions;
create policy "delete_own_work_versions" on public.work_versions
  for delete using (auth.uid() = user_id);

-- The newest forty of each piece stay. Run as the person who inserts, so it
-- can reach nobody else's.
create or replace function public.work_versions_trim()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.work_versions v
  where v.id in (
    select id from public.work_versions
    where user_id = new.user_id and tool = new.tool and item_id = new.item_id
    order by created_at desc, id desc
    offset 40
  );
  return null;
end;
$$;

revoke all on function public.work_versions_trim() from public, anon, authenticated;

drop trigger if exists work_versions_trim on public.work_versions;
create trigger work_versions_trim
  after insert on public.work_versions
  for each row execute function public.work_versions_trim();

-- ───────────────────────────── 20270101010000_assistant_task_url.sql ─────────────────────────────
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

-- ───────────────────────────── 20270102000000_game_public.sql ─────────────────────────────
-- ============================================================================
-- A GAME AT ITS OWN ADDRESS, WITH THE PERSON'S OWN PICTURES (the owner's
-- «11. GAMES: ΝΕΑ ΟΘΟΝΗ», 2027-01-02; docs/design/approved/10-Games.png).
--
--   1. user_games.public_slug — the game's address, /g/<slug>. NULL means it
--      is private, which is every game until its owner presses «Publish»
--      (src/app/api/games/[id]/publish/route.ts). Turning it off sets it back
--      to NULL and the address answers 404 from that moment.
--   2. user_games.art — the pictures the person gave it, as the game draws
--      them: [{ name, label, data }], four at most, each a small data: URL
--      (src/lib/games/game-art.ts). They travel inside the game's own file, so
--      the game still reaches nothing outside itself.
--
-- Written by the app's routes only: the account may not update user_games
-- (20261024000000_user_games.sql). BEFORE IT IS RUN Games works as before:
-- «Publish» and the pictures say they are not ready.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.user_games drop column if exists public_slug;
--              alter table public.user_games drop column if exists art;
--              (every public address stops answering; the games stay)
-- ============================================================================

alter table public.user_games
  add column if not exists public_slug text unique
    check (public_slug is null or public_slug ~ '^[a-z0-9]{12}$');

alter table public.user_games
  add column if not exists art jsonb not null default '[]'::jsonb;

alter table public.user_games drop constraint if exists user_games_art_check;
alter table public.user_games add constraint user_games_art_check
  check (jsonb_typeof(art) = 'array' and jsonb_array_length(art) <= 4 and length(art::text) <= 600000);

comment on column public.user_games.public_slug is
  'The game''s public address, /g/<slug>; NULL while it is private. Set and cleared by api/games/[id]/publish only.';
comment on column public.user_games.art is
  'The person''s own pictures inside the game: [{name,label,data}], four at most. Written by api/games/[id]/art only.';

-- ───────────────────────────── 20270102010000_mcp_sign_in.sql ─────────────────────────────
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

-- ───────────────────────────── 20270102020000_code_project.sql ─────────────────────────────
-- ============================================================================
-- CODING KEEPS THE FILES OF A TASK AND WHAT WAS SAID ABOUT THEM (the owner's
-- «13. CODING: ΤΕΛΙΚΗ ΟΘΟΝΗ», 2027-01-02; docs/design/approved/20-Coding.png).
--
--   1. code_sessions.files — the task's files, each as it came in, as it was
--      last accepted and as it stands: [{ path, now, kept?, start?, note? }]
--      (src/lib/coding/stage.ts toStored). NULL for every session of before,
--      which opens as it always did.
--   2. code_sessions.talk — what was asked and what was answered, with the
--      steps: [{ role, text, steps? }], sixty at most.
--
-- The account already reads, renames and deletes its own sessions and nobody
-- else's (20260902000000_data_analysis_and_coding.sql), and no other row level
-- rule is needed. The restore points are rows of work_versions
-- (20270101000000_work_versions.sql).
--
-- BEFORE IT IS RUN the new screen works and nothing is kept when the page
-- closes: it says so.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.code_sessions drop column if exists files;
--              alter table public.code_sessions drop column if exists talk;
--              (the files of the tasks made on the new screen go with them)
-- ============================================================================

alter table public.code_sessions add column if not exists files jsonb;
alter table public.code_sessions add column if not exists talk jsonb;

alter table public.code_sessions drop constraint if exists code_sessions_files_check;
alter table public.code_sessions add constraint code_sessions_files_check
  check (files is null or (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 300 and length(files::text) <= 4000000));
alter table public.code_sessions drop constraint if exists code_sessions_talk_check;
alter table public.code_sessions add constraint code_sessions_talk_check
  check (talk is null or (jsonb_typeof(talk) = 'array' and jsonb_array_length(talk) <= 60 and length(talk::text) <= 2000000));

comment on column public.code_sessions.files is
  'The files of a task on the approved Coding screen: [{path,now,kept?,start?,note?}]; NULL for a session of before (src/lib/coding/stage.ts).';
comment on column public.code_sessions.talk is
  'What was asked and answered in that task: [{role,text,steps?}], sixty at most.';

-- ───────────────────────────── 20270102030000_user_translations.sql ─────────────────────────────
-- ============================================================================
-- A TRANSLATION THAT CAN BE OPENED AGAIN (the owner's «14. TRANSLATE»,
-- 2027-01-02; docs/design/approved/06-Translate.png).
--
-- user_translations — one row for each text or file translated on the new screen:
--   pieces   what was sent, in order: [{ text, marked }] (src/lib/translate/office.ts)
--   results  each language's answer, in the same order: { "en": ["…", null] };
--            null is a piece that kept its own words
--   file_id  the original, in the person's own files (user_files), when a file was
--            translated: the page and the translated file are made from it again.
--            A file deleted there leaves the words here and takes the page away.
--
-- The account reads, writes and deletes its own rows and nobody else's. The credits
-- are the routes' (api/translate/pieces): a row written by hand costs and gives nothing.
--
-- BEFORE IT IS RUN a translation is made and downloaded as usual, and is not kept:
-- the screen says so.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.user_translations;
--              (the list of earlier translations goes; the files and documents made
--              from them stay where they are)
-- ============================================================================

create table if not exists public.user_translations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(title) between 1 and 300),
  kind text not null check (kind in ('text', 'srt', 'docx', 'pptx', 'xlsx', 'pdf')),
  file_id uuid references public.user_files(id) on delete set null,
  from_language text not null check (length(from_language) between 2 and 12),
  style text not null default 'source' check (style in ('formal', 'friendly', 'source')),
  pieces jsonb not null check (jsonb_typeof(pieces) = 'array' and jsonb_array_length(pieces) <= 5000 and length(pieces::text) <= 2000000),
  results jsonb not null default '{}'::jsonb check (jsonb_typeof(results) = 'object' and length(results::text) <= 12000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_translations_user_idx
  on public.user_translations (user_id, updated_at desc);

alter table public.user_translations enable row level security;

drop policy if exists "select_own_user_translations" on public.user_translations;
create policy "select_own_user_translations" on public.user_translations
  for select using (auth.uid() = user_id);
drop policy if exists "insert_own_user_translations" on public.user_translations;
create policy "insert_own_user_translations" on public.user_translations
  for insert with check (auth.uid() = user_id);
drop policy if exists "update_own_user_translations" on public.user_translations;
create policy "update_own_user_translations" on public.user_translations
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "delete_own_user_translations" on public.user_translations;
create policy "delete_own_user_translations" on public.user_translations
  for delete using (auth.uid() = user_id);

revoke all on public.user_translations from anon, authenticated;
grant select, insert, update, delete on public.user_translations to authenticated;

drop trigger if exists set_updated_at on public.user_translations;
create trigger set_updated_at before update on public.user_translations
  for each row execute function public.set_updated_at();

comment on table public.user_translations is
  'One row per text or file translated: what was sent and each language''s answer, piece by piece (src/lib/translate/keep.ts).';

-- ───────────────────────────── 20270103000000_footage.sql ─────────────────────────────
-- ============================================================================
-- VIDEOS AND FILMS, SHOT BY SHOT, AND SPEECH, LINE BY LINE (the owner's «19. VIDEO»,
-- «20. FILMS», «17. AUDIO» and «21. AVATARS», 2027-01-03; docs/design/approved/
-- 15-Video.png, 16-Films.png, 18-Avatars.png, 19-Audio.png).
--
-- footage_projects — one video, film, presenter's video, voice-over or podcast: its scenes
--   or its lines, and how the next takes are made (src/lib/footage/plan.ts reads and
--   bounds `plan`).
-- footage_takes — one row for every picture, clip or spoken line asked for: waiting, being made,
--   ready, or not. A clip takes minutes at the provider, so the row is what remembers it
--   when the page is closed: the provider's answer, the page that is open, or the sweep
--   every five minutes (api/cron/footage) finishes it.
--
-- WHO WRITES WHAT. A project is the account's own to read, change and delete. A take is
-- written by the server alone: it says what was paid and where the file is. The account
-- reads its own. (The provider's address in it opens with our key and no other.)
--
-- The files are in the bucket of the Image tool (ai-images), under the person's own
-- folder, so that everything that already deletes or exports that folder covers them.
-- A clip in 4K is larger than the 50 MB a picture needs: the bucket's limit goes to 500.
-- The project's own limit (Storage, Settings) still stands above it.
--
-- BEFORE IT IS RUN Video and Films stay as they were: the page asks for the table first.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.footage_takes;
--              drop table if exists public.footage_projects;
--              update storage.buckets set file_size_limit = 52428800 where id = 'ai-images';
--              (the videos and films go from the list; their files stay until the account
--              is deleted)
-- ============================================================================

create table if not exists public.footage_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('video', 'film', 'avatar', 'voice', 'podcast')),
  title text not null check (length(title) between 1 and 200),
  plan jsonb not null check (jsonb_typeof(plan) = 'object' and length(plan::text) <= 600000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists footage_projects_user_idx on public.footage_projects (user_id, kind, updated_at desc);

create table if not exists public.footage_takes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.footage_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  scene text not null check (length(scene) between 1 and 16),
  rev integer not null default 1,
  kind text not null check (kind in ('picture', 'clip', 'voice')),
  status text not null default 'waiting' check (status in ('waiting', 'working', 'storing', 'ready', 'failed', 'refused', 'stopped')),
  mode text check (mode in ('normal', 'high')),
  size text check (size in ('720p', '1080p', '2K', '4K')),
  seconds integer not null default 0 check (seconds between 0 and 60),
  ms integer not null default 0 check (ms >= 0),
  credits integer not null default 0 check (credits >= 0),
  path text,
  provider_url text,
  reservation_id text,
  error text check (length(error) <= 500),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists footage_takes_project_idx on public.footage_takes (project_id, created_at desc);
create index if not exists footage_takes_open_idx on public.footage_takes (status, started_at) where status in ('waiting', 'working', 'storing');

alter table public.footage_projects enable row level security;
alter table public.footage_takes enable row level security;

drop policy if exists "select_own_footage_projects" on public.footage_projects;
create policy "select_own_footage_projects" on public.footage_projects
  for select using (auth.uid() = user_id);
drop policy if exists "insert_own_footage_projects" on public.footage_projects;
create policy "insert_own_footage_projects" on public.footage_projects
  for insert with check (auth.uid() = user_id);
drop policy if exists "update_own_footage_projects" on public.footage_projects;
create policy "update_own_footage_projects" on public.footage_projects
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "delete_own_footage_projects" on public.footage_projects;
create policy "delete_own_footage_projects" on public.footage_projects
  for delete using (auth.uid() = user_id);
drop policy if exists "select_own_footage_takes" on public.footage_takes;
create policy "select_own_footage_takes" on public.footage_takes
  for select using (auth.uid() = user_id);

revoke all on public.footage_projects from anon, authenticated;
grant select, insert, update, delete on public.footage_projects to authenticated;
revoke all on public.footage_takes from anon, authenticated;
grant select on public.footage_takes to authenticated;

drop trigger if exists set_updated_at on public.footage_projects;
create trigger set_updated_at before update on public.footage_projects
  for each row execute function public.set_updated_at();

update storage.buckets set file_size_limit = 524288000 where id = 'ai-images' and coalesce(file_size_limit, 0) < 524288000;

comment on table public.footage_projects is
  'One video, film, presenter''s video, voice-over or podcast: its scenes or its lines (src/lib/footage/plan.ts).';
comment on table public.footage_takes is
  'One picture, clip or spoken line asked for, from waiting to ready; written by the server alone (src/lib/footage/make.ts).';

-- ───────────────────────────── 20270104000000_meeting_lines.sql ─────────────────────────────
-- WHO SAID WHAT AND WHEN, KEPT WITH THE MEETING (docs/design/approved/03-Meetings.png,
-- the switch "meeting-stage"). Until now the seconds of each line lived only in the tab
-- that had just transcribed it, and a speaker was a letter for ever.
--
-- lines     [{ who, start, end, text }]: `who` is a number, and the seconds are of the
--           recording. The sound itself is still stored nowhere here.
-- speakers  the names the person gave, by that number; '' until one is given.
-- told      whether the person said, before it was transcribed, that everybody in the
--           recording knows of it.
--
-- RLS: public.meetings has its four own-row policies and its grants already
-- (20261006000000_meetings.sql); new columns fall under them.
--
-- How to undo: alter table public.meetings drop column if exists lines, drop column if
-- exists speakers, drop column if exists told; — the text of each meeting stays in
-- `transcript`, which is written as before.

alter table public.meetings add column if not exists lines jsonb not null default '[]'::jsonb;
alter table public.meetings add column if not exists speakers jsonb not null default '[]'::jsonb;
alter table public.meetings add column if not exists told boolean not null default false;

alter table public.meetings drop constraint if exists meetings_lines_check;
alter table public.meetings add constraint meetings_lines_check
  check (jsonb_typeof(lines) = 'array' and jsonb_typeof(speakers) = 'array');

-- ───────────────────────────── 20270105000000_skills_write.sql ─────────────────────────────
-- SKILLS CAN BE WRITTEN (the owner's «29. SKILLS: ΤΟ ΜΑΘΑΙΝΕΙΣ ΜΙΑ ΦΟΡΑ», parts 2 and 5,
-- the switch "skills-stage"; src/app/api/skills). Until now the table was read only
-- (20261107000000_user_skills.sql). Two columns: whether a skill is followed, and what it said
-- before each change. Each person writes their own rows and nobody else's, and no more than
-- fifty: the trigger holds it, whoever writes.
--
-- Safe to run twice. Nothing that is already there changes.
--
-- How to undo:
--   drop trigger if exists user_skills_most on public.user_skills;
--   drop function if exists public.user_skills_most();
--   drop policy if exists "insert_own_user_skills" on public.user_skills;
--   drop policy if exists "update_own_user_skills" on public.user_skills;
--   drop policy if exists "delete_own_user_skills" on public.user_skills;
--   revoke insert, update, delete on public.user_skills from authenticated;
--   alter table public.user_skills drop column if exists enabled, drop column if exists versions;

alter table public.user_skills add column if not exists enabled boolean not null default true;
alter table public.user_skills add column if not exists versions jsonb not null default '[]'::jsonb;

drop policy if exists "insert_own_user_skills" on public.user_skills;
create policy "insert_own_user_skills" on public.user_skills
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "update_own_user_skills" on public.user_skills;
create policy "update_own_user_skills" on public.user_skills
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete_own_user_skills" on public.user_skills;
create policy "delete_own_user_skills" on public.user_skills
  for delete to authenticated using (auth.uid() = user_id);

grant insert, update, delete on public.user_skills to authenticated;

create or replace function public.user_skills_most()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- One at a time for one person, so two writes together cannot both be the fiftieth.
  perform pg_advisory_xact_lock(hashtextextended('user_skills:' || new.user_id::text, 0));
  if (select count(*) from public.user_skills where user_id = new.user_id) >= 50 then
    raise exception 'user_skills_most' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
-- The trigger runs it; nobody calls it.
revoke all on function public.user_skills_most() from public, anon, authenticated;

drop trigger if exists user_skills_most on public.user_skills;
create trigger user_skills_most before insert on public.user_skills
  for each row execute function public.user_skills_most();

comment on table public.user_skills is
  'A procedure taught once and followed again (directive 29): name, when_used, ordered steps, whether it is followed, and the ten versions before. Written by its own person through src/app/api/skills; a line that carries a password or a key is taken out before it arrives (src/lib/skills/write.ts).';

-- ───────────────────────────── 20270106000000_telegram_talk.sql ─────────────────────────────
-- ---------------------------------------------------------------------------
-- IONEXA IN TELEGRAM, TALKING (the owner's «24. IONEXA ΣΤΟ TELEGRAM», parts 2 to 9):
-- which conversation of Chat the connected chat goes on with, how many credits
-- it may use in a day, what has been used today, the messages that were already
-- answered, and the questions waiting for a press on a button.
--
-- How to undo: drop function if exists public.telegram_spend(uuid, integer);
--              drop table if exists public.telegram_asks;
--              drop table if exists public.telegram_seen;
--              alter table public.telegram_links drop column if exists conversation_id,
--                drop column if exists daily_credits, drop column if exists spent_on,
--                drop column if exists spent_credits;
--   (the bot stops answering; what was said stays in Chat, where it is kept.)
--
-- BEFORE THIS IS RUN the connection works as before and the bot answers nothing:
-- src/app/api/telegram/webhook/route.ts stops at telegram_seen.
--
-- telegram_seen and telegram_asks are the server's alone, like telegram_pairings
-- (20261031000001_telegram_link.sql): RLS on, no policy, nothing granted.
-- telegram_asks is erased with the account; telegram_seen holds no person's data.
-- Idempotent.
-- ---------------------------------------------------------------------------

alter table public.telegram_links add column if not exists conversation_id uuid references public.chat_conversations(id) on delete set null;
-- The owner's «ημερήσιο όριο credits». Zero means: it answers commands and spends nothing.
alter table public.telegram_links add column if not exists daily_credits integer not null default 100 check (daily_credits between 0 and 5000);
alter table public.telegram_links add column if not exists spent_on date;
alter table public.telegram_links add column if not exists spent_credits integer not null default 0 check (spent_credits >= 0);

-- Telegram sends a message again until it is told it was received, so the same one
-- can come twice. «u:<update>» is a message, «g:<album>» photos sent together.
create table if not exists public.telegram_seen (
  id text primary key check (char_length(id) <= 80),
  created_at timestamptz not null default now()
);
create index if not exists telegram_seen_created_idx on public.telegram_seen (created_at);
alter table public.telegram_seen enable row level security;
revoke all on public.telegram_seen from anon, authenticated;
comment on table public.telegram_seen is
  'Telegram updates already answered (src/lib/telegram/talk.ts). Server only; swept after two days by api/cron/scheduled-runs.';

-- A button carries the id of one of these and nothing else: what it does, and what
-- it was said to cost, are here and not in the message.
create table if not exists public.telegram_asks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('agent_run', 'agent_approval', 'disconnect')),
  target_id uuid,
  credits integer not null default 0 check (credits >= 0),
  status text not null default 'waiting' check (status in ('waiting', 'done', 'refused')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists telegram_asks_user_idx on public.telegram_asks (user_id, created_at desc);
alter table public.telegram_asks enable row level security;
revoke all on public.telegram_asks from anon, authenticated;
comment on table public.telegram_asks is
  'Questions the bot asked with buttons (src/lib/telegram/talk.ts): answered once, within a day. Server only; swept after two days by api/cron/scheduled-runs.';

-- Adds to what today's messages have used and says what it comes to, in one step, so
-- two messages at once cannot both read the sum from before. The day is the owner's.
create or replace function public.telegram_spend(p_user_id uuid, p_credits integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Europe/Athens')::date;
  total integer;
begin
  update public.telegram_links
     set spent_credits = case when spent_on = today then spent_credits else 0 end + greatest(0, p_credits),
         spent_on = today,
         last_used_at = now()
   where user_id = p_user_id
   returning spent_credits into total;
  return total;
end;
$$;
revoke all on function public.telegram_spend(uuid, integer) from public, anon, authenticated;
grant execute on function public.telegram_spend(uuid, integer) to service_role;

-- ───────────────────────────── 20270107000000_billing_problems.sql ─────────────────────────────
-- ---------------------------------------------------------------------------
-- A PAYMENT THAT FAILED (the owner's «31. ΧΡΕΩΣΕΙΣ, ΑΝΑΝΕΩΣΗ CREDITS, ΑΠΛΗΡΩΤΟΙ
-- ΛΟΓΑΡΙΑΣΜΟΙ», parts 4 to 9): which invoice, how many times it was tried, when it
-- is tried again, and whether what the account publishes is paused meanwhile.
--
-- How to undo: drop table if exists public.billing_problems;
--              and run again the function public.suspended_user_ids() from
--              20261115000000_account_suspension.sql, which this file widens.
--   (an account that was paused is not paused any more; nothing of it was deleted.)
--
-- BEFORE THIS IS RUN a failed payment is what it was: Stripe's own retries and
-- emails, and nothing here (src/lib/billing/problems.ts says it and goes on).
--
-- OF A CARD, THE LAST FOUR DIGITS and nothing else: the check below refuses
-- anything longer. The rest is at Stripe.
--
-- Written by the server alone; its person may read it, for the line on top of
-- the page. Erased with the account. Idempotent.
-- ---------------------------------------------------------------------------

create table if not exists public.billing_problems (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  stripe_invoice_id text not null unique check (char_length(stripe_invoice_id) <= 255),
  amount_cents integer not null default 0 check (amount_cents >= 0),
  currency text not null default 'eur' check (char_length(currency) = 3),
  failures integer not null default 0 check (failures >= 0),
  tries integer not null default 0 check (tries >= failures),
  -- Stripe's own count of tries, so the same news brought twice is counted once.
  seen_attempt integer not null default 0,
  -- The bank asks for the person (3D Secure): not a refusal, and not counted as one.
  needs_person boolean not null default false,
  reason text not null default 'bank' check (reason in ('funds', 'expired', 'card', 'bank')),
  last4 text check (last4 is null or last4 ~ '^[0-9]{4}$'),
  pay_url text check (pay_url is null or pay_url like 'https://%'),
  first_failed_at timestamptz not null default now(),
  next_try_at timestamptz,
  paused_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists billing_problems_user_idx on public.billing_problems (user_id, resolved_at);
create index if not exists billing_problems_due_idx on public.billing_problems (next_try_at) where resolved_at is null;

alter table public.billing_problems enable row level security;
drop policy if exists "select_own_billing_problems" on public.billing_problems;
create policy "select_own_billing_problems" on public.billing_problems for select using (auth.uid() = user_id);
revoke all on public.billing_problems from anon;
revoke insert, update, delete on public.billing_problems from authenticated;
grant select on public.billing_problems to authenticated;
comment on table public.billing_problems is
  'A failed payment of a subscription, from the first refusal to the day it was paid (src/lib/billing/problems.ts). Of the card, the last four digits. paused_at: what the account publishes and what runs by itself is stopped; nothing is deleted.';

-- What runs by itself asks this before it picks work, so an account that is paused is left out of
-- all of it with no second list to keep: agents, automations, batches, reminders of leads.
create or replace function public.suspended_user_ids()
returns table (user_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select u.id
    from auth.users u
   where u.raw_app_meta_data ->> 'suspended' = 'true'
      or u.raw_user_meta_data ->> 'suspended' = 'true'
      or (u.banned_until is not null and u.banned_until > now())
  union
  select b.user_id
    from public.billing_problems b
   where b.paused_at is not null and b.resolved_at is null;
$$;
revoke all on function public.suspended_user_ids() from public, anon, authenticated;
grant execute on function public.suspended_user_ids() to service_role;

-- ───────────────────────────── 20270108000000_business_profile.sql ─────────────────────────────
-- ============================================================================
-- «Η ΕΠΙΧΕΙΡΗΣΗ ΜΟΥ» (docs/MASTER.md, Part 18 §5.1, §4.1 and §5.2; 2027-01-01):
-- what an account's business is (its name, hours, prices, what its customers
-- ask, its colours), once, so that every tool writes with it; and the address
-- of its public card, /b/<slug>.
-- ============================================================================
--
-- ONE ROW FOR EACH ACCOUNT, and src/lib/business/profile.ts reads it through
-- its own clean-up every time, whatever is in it.
--
-- THE ACCOUNT READS ITS OWN ROW AND WRITES ITS PROFILE. The card's address and
-- whether it is published are the server's (src/app/api/business/card), so an
-- account cannot take the name of somebody else's shop by writing a column.
-- A card answers strangers through the server only, and only while published:
-- nobody but its owner can read this table.
--
-- THE ADDRESS STAYS when a card is taken back, because it may be printed on a
-- shop's window: published again, the same code opens it.
--
-- BEFORE THIS IS RUN every tool works as before and the page says that it
-- cannot keep anything yet.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.business_profiles;
--              (the profiles are lost; documents, sites and posts are elsewhere)
-- ============================================================================

create table if not exists public.business_profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  profile jsonb not null default '{}'::jsonb,
  card_slug text unique,
  card_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.business_profiles drop constraint if exists business_profiles_size_check;
alter table public.business_profiles add constraint business_profiles_size_check
  check (jsonb_typeof(profile) = 'object' and length(profile::text) <= 200000);

alter table public.business_profiles drop constraint if exists business_profiles_slug_check;
alter table public.business_profiles add constraint business_profiles_slug_check
  check (card_slug is null or card_slug ~ '^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$');

alter table public.business_profiles enable row level security;

revoke all on public.business_profiles from anon, authenticated;
grant select on public.business_profiles to authenticated;
-- user_id is in the second list because «write it, or write over it» names every column it was given;
-- the policy below still refuses any other account's.
grant insert (user_id, profile, updated_at), update (user_id, profile, updated_at) on public.business_profiles to authenticated;

drop policy if exists "select_own_business_profiles" on public.business_profiles;
create policy "select_own_business_profiles" on public.business_profiles
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_business_profiles" on public.business_profiles;
create policy "insert_own_business_profiles" on public.business_profiles
  for insert with check (auth.uid() = user_id);

drop policy if exists "update_own_business_profiles" on public.business_profiles;
create policy "update_own_business_profiles" on public.business_profiles
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ───────────────────────────── 20270109000000_credit_returns.sql ─────────────────────────────
-- ============================================================================
-- «ΔΕΝ ΜΟΥ ΚΑΝΕΙ» (docs/MASTER.md, Part 18 §2.1; 2027-01-01): the credits of a
-- result that was no good go back to the person who paid for it, within a few
-- minutes, once for each charge, up to a limit for the month.
-- ============================================================================
--
-- THE LIMITS ARE GIVEN BY THE CALLER (src/lib/billing/returns.ts: a tenth of
-- the plan's credits in a month, ten minutes, and nobody who returns more than
-- three in ten of what they made), and are KEPT HERE, in one transaction that
-- holds the account's own balance row: two presses at the same moment return
-- one charge once.
--
-- ONLY A CHARGE FOR WORK IS RETURNED: a row that settle_reservation wrote. A
-- purchase, a renewal or a correction by the owner is not one.
--
-- WHEN MORE WAS PAID THAN IS LEFT OF THE MONTH'S LIMIT, what is left goes back.
--
-- NOBODY SIGNED IN CALLS THIS OR WRITES THE TABLE: the server does, after its
-- own checks (src/app/api/credits/returns). The account reads its own rows.
--
-- BEFORE THIS IS RUN nothing is offered and nothing else changes.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop function if exists public.return_credits(uuid, uuid, integer, integer, numeric, text, text);
--              drop table if exists public.credit_returns;
--              (credits that went back stay where they are)
-- ============================================================================

create table if not exists public.credit_returns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  transaction_id uuid not null unique references public.credit_transactions(id) on delete cascade,
  feature text not null default '',
  credits integer not null check (credits > 0),
  reason text not null check (reason in ('wrong', 'ignored', 'ugly', 'other')),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now()
);

create index if not exists credit_returns_user_idx on public.credit_returns (user_id, created_at desc);

alter table public.credit_returns enable row level security;
revoke all on public.credit_returns from anon, authenticated;
grant select on public.credit_returns to authenticated;

drop policy if exists "select_own_credit_returns" on public.credit_returns;
create policy "select_own_credit_returns" on public.credit_returns
  for select using (auth.uid() = user_id);

create or replace function public.return_credits(
  p_user_id uuid,
  p_transaction_id uuid,
  p_month_cap integer,
  p_minutes integer,
  p_often numeric,
  p_reason text,
  p_note text
)
returns table (outcome text, credits integer, left_this_month integer)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_paid public.credit_transactions%rowtype;
  v_month timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  v_back integer;
  v_returned integer;
  v_times integer;
  v_made integer;
begin
  -- The account's own balance row first: everything below is read after it is held.
  perform 1 from public.user_credits c where c.user_id = p_user_id for update;
  if not found then
    return query select 'not_found'::text, 0, 0; return;
  end if;

  select coalesce(sum(r.credits), 0), count(*) into v_returned, v_times
    from public.credit_returns r where r.user_id = p_user_id and r.created_at >= v_month;

  select * into v_paid from public.credit_transactions t
   where t.id = p_transaction_id and t.user_id = p_user_id and t.amount < 0
     and t.description = 'AI usage (settled at real cost)';
  if not found then
    return query select 'not_found'::text, 0, greatest(p_month_cap - v_returned, 0); return;
  end if;
  if exists (select 1 from public.credit_returns r where r.transaction_id = p_transaction_id) then
    return query select 'already'::text, 0, greatest(p_month_cap - v_returned, 0); return;
  end if;
  if v_paid.created_at < now() - make_interval(mins => p_minutes) then
    return query select 'late'::text, 0, greatest(p_month_cap - v_returned, 0); return;
  end if;
  v_back := least(-v_paid.amount, p_month_cap - v_returned);
  if v_back <= 0 then
    return query select 'limit'::text, 0, 0; return;
  end if;
  select count(*) into v_made from public.credit_transactions t
   where t.user_id = p_user_id and t.created_at >= v_month and t.amount < 0
     and t.description = 'AI usage (settled at real cost)';
  -- The first five are anybody's; after them, whoever returns most of what they make is not returning results.
  if v_times >= 5 and (v_times + 1)::numeric / greatest(v_made, 1) > p_often then
    return query select 'often'::text, 0, greatest(p_month_cap - v_returned, 0); return;
  end if;

  insert into public.credit_returns (user_id, transaction_id, feature, credits, reason, note)
    values (p_user_id, p_transaction_id, v_paid.action_type, v_back, p_reason, left(coalesce(p_note, ''), 300));
  update public.user_credits c
    set credits_remaining = c.credits_remaining + v_back, updated_at = now()
    where c.user_id = p_user_id;
  insert into public.credit_transactions (user_id, amount, action_type, description)
    values (p_user_id, v_back, 'credit_return', 'Returned: the result was no good');
  return query select 'returned'::text, v_back, greatest(p_month_cap - v_returned - v_back, 0);
end;
$$;

revoke all on function public.return_credits(uuid, uuid, integer, integer, numeric, text, text) from public, anon, authenticated;
grant execute on function public.return_credits(uuid, uuid, integer, integer, numeric, text, text) to service_role;

-- ───────────────────────────── 20270110000000_client_links.sql ─────────────────────────────
-- ============================================================================
-- A LINK FOR THE CUSTOMER (docs/MASTER.md, Part 18 §5.9; 2027-01-01): a result
-- opens as a clean page to whoever has its address, who writes comments on its
-- parts and approves it, with no account.
-- ============================================================================
--
-- THE ADDRESS IS THE KEY. `token` is 32 random characters made by the server.
-- Taking the link back deletes the row, and with it the comments: the address
-- answers like one that never was.
--
-- WHAT IS SHOWN IS THE RESULT AS IT IS NOW, read through the link by the server
-- (src/lib/client-link/store.ts). Nothing of it is copied here.
--
-- WHAT A STRANGER WRITES is text in client_comments and nothing else. Only the
-- server writes it, after its own limits (src/app/api/client-links/public).
-- The account reads its own rows and changes none directly.
--
-- BEFORE THIS IS RUN the button is not there and nothing else changes.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.client_comments;
--              drop table if exists public.client_links;
--              (every link stops opening, and the comments go with them)
-- ============================================================================

create table if not exists public.client_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('document', 'slides', 'posts', 'image')),
  item_id uuid not null,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{32}$'),
  approved_at timestamptz,
  approved_by text not null default '' check (length(approved_by) <= 60),
  -- What it was when it was approved: a result that changed since is not approved.
  approved_mark text not null default '' check (length(approved_mark) <= 64),
  created_at timestamptz not null default now(),
  unique (user_id, kind, item_id)
);

create table if not exists public.client_comments (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.client_links(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  part text not null default '' check (length(part) <= 40),
  part_name text not null default '' check (length(part_name) <= 80),
  author text not null check (length(author) between 1 and 60),
  body text not null check (length(body) between 1 and 1000),
  done_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists client_comments_link_idx on public.client_comments (link_id, created_at);
create index if not exists client_comments_user_idx on public.client_comments (user_id);

alter table public.client_links enable row level security;
alter table public.client_comments enable row level security;
revoke all on public.client_links from anon, authenticated;
revoke all on public.client_comments from anon, authenticated;
grant select on public.client_links to authenticated;
grant select on public.client_comments to authenticated;

drop policy if exists "select_own_client_links" on public.client_links;
create policy "select_own_client_links" on public.client_links
  for select using (auth.uid() = user_id);

drop policy if exists "select_own_client_comments" on public.client_comments;
create policy "select_own_client_comments" on public.client_comments
  for select using (auth.uid() = user_id);

-- ───────────────────────────── 20270111000000_reports.sql ─────────────────────────────
-- ============================================================================
-- WHAT PEOPLE REPORT (docs/QUEUE.md H41.3, H41.4, CM43.4, AD42.8; 2027-01-01):
-- «Πρόβλημα;» from inside the app, what was wrong with an answer of Chat, and
-- a report of something published, by anybody, with an account or without.
-- One list for the owner, with an answer that goes back. And beside it which
-- accounts asked again and again for what is not made (CM43.5).
-- ============================================================================
--
-- THE SERVER WRITES IT, after its own limits (src/app/api/reports). The one who
-- wrote it reads their own rows and the answer, and changes nothing.
--
-- AN ACCOUNT THAT GOES takes its problems and its answers along. A report of
-- something published carries no account at all, only the address it was asked
-- to be answered at, and that is emptied when the report is closed.
--
-- BEFORE THIS IS RUN «Πρόβλημα;» and the report page say that they are not
-- ready yet, and the Contact page works as it did.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.reports;
--              drop table if exists public.content_refusals;
--              (what was reported and counted goes with them)
-- ============================================================================

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('problem', 'answer', 'content')),
  user_id uuid references auth.users(id) on delete cascade,
  -- Only on a report of something published, and only until it is closed.
  email text not null default '' check (length(email) <= 200),
  reason text not null default '' check (length(reason) <= 30),
  body text not null default '' check (length(body) <= 2000),
  -- The page it is about: a path inside the app, or the published address.
  page text not null default '' check (length(page) <= 300),
  -- An answer of Chat, only when its person ticked that it may be read.
  quoted text not null default '' check (length(quoted) <= 8000),
  picture text not null default '' check (length(picture) <= 300),
  device text not null default '' check (length(device) <= 200),
  reply text not null default '' check (length(reply) <= 2000),
  replied_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists reports_open_idx on public.reports (created_at desc) where closed_at is null;
create index if not exists reports_user_idx on public.reports (user_id);

alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;

drop policy if exists "select_own_reports" on public.reports;
create policy "select_own_reports" on public.reports
  for select using (auth.uid() = user_id);

-- Who, in which tool, for what, and not one word of what was asked. Read by the
-- server for the owner's list, and by no account. Nothing is closed by it.
create table if not exists public.content_refusals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tool text not null check (length(tool) <= 20),
  reason text not null check (length(reason) <= 20),
  created_at timestamptz not null default now()
);

create index if not exists content_refusals_user_idx on public.content_refusals (user_id, created_at desc);

alter table public.content_refusals enable row level security;
revoke all on public.content_refusals from anon, authenticated;

-- ───────────────────────────── 20270112000000_morning_notes.sql ─────────────────────────────
-- ============================================================================
-- THE MORNING NOTE (docs/MASTER.md, Part 18 §5.11 and §5.12; 2027-01-01): who
-- wants one, at what hour of their own day, and the last day one went out.
-- ============================================================================
--
-- NOTHING IS IN HERE BUT THE WISH. What a note says is read from the account's
-- own tables at the hour it is sent (src/lib/morning/collect.ts) and is kept in
-- user_notifications as every other bell.
--
-- OFF UNTIL SOMEBODY TURNS IT ON. `last_day` is the server's: it is claimed in
-- one statement before a note is made, so two runs never send two.
--
-- BEFORE THIS IS RUN the setting says that it is not ready yet.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.morning_notes;
--              (nobody gets a morning note; the ones that were sent stay in the bell)
-- ============================================================================

create table if not exists public.morning_notes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  wanted boolean not null default false,
  hour smallint not null default 8 check (hour between 5 and 11),
  timezone text not null default 'Europe/Athens' check (length(timezone) between 1 and 60),
  telegram boolean not null default false,
  last_day date,
  updated_at timestamptz not null default now()
);

create index if not exists morning_notes_wanted_idx on public.morning_notes (hour) where wanted;

alter table public.morning_notes enable row level security;
revoke all on public.morning_notes from anon, authenticated;
grant select, insert (user_id, wanted, hour, timezone, telegram, updated_at), update (user_id, wanted, hour, timezone, telegram, updated_at) on public.morning_notes to authenticated;

drop policy if exists "own_morning_note" on public.morning_notes;
create policy "own_morning_note" on public.morning_notes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ───────────────────────────── 20270113000000_card_desk.sql ─────────────────────────────
-- ============================================================================
-- THE CARD TAKES BOOKINGS AND ANSWERS (docs/MASTER.md, Part 18 §5.2 and §4.10;
-- 2027-01-01): what somebody asked to book, what the card could not answer, and
-- what its owner has turned on.
-- ============================================================================
--
-- A BOOKING IS A REQUEST. Whoever opens the card writes it with no account; its
-- owner says yes or no, and the one who asked sees it at an address of their
-- own (`token`), which is the only thing that opens it.
--
-- WHAT IS KEPT OF THEM is a name, a phone or an email, and when they want to
-- come. The server takes each away ninety days after its day
-- (src/lib/business/desk-store.ts). Of a question nothing is kept but its words,
-- and only when the card did not know: no name, no address, no time of day.
--
-- WRITTEN ONLY BY THE SERVER. An account reads its own.
--
-- BEFORE THIS IS RUN the card is as it was, and its owner's page says that it
-- is not ready yet.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.business_bookings, public.business_unanswered;
--              alter table public.business_profiles drop column if exists desk;
--              (requests that were written are lost; the card and the profile stay)
-- ============================================================================

alter table public.business_profiles add column if not exists desk jsonb not null default '{}'::jsonb;
alter table public.business_profiles drop constraint if exists business_profiles_desk_check;
alter table public.business_profiles add constraint business_profiles_desk_check
  check (jsonb_typeof(desk) = 'object' and length(desk::text) <= 2000);

create table if not exists public.business_bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{32}$'),
  name text not null check (length(name) between 1 and 60),
  contact text not null check (length(contact) between 5 and 120),
  day date not null,
  hour text not null default '' check (hour = '' or hour ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  people smallint check (people between 1 and 200),
  note text not null default '' check (length(note) <= 500),
  language text not null default '' check (length(language) <= 5),
  status text not null default 'waiting' check (status in ('waiting', 'yes', 'no')),
  reply text not null default '' check (length(reply) <= 300),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);

create index if not exists business_bookings_user_idx on public.business_bookings (user_id, day);

create table if not exists public.business_unanswered (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question text not null check (length(question) between 1 and 300),
  created_at timestamptz not null default now()
);

create index if not exists business_unanswered_user_idx on public.business_unanswered (user_id, created_at);

alter table public.business_bookings enable row level security;
alter table public.business_unanswered enable row level security;
revoke all on public.business_bookings from anon, authenticated;
revoke all on public.business_unanswered from anon, authenticated;
grant select on public.business_bookings to authenticated;
grant select on public.business_unanswered to authenticated;

drop policy if exists "select_own_business_bookings" on public.business_bookings;
create policy "select_own_business_bookings" on public.business_bookings for select using (auth.uid() = user_id);
drop policy if exists "select_own_business_unanswered" on public.business_unanswered;
create policy "select_own_business_unanswered" on public.business_unanswered for select using (auth.uid() = user_id);

-- ───────────────────────────── 20270114000000_view_links.sql ─────────────────────────────
-- ============================================================================
-- A LINK THAT IS ONLY SEEN (docs/QUEUE.md PAR-20 and DB49.5; 2027-01-01): a talk
-- with Chat, a dashboard and a sheet open at an address of their own, as a
-- result for a customer already does (20270110000000_client_links.sql).
-- ============================================================================
--
-- ONE RULE OF ONE TABLE CHANGES: which kinds client_links may name. Nothing is
-- copied: the page is read through the link by the server
-- (src/lib/client-link/store.ts), and a talk only as far as the link's own
-- moment (created_at).
--
-- BEFORE THIS IS RUN the three new kinds are refused by the table, the button
-- says that a step is missing, and every link there is works as it did.
--
-- Needs 20270110000000_client_links.sql first.
-- Idempotent. No DROP TABLE, no TRUNCATE, no DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: delete from public.client_links where kind in ('chat', 'dashboard', 'sheet');
--              alter table public.client_links drop constraint if exists client_links_kind_check;
--              alter table public.client_links add constraint client_links_kind_check
--                check (kind in ('document', 'slides', 'posts', 'image'));
-- ============================================================================

alter table public.client_links drop constraint if exists client_links_kind_check;
alter table public.client_links add constraint client_links_kind_check
  check (kind in ('document', 'slides', 'posts', 'image', 'chat', 'dashboard', 'sheet'));

comment on table public.client_links is
  'Addresses that open one result without an account: for a customer''s comments (document, slides, posts, image), or only to be seen (chat, dashboard, sheet). Written by the server alone.';

-- ───────────────────────────── 20270115000000_own_helpers.sql ─────────────────────────────
-- ============================================================================
-- HELPERS OF ONE'S OWN (docs/MASTER.md, Part 18 §4.6; 2027-01-01): «ο βοηθός
-- κρατήσεων», with what it does, the documents it knows and the questions it is
-- opened with. A talk with one is a talk in Chat.
-- ============================================================================
--
-- user_helpers: one row for each. The account reads its own; only the server
-- writes, after it has taken out every line that carries a secret
-- (src/lib/helpers/helper.ts, src/app/api/helpers/route.ts).
--
-- chat_conversations.helper_id: who a talk is with, written once when the talk
-- begins. A helper that is deleted leaves its talks, as plain talks.
--
-- BEFORE THIS IS RUN there is no button and every talk is as it was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.chat_conversations drop column if exists helper_id;
--              drop table if exists public.user_helpers;
--              (the talks stay; the helpers go)
-- ============================================================================

create table if not exists public.user_helpers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  does text not null check (char_length(does) between 1 and 3000),
  asks jsonb not null default '[]'::jsonb check (jsonb_typeof(asks) = 'array' and jsonb_array_length(asks) <= 4),
  knows jsonb not null default '[]'::jsonb check (jsonb_typeof(knows) = 'array' and jsonb_array_length(knows) <= 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_helpers_user_idx on public.user_helpers (user_id, created_at desc);

alter table public.user_helpers enable row level security;
revoke all on public.user_helpers from anon, authenticated;
grant select on public.user_helpers to authenticated;

drop policy if exists "select_own_user_helpers" on public.user_helpers;
create policy "select_own_user_helpers" on public.user_helpers
  for select using (auth.uid() = user_id);

alter table public.chat_conversations add column if not exists helper_id uuid references public.user_helpers(id) on delete set null;

comment on table public.user_helpers is
  'A helper the person made for Chat (Part 18 §4.6): its name, what it does, up to five documents it knows, and its first questions. Written by the server alone.';

-- ───────────────────────────── 20270116000000_finance_month.sql ─────────────────────────────
-- ============================================================================
-- THE MONTH, BY CATEGORY, AND SALES THAT WRITE THEMSELVES (docs/QUEUE.md FS47.2
-- and FS47.3; 2027-01-01).
-- ============================================================================
--
-- finance_entries.category: what an entry is for, when the person has said it.
-- Empty means that it is read from its words each time (src/lib/finance/month.ts).
--
-- finance_entries.source_ref: where an entry came from by itself: a payment that
-- went through on Ionexa Payments, its fee, or its refund
-- (src/lib/finance/sales.ts). One of each for each payment, whatever is
-- delivered twice. Empty for everything a person wrote.
--
-- BEFORE THIS IS RUN the month is shown, a category cannot be changed, and no
-- sale writes itself. Nothing that is there changes.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop index if exists public.finance_entries_source_idx;
--              alter table public.finance_entries drop column if exists source_ref;
--              alter table public.finance_entries drop column if exists category;
--              (the entries stay; what was said of their category goes)
-- ============================================================================

alter table public.finance_entries add column if not exists category text;
alter table public.finance_entries add column if not exists source_ref text;

alter table public.finance_entries drop constraint if exists finance_entries_category_check;
alter table public.finance_entries add constraint finance_entries_category_check
  check (category is null or category in ('sales', 'other_income', 'goods', 'rent', 'utilities', 'staff', 'taxes', 'marketing', 'travel', 'equipment', 'services', 'other'));
alter table public.finance_entries drop constraint if exists finance_entries_source_check;
alter table public.finance_entries add constraint finance_entries_source_check
  check (source_ref is null or char_length(source_ref) between 1 and 120);

create unique index if not exists finance_entries_source_idx on public.finance_entries (user_id, source_ref) where source_ref is not null;

comment on column public.finance_entries.category is 'What it is for, when the person has said it; null is read from its words (src/lib/finance/month.ts).';
comment on column public.finance_entries.source_ref is 'The payment it came from by itself: payment:<session>, payment:<session>:fee or payment:<session>:refund (src/lib/finance/sales.ts); null when a person wrote it.';

-- ───────────────────────────── 20270117000000_dashboard_alerts.sql ─────────────────────────────
-- ============================================================================
-- A NUMBER THAT IS WATCHED (docs/QUEUE.md DB49.4; 2027-01-01).
-- ============================================================================
--
-- dashboard_alerts: one big number of one of the person's dashboards, the limit
-- they set for it, and whether it was past it the last time it was worked out
-- (src/lib/dashboards/source.ts, api/cron/dashboard-alerts, every quarter of an
-- hour). One for each number. The dashboard goes, its alerts go.
--
-- Read and written by its owner through row level security (api/dashboards/alerts).
--
-- BEFORE THIS IS RUN the button says that a step is missing, and nobody is told
-- about a number. Nothing that is there changes.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.dashboard_alerts;
--              (the dashboards stay; what was watched is forgotten)
-- ============================================================================

create table if not exists public.dashboard_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  canvas_id uuid not null references public.user_canvases(id) on delete cascade,
  tile_id text not null check (char_length(tile_id) between 1 and 40),
  above boolean not null,
  limit_value numeric not null,
  timezone text not null check (char_length(timezone) between 1 and 64),
  passed boolean not null default false,
  last_value numeric,
  checked_at timestamptz,
  told_at timestamptz,
  created_at timestamptz not null default now(),
  unique (canvas_id, tile_id)
);

create index if not exists dashboard_alerts_user_idx on public.dashboard_alerts (user_id);
create index if not exists dashboard_alerts_checked_idx on public.dashboard_alerts (checked_at nulls first);

alter table public.dashboard_alerts enable row level security;

revoke all on public.dashboard_alerts from anon, authenticated;
grant select, insert, update, delete on public.dashboard_alerts to authenticated;

drop policy if exists "select_own_dashboard_alerts" on public.dashboard_alerts;
create policy "select_own_dashboard_alerts" on public.dashboard_alerts
  for select using (auth.uid() = user_id);

-- On one's own dashboard and no other: the account of the dashboard is asked as well.
drop policy if exists "insert_own_dashboard_alerts" on public.dashboard_alerts;
create policy "insert_own_dashboard_alerts" on public.dashboard_alerts
  for insert with check (auth.uid() = user_id and exists (select 1 from public.user_canvases c where c.id = canvas_id and c.user_id = auth.uid()));

drop policy if exists "update_own_dashboard_alerts" on public.dashboard_alerts;
create policy "update_own_dashboard_alerts" on public.dashboard_alerts
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id and exists (select 1 from public.user_canvases c where c.id = canvas_id and c.user_id = auth.uid()));

drop policy if exists "delete_own_dashboard_alerts" on public.dashboard_alerts;
create policy "delete_own_dashboard_alerts" on public.dashboard_alerts
  for delete using (auth.uid() = user_id);

comment on table public.dashboard_alerts is
  'A number of a dashboard that is watched, its limit and whether it was past it when last worked out (api/dashboards/alerts, api/cron/dashboard-alerts).';

-- ───────────────────────────── 20270118000000_evening_note.sql ─────────────────────────────
-- ============================================================================
-- THE EVENING NOTE (docs/QUEUE.md GO45.4; 2027-01-01): who wants one, at what hour
-- of their own day, and the last evening one went out. Beside the morning's wish,
-- in the same row (20270112000000, src/lib/evening/note.ts).
-- ============================================================================
--
-- OFF UNTIL SOMEBODY TURNS IT ON. `last_evening` is the server's: it is claimed
-- in one statement before a note is made, so two runs never send two.
--
-- BEFORE THIS IS RUN the setting says that it is not ready yet, and the morning
-- note goes on as it was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.morning_notes drop column if exists evening,
--                drop column if exists evening_hour, drop column if exists last_evening;
--              (nobody gets an evening note; the ones that were sent stay in the bell)
-- ============================================================================

alter table public.morning_notes add column if not exists evening boolean not null default false;
alter table public.morning_notes add column if not exists evening_hour smallint not null default 20;
alter table public.morning_notes add column if not exists last_evening date;
alter table public.morning_notes drop constraint if exists morning_notes_evening_hour_check;
alter table public.morning_notes add constraint morning_notes_evening_hour_check check (evening_hour between 17 and 23);

create index if not exists morning_notes_evening_idx on public.morning_notes (evening_hour) where evening;

grant insert (evening, evening_hour), update (evening, evening_hour) on public.morning_notes to authenticated;

comment on column public.morning_notes.evening is 'Whether an evening note is wanted (src/lib/evening/note.ts).';
comment on column public.morning_notes.last_evening is 'The last day an evening note was made for: the server''s alone.';

-- ───────────────────────────── 20270119000000_team_space.sql ─────────────────────────────
-- ============================================================================
-- THE TEAM'S SPACE (docs/QUEUE.md TM46.1 to TM46.6; 2027-01-01): what each person
-- may do, what the team has in common, a link that asks somebody in and ends by
-- itself, and who did what.
-- ============================================================================
--
-- team_members.access: admin, member or viewer. The owner is the account the rows
-- belong to, and is in no row. What each may do is in src/lib/team/space.ts.
--
-- team_items: a thing of somebody's that they put in the team's space. The thing
-- stays theirs and stays where it is: this names it, and the server reads it for
-- the others (src/lib/team/space-store.ts). When somebody is taken off the team,
-- what they had put there is copied to the owner, and their own stays with them.
--
-- team_invite_links: the hash of a link that asks one person in, for seven days.
--
-- team_comments: what somebody wrote beside a part of something common, the answers
-- under it, whom they named, and whether it is settled. With an account go its words
-- here and its lines in the log; what others answered stays, on its own. `proposal`
-- is one section of a document written again because the comment asked for it, and
-- it changes nothing until whoever has the document puts it in (src/lib/team/propose.ts).
--
-- team_log: who did what, for the people of the team.
--
-- THE SERVER'S ALONE: row level security is on, no policy is given, and nobody
-- but the service role reads or writes them. Every request asks first who the
-- person is in that team.
--
-- BEFORE THIS IS RUN the team's page is as it was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.team_comments, public.team_log, public.team_invite_links, public.team_items;
--              alter table public.team_members drop column if exists access;
--              alter table public.business_profiles drop column if exists team_shared;
--              (the people stay in the team; what was in common is each one's own again)
-- ============================================================================

alter table public.team_members add column if not exists access text not null default 'member';
alter table public.team_members drop constraint if exists team_members_access_check;
alter table public.team_members add constraint team_members_access_check check (access in ('admin', 'member', 'viewer'));
comment on column public.team_members.access is 'What they may do in the team''s space (src/lib/team/space.ts). Written by the server alone.';

-- One business for the team: said by whoever has it, and written by the server alone (the account has no right to write this column).
alter table if exists public.business_profiles add column if not exists team_shared boolean not null default false;

create table if not exists public.team_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  shared_by uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('document', 'slides', 'sheet', 'dashboard')),
  item_id uuid not null,
  title text not null default '' check (char_length(title) <= 200),
  created_at timestamptz not null default now(),
  unique (owner_id, kind, item_id)
);
create index if not exists team_items_owner_idx on public.team_items (owner_id, created_at desc);
create index if not exists team_items_shared_by_idx on public.team_items (shared_by);

create table if not exists public.team_invite_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique check (char_length(token_hash) = 64),
  access text not null check (access in ('admin', 'member', 'viewer')),
  expires_at timestamptz not null,
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists team_invite_links_owner_idx on public.team_invite_links (owner_id, created_at desc);

create table if not exists public.team_comments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  item uuid not null references public.team_items(id) on delete cascade,
  reply_to uuid references public.team_comments(id) on delete set null,
  part text not null default '' check (char_length(part) <= 120),
  part_name text not null default '' check (char_length(part_name) <= 120),
  user_id uuid not null references auth.users(id) on delete cascade,
  author text not null default '' check (char_length(author) <= 120),
  body text not null check (char_length(body) between 1 and 1500),
  proposal jsonb check (pg_column_size(proposal) <= 200000),
  proposal_state text check (proposal_state in ('open', 'used', 'left')),
  done_at timestamptz,
  done_by text check (char_length(done_by) <= 120),
  created_at timestamptz not null default now()
);
create index if not exists team_comments_item_idx on public.team_comments (item, created_at);
create index if not exists team_comments_user_idx on public.team_comments (user_id);

create table if not exists public.team_log (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  who uuid not null references auth.users(id) on delete cascade,
  who_name text not null default '' check (char_length(who_name) <= 120),
  what text not null check (what in ('invited', 'joined', 'access', 'removed', 'shared', 'unshared', 'copied', 'kept')),
  about text not null default '' check (char_length(about) <= 200),
  at timestamptz not null default now()
);
create index if not exists team_log_owner_idx on public.team_log (owner_id, at desc);

alter table public.team_items enable row level security;
alter table public.team_invite_links enable row level security;
alter table public.team_log enable row level security;
alter table public.team_comments enable row level security;
revoke all on public.team_items, public.team_invite_links, public.team_log, public.team_comments from anon, authenticated;

comment on table public.team_items is 'What a team has in common, by name; the thing itself stays its owner''s (src/lib/team/space-store.ts).';
comment on table public.team_invite_links is 'Links that ask one person into a team, seven days each; the hash alone (src/app/api/team/join/route.ts).';
comment on table public.team_comments is 'What was written beside something common (src/lib/team/comments-store.ts).';
comment on table public.team_log is 'Who did what in a team''s space (src/lib/team/space-store.ts).';

-- ───────────────────────────── 20270120000000_receipt_tax.sql ─────────────────────────────
-- ============================================================================
-- THE VAT AND THE TAX NUMBER THAT A RECEIPT SAYS (docs/QUEUE.md FS47.1;
-- 2027-01-02).
-- ============================================================================
--
-- finance_entries.vat: the VAT that the paper itself says is inside the amount,
-- in euro, as the person left it in the field before pressing «save»
-- (src/lib/finance/receipt.ts). Never worked out from a rate. Empty when the
-- paper does not say it, and for every entry written in words. It is not held to
-- be under the amount here: the amount can be put right later on its own, and that
-- must not fail because of it.
--
-- finance_entries.tax_number: the tax number of whoever issued it, for the
-- accountant's file (src/lib/finance/month.ts).
--
-- BEFORE THIS IS RUN a receipt is read and written as it is today, without the
-- two fields. Nothing that is there changes.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.finance_entries drop column if exists vat;
--              alter table public.finance_entries drop column if exists tax_number;
--              (the entries stay; the VAT and the tax numbers go)
-- ============================================================================

alter table public.finance_entries add column if not exists vat numeric(14, 2);
alter table public.finance_entries add column if not exists tax_number text;

alter table public.finance_entries drop constraint if exists finance_entries_vat_check;
alter table public.finance_entries add constraint finance_entries_vat_check check (vat is null or vat > 0);
alter table public.finance_entries drop constraint if exists finance_entries_tax_number_check;
alter table public.finance_entries add constraint finance_entries_tax_number_check check (tax_number is null or tax_number ~ '^[A-Z0-9]{5,16}$');

comment on column public.finance_entries.vat is 'The VAT that the receipt itself says is inside the amount (src/lib/finance/receipt.ts); null when it does not say.';
comment on column public.finance_entries.tax_number is 'The tax number of whoever issued the receipt (src/lib/finance/receipt.ts).';

-- ───────────────────────────── 20270121000000_team_write.sql ─────────────────────────────
-- ============================================================================
-- A TEAM WRITES ONE DOCUMENT TOGETHER (docs/QUEUE.md CO51.1, CO51.4 and CO51.5;
-- 2027-01-02), and has a whole project in common (TM46.3): what the team may do with each common thing, a document that
-- several people write at once, and who changed what.
-- ============================================================================
--
-- team_items.lets: what the team may do with it: see it, write beside it
-- (comment), or write in it. Said by whoever put it there or an admin. What a
-- person may do is the less of this and of their own place in the team
-- (src/lib/team/space.ts).
--
-- user_documents.rev: how many times its words have changed. A trigger counts,
-- whoever writes: a page that saves says which number it was made from, and one
-- made from an older number is not written over the newer; the page puts the two
-- together and tries again (src/lib/team/merge.ts, together-store.ts).
--
-- team_edits: who changed what in a common document, one row for each sitting
-- of each person: the paragraphs as they were and as they became, and the whole
-- as it was before, so that it can be brought back. The newest eighty of each
-- document stay.
--
-- team_here: who has it open now, and where. A row a person, a few seconds old.
--
-- THE SERVER'S ALONE, like the rest of a team's space
-- (20270119000000_team_space.sql, which is run first).
--
-- BEFORE THIS IS RUN what is common is seen and commented on, as it was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.team_edits, public.team_here;
--              drop trigger if exists user_documents_rev on public.user_documents;
--              drop function if exists public.count_document_change();
--              drop function if exists public.team_edits_trim();
--              alter table public.user_documents drop column if exists rev;
--              alter table public.team_items drop column if exists lets;
--              delete from public.team_items where kind = 'project';
--              (every document stays as it was last written, every project where it is)
-- ============================================================================

alter table public.team_items add column if not exists lets text not null default 'comment';
alter table public.team_items drop constraint if exists team_items_lets_check;
alter table public.team_items add constraint team_items_lets_check check (lets in ('see', 'comment', 'write'));
-- A project is a thing in common too (TM46.3, src/lib/team/project.ts).
alter table public.team_items drop constraint if exists team_items_kind_check;
alter table public.team_items add constraint team_items_kind_check check (kind in ('document', 'slides', 'sheet', 'dashboard', 'project'));
comment on column public.team_items.lets is 'What the team may do with it: see, comment or write (src/lib/team/space.ts).';

alter table public.team_log drop constraint if exists team_log_what_check;
alter table public.team_log add constraint team_log_what_check
  check (what in ('invited', 'joined', 'access', 'removed', 'shared', 'unshared', 'copied', 'kept', 'lets'));

alter table public.user_documents add column if not exists rev bigint not null default 0;
comment on column public.user_documents.rev is 'How many times its words have changed; counted by a trigger, and asked of whoever saves a document that a team writes together (src/lib/team/together-store.ts).';

create or replace function public.count_document_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- Whoever writes the row does not choose the number.
  new.rev := old.rev + (case when new.content is distinct from old.content then 1 else 0 end);
  return new;
end;
$$;
revoke all on function public.count_document_change() from public, anon, authenticated;
drop trigger if exists user_documents_rev on public.user_documents;
create trigger user_documents_rev before update on public.user_documents
  for each row execute function public.count_document_change();

create table if not exists public.team_edits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  item uuid not null references public.team_items(id) on delete cascade,
  who uuid not null references auth.users(id) on delete cascade,
  who_name text not null default '' check (char_length(who_name) <= 120),
  changes jsonb not null default '[]'::jsonb check (pg_column_size(changes) <= 400000),
  before text not null default '' check (char_length(before) <= 500000),
  since timestamptz not null default now(),
  at timestamptz not null default now()
);
create index if not exists team_edits_item_idx on public.team_edits (item, at desc);
create index if not exists team_edits_who_idx on public.team_edits (who);

create or replace function public.team_edits_trim()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.team_edits e
  where e.id in (select id from public.team_edits where item = new.item order by at desc, id desc offset 80);
  return null;
end;
$$;
revoke all on function public.team_edits_trim() from public, anon, authenticated;
drop trigger if exists team_edits_trim on public.team_edits;
create trigger team_edits_trim after insert on public.team_edits
  for each row execute function public.team_edits_trim();

create table if not exists public.team_here (
  item uuid not null references public.team_items(id) on delete cascade,
  who uuid not null references auth.users(id) on delete cascade,
  who_name text not null default '' check (char_length(who_name) <= 120),
  place int not null default -1,
  at timestamptz not null default now(),
  primary key (item, who)
);
create index if not exists team_here_who_idx on public.team_here (who);

alter table public.team_edits enable row level security;
alter table public.team_here enable row level security;
revoke all on public.team_edits, public.team_here from anon, authenticated;

comment on table public.team_edits is 'Who changed what in a document that a team writes together, a row for each sitting (src/lib/team/together-store.ts).';
comment on table public.team_here is 'Who has a common document open now (src/lib/team/together-store.ts).';

-- ───────────────────────────── 20270122000000_team_things.sql ─────────────────────────────
-- ============================================================================
-- A SHEET, A PRESENTATION AND A WHITEBOARD WRITTEN BY SEVERAL PEOPLE AT ONCE
-- (docs/QUEUE.md CO51.1; 2027-01-02), as a document already is
-- (20270121000000_team_write.sql, which is run first).
-- ============================================================================
--
-- user_sheets.rev, ai_presentations.rev, user_canvases.rev: how many times
-- what is in it has changed. A trigger counts, whoever writes: the page that saves says which
-- number it was made from, and one made from an older number is not written
-- over the newer; the page puts the two together and tries again
-- (src/lib/team/things.ts, things-store.ts).
--
-- Who changed what and who is here are kept where a document's are
-- (public.team_edits, public.team_here).
--
-- team_items.kind: a whiteboard can be put in common too.
--
-- BEFORE THIS IS RUN a sheet and a presentation in common are seen, spoken of
-- and copied, as they were, and a whiteboard cannot be put there.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: delete from public.team_items where kind = 'whiteboard';
--              alter table public.team_items drop constraint if exists team_items_kind_check;
--              alter table public.team_items add constraint team_items_kind_check
--                check (kind in ('document', 'slides', 'sheet', 'dashboard', 'project'));
--              drop trigger if exists user_canvases_rev on public.user_canvases;
--              drop function if exists public.count_canvas_change();
--              alter table public.user_canvases drop column if exists rev;
--              drop trigger if exists user_sheets_rev on public.user_sheets;
--              drop trigger if exists ai_presentations_rev on public.ai_presentations;
--              drop function if exists public.count_sheet_change();
--              drop function if exists public.count_deck_change();
--              alter table public.user_sheets drop column if exists rev;
--              alter table public.ai_presentations drop column if exists rev;
--              (every sheet, presentation and board stays as it was last written)
-- ============================================================================

alter table public.user_sheets add column if not exists rev bigint not null default 0;
comment on column public.user_sheets.rev is 'How many times its cells have changed; counted by a trigger, and asked of whoever saves a sheet that a team writes together (src/lib/team/things-store.ts).';
alter table public.ai_presentations add column if not exists rev bigint not null default 0;
comment on column public.ai_presentations.rev is 'How many times its slides have changed; counted by a trigger, and asked of whoever saves a presentation that a team writes together (src/lib/team/things-store.ts).';

create or replace function public.count_sheet_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- Whoever writes the row does not choose the number.
  new.rev := old.rev + (case when new.books is distinct from old.books then 1 else 0 end);
  return new;
end;
$$;
revoke all on function public.count_sheet_change() from public, anon, authenticated;
drop trigger if exists user_sheets_rev on public.user_sheets;
create trigger user_sheets_rev before update on public.user_sheets
  for each row execute function public.count_sheet_change();

create or replace function public.count_deck_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.rev := old.rev + (case when new.slides is distinct from old.slides then 1 else 0 end);
  return new;
end;
$$;
revoke all on function public.count_deck_change() from public, anon, authenticated;
drop trigger if exists ai_presentations_rev on public.ai_presentations;
create trigger ai_presentations_rev before update on public.ai_presentations
  for each row execute function public.count_deck_change();

alter table public.user_canvases add column if not exists rev bigint not null default 0;
comment on column public.user_canvases.rev is 'How many times what is on it has changed; counted by a trigger, and asked of whoever saves a whiteboard that a team writes together (src/lib/team/things-store.ts).';

create or replace function public.count_canvas_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.rev := old.rev + (case when new.content is distinct from old.content then 1 else 0 end);
  return new;
end;
$$;
revoke all on function public.count_canvas_change() from public, anon, authenticated;
drop trigger if exists user_canvases_rev on public.user_canvases;
create trigger user_canvases_rev before update on public.user_canvases
  for each row execute function public.count_canvas_change();

alter table public.team_items drop constraint if exists team_items_kind_check;
alter table public.team_items add constraint team_items_kind_check check (kind in ('document', 'slides', 'sheet', 'dashboard', 'project', 'whiteboard'));

-- ───────────────────────────── 20270123000000_api_keys.sql ─────────────────────────────
-- ============================================================================
-- KEYS TO THE IONEXA API (docs/QUEUE.md PAR-28, 2027-01-02; the switch
-- "public-api").
-- ============================================================================
--
-- public.api_keys: one row for each key that somebody made in Settings. THE
-- KEY IS NOT HERE: only what it hashes to, and its first letters, by which its
-- person tells one from another. It is shown once, when it is made
-- (src/lib/api/keys-store.ts).
--
-- Written and read by the service role alone, after the route has asked who
-- somebody is: no account reads a hash, its own or another's.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.api_keys; (every key stops
--              working at once, and nothing else changes)
-- ============================================================================

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  starts text not null check (starts ~ '^ion_[A-Za-z0-9_-]{4}$'),
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists api_keys_user_idx on public.api_keys (user_id, created_at desc);

alter table public.api_keys enable row level security;
revoke all on public.api_keys from anon, authenticated;

comment on table public.api_keys is 'Keys to the Ionexa API: what each hashes to and its first letters, never the key (src/lib/api/keys-store.ts).';

-- ───────────────────────────── 20270124000000_memory_care.sql ─────────────────────────────
-- ============================================================================
-- A MEMORY THAT KNOWS WHAT MAY HAVE CHANGED (docs/QUEUE.md 1.2, 2027-01-02;
-- the switch "memory-care").
-- ============================================================================
--
-- 1. public.chat_memory_past: what somebody's memory said until something newer
--    took its place («lives in Athens», then «lives in Patras»). The old line
--    LEAVES public.chat_memory, so that no tool that reads it, today's or next
--    year's, can be told both. It is kept here, for its person to read, to
--    bring back or to delete.
-- 2. public.chat_memory_uses: which tool was told which line, and when last.
-- 3. Four functions, because chat_memory has no update policy on purpose:
--    memory_confirm()     «this still holds», by its person
--    memory_put_aside()   the older lines that a newer one replaced
--    memory_bring_back()  «no, the older one holds»
--    memory_told()        written by the server alone, after a tool has read
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: insert into public.chat_memory (user_id, memory_text, memory_fold, surface, kind, times_seen, created_at, last_seen_at)
--                select user_id, memory_text, memory_fold, surface, kind, times_seen, learned_at, last_seen_at from public.chat_memory_past
--                on conflict do nothing;
--              drop function if exists public.memory_confirm(uuid), public.memory_put_aside(uuid[], uuid), public.memory_bring_back(uuid), public.memory_told(uuid, uuid[], text);
--              drop table if exists public.chat_memory_uses, public.chat_memory_past;
-- ============================================================================

create table if not exists public.chat_memory_past (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_text text not null,
  memory_fold text,
  surface text not null default 'chat',
  kind text not null default 'fact',
  times_seen integer not null default 1,
  learned_at timestamptz not null,
  last_seen_at timestamptz not null,
  source_conversation_id uuid references public.chat_conversations(id) on delete set null,
  replaced_by uuid references public.chat_memory(id) on delete set null,
  put_aside_at timestamptz not null default now()
);
create index if not exists chat_memory_past_user_idx on public.chat_memory_past (user_id, put_aside_at desc);
create index if not exists chat_memory_past_replaced_idx on public.chat_memory_past (replaced_by);

create table if not exists public.chat_memory_uses (
  memory_id uuid not null references public.chat_memory(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  surface text not null check (surface in ('chat', 'website', 'presentation', 'posts', 'coding', 'agent', 'document')),
  last_used_at timestamptz not null default now(),
  primary key (memory_id, surface)
);
create index if not exists chat_memory_uses_user_idx on public.chat_memory_uses (user_id);

alter table public.chat_memory_past enable row level security;
alter table public.chat_memory_uses enable row level security;
revoke all on public.chat_memory_past, public.chat_memory_uses from anon, authenticated;
grant select, delete on public.chat_memory_past to authenticated;
grant select on public.chat_memory_uses to authenticated;

drop policy if exists "select_own_chat_memory_past" on public.chat_memory_past;
create policy "select_own_chat_memory_past" on public.chat_memory_past for select using (auth.uid() = user_id);
drop policy if exists "delete_own_chat_memory_past" on public.chat_memory_past;
create policy "delete_own_chat_memory_past" on public.chat_memory_past for delete using (auth.uid() = user_id);
drop policy if exists "select_own_chat_memory_uses" on public.chat_memory_uses;
create policy "select_own_chat_memory_uses" on public.chat_memory_uses for select using (auth.uid() = user_id);

-- «This still holds.»
create or replace function public.memory_confirm(p_id uuid)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'memory_confirm: no authenticated user' using errcode = '28000';
  end if;
  update public.chat_memory set confirmed_at = now() where id = p_id and user_id = auth.uid() returning confirmed_at into v_at;
  return v_at;
end;
$fn$;

-- What a newer line replaced. Nothing that is not the caller's moves, and the newer line must be theirs and not one of the older ones.
create or replace function public.memory_put_aside(p_old uuid[], p_new uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_count integer := 0;
begin
  if v_user is null then
    raise exception 'memory_put_aside: no authenticated user' using errcode = '28000';
  end if;
  if not exists (select 1 from public.chat_memory where id = p_new and user_id = v_user) then
    return 0;
  end if;
  with gone as (
    delete from public.chat_memory
     where user_id = v_user and id = any (coalesce(p_old, '{}')) and id <> p_new
    returning *
  )
  insert into public.chat_memory_past (id, user_id, memory_text, memory_fold, surface, kind, times_seen, learned_at, last_seen_at, source_conversation_id, replaced_by)
  select id, user_id, memory_text, memory_fold, surface, kind, times_seen, created_at, last_seen_at, source_conversation_id, p_new from gone
  on conflict (id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$fn$;

-- «No, the older one holds»: it comes back confirmed, and what had taken its place steps aside for it.
create or replace function public.memory_bring_back(p_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_old public.chat_memory_past%rowtype;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'memory_bring_back: no authenticated user' using errcode = '28000';
  end if;
  delete from public.chat_memory_past where id = p_id and user_id = v_user returning * into v_old;
  if v_old.id is null then
    return null;
  end if;
  insert into public.chat_memory (id, user_id, memory_text, memory_fold, surface, kind, times_seen, created_at, last_seen_at, confirmed_at, source_conversation_id)
  values (v_old.id, v_user, v_old.memory_text, v_old.memory_fold, v_old.surface, v_old.kind, v_old.times_seen, v_old.learned_at, now(), now(), v_old.source_conversation_id)
  -- It was said again in the meantime: that line is this one.
  on conflict (user_id, memory_fold) where memory_fold is not null
  do update set confirmed_at = now(), last_seen_at = now(), times_seen = chat_memory.times_seen + excluded.times_seen
  returning id into v_id;
  if v_old.replaced_by is not null and v_old.replaced_by <> v_id then
    perform public.memory_put_aside(array[v_old.replaced_by], v_id);
  end if;
  return v_id;
end;
$fn$;

-- Which lines a tool was told. By the server, for the person it works for.
create or replace function public.memory_told(p_user uuid, p_ids uuid[], p_surface text)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_count integer := 0;
begin
  insert into public.chat_memory_uses (memory_id, user_id, surface)
  select m.id, m.user_id, p_surface from public.chat_memory m where m.user_id = p_user and m.id = any (coalesce(p_ids, '{}'))
  on conflict (memory_id, surface) do update set last_used_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$fn$;

revoke all on function public.memory_confirm(uuid), public.memory_put_aside(uuid[], uuid), public.memory_bring_back(uuid), public.memory_told(uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.memory_confirm(uuid), public.memory_put_aside(uuid[], uuid), public.memory_bring_back(uuid) to authenticated, service_role;
grant execute on function public.memory_told(uuid, uuid[], text) to service_role;

comment on table public.chat_memory_past is 'What a memory said until something newer took its place (src/lib/memory/care.ts). No tool reads it.';
comment on table public.chat_memory_uses is 'Which tool was told which line of a memory, and when last. Written by memory_told() alone.';

-- ───────────────────────────── 20270125000000_ready_answers.sql ─────────────────────────────
-- ============================================================================
-- THE SAME QUESTION TWICE (docs/BUILD-SPECS.md 2.14, the PERSONAL space only;
-- docs/QUEUE.md E.7, 2027-01-02; the switch "ready-answers").
-- ============================================================================
--
-- 1. public.ready_answers: what somebody was answered in Chat, by what they
--    asked and what the model knew when it answered. Asked again by the SAME
--    person within its days, it is given at once, for a quarter of the price.
--    Nobody else is ever given it: every row is one account's, every read names
--    it, and it goes with the account.
-- 2. public.ready_counts: one row for each day, for the owner: how many times,
--    what it saved, how often somebody asked again all the same. Nobody is in it.
--
-- THERE IS NO SPACE SHARED BY PEOPLE. The owner's own rule is that he sees what
-- the check for personal data does (docs/PERSONAL-DATA-CHECK.md) before there is.
--
-- Written and read by the server alone. Idempotent. No DROP TABLE, no TRUNCATE,
-- no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop function if exists public.ready_hit(uuid, uuid, integer), public.ready_count(integer, integer, integer);
--              drop table if exists public.ready_answers, public.ready_counts;
-- ============================================================================

create table if not exists public.ready_answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (key ~ '^[0-9a-f]{64}$'),
  message_id uuid references public.chat_messages(id) on delete cascade,
  answer text not null,
  credits integer not null check (credits >= 0),
  cost_usd numeric not null default 0 check (cost_usd >= 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (user_id, key)
);
create index if not exists ready_answers_message_idx on public.ready_answers (message_id);
create index if not exists ready_answers_expires_idx on public.ready_answers (expires_at);

create table if not exists public.ready_counts (
  day date primary key default current_date,
  given integer not null default 0,
  credits integer not null default 0,
  saved_usd numeric not null default 0,
  asked_again integer not null default 0,
  disliked integer not null default 0,
  kept integer not null default 0
);

alter table public.ready_answers enable row level security;
alter table public.ready_counts enable row level security;
revoke all on public.ready_answers, public.ready_counts from anon, authenticated;

-- One was given: counted, with what it took and what it saved.
create or replace function public.ready_hit(p_id uuid, p_user uuid, p_credits integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_cost numeric;
begin
  select cost_usd into v_cost from public.ready_answers where id = p_id and user_id = p_user;
  if v_cost is null then
    return false;
  end if;
  insert into public.ready_counts (day, given, credits, saved_usd) values (current_date, 1, greatest(p_credits, 0), v_cost)
  on conflict (day) do update set given = ready_counts.given + 1, credits = ready_counts.credits + excluded.credits, saved_usd = ready_counts.saved_usd + excluded.saved_usd;
  return true;
end;
$fn$;

-- The rest of what the owner reads.
create or replace function public.ready_count(p_again integer, p_disliked integer, p_kept integer)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $fn$
  insert into public.ready_counts (day, asked_again, disliked, kept) values (current_date, greatest(p_again, 0), greatest(p_disliked, 0), greatest(p_kept, 0))
  on conflict (day) do update set asked_again = ready_counts.asked_again + excluded.asked_again, disliked = ready_counts.disliked + excluded.disliked, kept = ready_counts.kept + excluded.kept;
$fn$;

revoke all on function public.ready_hit(uuid, uuid, integer), public.ready_count(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.ready_hit(uuid, uuid, integer), public.ready_count(integer, integer, integer) to service_role;

comment on table public.ready_answers is 'What one person was answered in Chat, to be given to THEM again when they ask the same (src/lib/ready/store.ts). Never to anybody else.';
comment on table public.ready_counts is 'How ready answers went, by day. Nobody is in it.';

-- ───────────────────────────── 20270126000000_shared_templates.sql ─────────────────────────────
-- ============================================================================
-- WHAT WORKED, FOR OTHERS TOO (docs/BUILD-SPECS.md 2.14 Ζ.2; docs/QUEUE.md E.8,
-- 2027-01-02; the switch "shared-templates").
-- ============================================================================
--
-- 1. public.offered_templates: an automation or a helper that worked five times
--    and that its maker SAID may be given to others, as it will be given: with
--    the addresses, the accounts, the files and the names taken out, and read by
--    them before they press. It waits for the owner. It goes with the account.
-- 2. public.shared_templates: the ones the owner said yes to. WHO MADE IT IS NOT
--    IN IT, and nothing in it says so. The only line between the two is the
--    offer's own (shared_id), which its maker needs to take it back, and which is
--    gone when the account is.
--
-- Written and read by the server alone. Idempotent. No DROP TABLE, no TRUNCATE,
-- no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop function if exists public.template_decide(uuid, boolean), public.template_taken(uuid);
--              drop table if exists public.offered_templates, public.shared_templates;
-- ============================================================================

create table if not exists public.shared_templates (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('automation', 'helper')),
  locale text not null,
  name text not null check (char_length(name) between 1 and 60),
  about text not null check (char_length(about) between 1 and 300),
  body jsonb not null,
  taken integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists shared_templates_shown_idx on public.shared_templates (kind, locale, taken desc);

create table if not exists public.offered_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('automation', 'helper')),
  source_id uuid not null,
  locale text not null,
  name text not null check (char_length(name) between 1 and 60),
  about text not null check (char_length(about) between 1 and 300),
  body jsonb not null,
  -- Whether the second layer (a small model) read it and found nobody in it. False: it could not be asked, and the owner is told.
  looked boolean not null default false,
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'refused')),
  shared_id uuid references public.shared_templates(id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (user_id, kind, source_id)
);
create index if not exists offered_templates_waiting_idx on public.offered_templates (created_at) where status = 'waiting';

alter table public.shared_templates enable row level security;
alter table public.offered_templates enable row level security;
revoke all on public.shared_templates, public.offered_templates from anon, authenticated;

-- The owner's yes or no, once: with a yes, what was offered is copied without its maker.
create or replace function public.template_decide(p_offer uuid, p_yes boolean)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v public.offered_templates%rowtype;
  v_shared uuid;
begin
  select * into v from public.offered_templates where id = p_offer and status = 'waiting' for update;
  if v.id is null then
    return 'none';
  end if;
  if p_yes then
    insert into public.shared_templates (kind, locale, name, about, body) values (v.kind, v.locale, v.name, v.about, v.body) returning id into v_shared;
  end if;
  update public.offered_templates set status = case when p_yes then 'approved' else 'refused' end, shared_id = v_shared, decided_at = now() where id = v.id;
  return case when p_yes then 'approved' else 'refused' end;
end;
$fn$;

create or replace function public.template_taken(p_id uuid)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $fn$
  update public.shared_templates set taken = taken + 1 where id = p_id;
$fn$;

revoke all on function public.template_decide(uuid, boolean), public.template_taken(uuid) from public, anon, authenticated;
grant execute on function public.template_decide(uuid, boolean), public.template_taken(uuid) to service_role;

comment on table public.shared_templates is 'Automations and helpers that worked for somebody and that the owner said others may begin from. Who made them is not here.';
comment on table public.offered_templates is 'What its maker said may be given to others, as it would be given; it waits for the owner (src/lib/templates/store.ts).';

-- ───────────────────────────── 20270127000000_second_step.sql ─────────────────────────────
-- ============================================================================
-- A SECOND CODE AT THE SIGN-IN, FOR WHOEVER TURNS IT ON (docs/SECURITY-REPORT.md
-- ΑΣ2-1.1; docs/QUEUE.md SA3, 2027-01-02; the switch "second-step").
-- ============================================================================
--
-- The code itself is Supabase's own (an authenticator app, TOTP; auth.mfa_factors).
-- What is here:
--
-- 1. public.recovery_codes: ten codes that are shown once, for a lost phone. Only
--    their hashes are kept. One that is used turns the second code off, so that
--    its person comes in and sets it again; nobody is locked out.
-- 2. guard.second_step_ok(): false for a session that has only the password, of
--    an account that asks for the code too. THE DATABASE ASKS IT, and not the
--    pages alone: whoever had the password could otherwise read everything with
--    it straight from the Data API. For tables and functions it is asked once for
--    each request (pgrst.db_pre_request), and for files by a restrictive policy on
--    storage.objects.
--
-- AN ACCOUNT WITHOUT A SECOND CODE IS NOT TOUCHED BY ANY OF IT: the question is
-- one look by user in auth.mfa_factors, and its answer is yes.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
--              drop policy if exists "second_step_on_files" on storage.objects;
--              drop function if exists guard.second_step_gate(), guard.second_step_ok(), public.recovery_use(uuid, text); drop schema if exists guard;
--              drop table if exists public.recovery_codes;
-- If its owner lost the phone AND the codes, in the SQL editor: delete from auth.mfa_factors where user_id = (select id from auth.users where email = '…');
-- ============================================================================

create table if not exists public.recovery_codes (
  user_id uuid not null references auth.users(id) on delete cascade,
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  primary key (user_id, hash)
);
alter table public.recovery_codes enable row level security;
revoke all on public.recovery_codes from anon, authenticated;

-- A SCHEMA THAT THE DATA API DOES NOT SHOW: whoever asks anything has to be able to run the question, signed out too, and in public that would be a function
-- that anybody can call. Here nobody calls it but the Data API itself, before their request.
create schema if not exists guard;
revoke all on schema guard from public;
grant usage on schema guard to anon, authenticated, service_role;

create or replace function guard.second_step_ok()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
begin
  if coalesce(v->>'role', '') <> 'authenticated' or coalesce(v->>'aal', '') = 'aal2' or coalesce(v->>'sub', '') !~ '^[0-9a-fA-F-]{36}$' then
    return true;
  end if;
  return not exists (select 1 from auth.mfa_factors f where f.user_id = (v->>'sub')::uuid and f.status::text = 'verified');
end;
$fn$;

create or replace function guard.second_step_gate()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_ok boolean;
begin
  -- It stands before EVERY request of the site, so a fault of its own lets the request through and is written to the database's log: the pages and the
  -- routes ask for the code as well (src/proxy.ts). A session cannot cause one: its claims are signed.
  begin
    v_ok := guard.second_step_ok();
  exception when others then
    raise log 'second_step_gate: %', sqlerrm;
    v_ok := true;
  end;
  if not v_ok then
    raise sqlstate 'PT403' using message = 'second_step_needed';
  end if;
end;
$fn$;

-- One recovery code, used once.
create or replace function public.recovery_use(p_user uuid, p_hash text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  update public.recovery_codes set used_at = now() where user_id = p_user and hash = p_hash and used_at is null;
  return found;
end;
$fn$;

revoke all on function guard.second_step_ok(), guard.second_step_gate(), public.recovery_use(uuid, text) from public, anon, authenticated;
-- The Data API asks it as whoever is asking, before their request.
grant execute on function guard.second_step_ok(), guard.second_step_gate() to anon, authenticated, service_role;
grant execute on function public.recovery_use(uuid, text) to service_role;

drop policy if exists "second_step_on_files" on storage.objects;
create policy "second_step_on_files" on storage.objects as restrictive for all to authenticated
  using ((select guard.second_step_ok())) with check ((select guard.second_step_ok()));

alter role authenticator set pgrst.db_pre_request = 'guard.second_step_gate';
notify pgrst, 'reload config';

comment on table public.recovery_codes is 'For a lost phone: what each recovery code of an account hashes to, and when it was used (src/lib/auth/recovery-codes.ts).';
comment on function guard.second_step_gate() is 'Asked by the Data API before every request (pgrst.db_pre_request): an account that asks for a second code is not read with the password alone.';

-- ───────────────────────────── 20270128000000_post_plans.sql ─────────────────────────────
-- ============================================================================
-- A MONTH OF POSTS, PLANNED (docs/BUILD-SPECS.md 3Α Posts, scenario 4; 2027-01-02):
-- which day, on which network, about what, and which posts were written from each line.
-- ============================================================================
--
-- NO POST IS IN HERE. The posts are in generated_posts as they always were; a line keeps
-- only the id of the one that was written from it, and a post that is deleted leaves its
-- line behind to be written again.
--
-- WRITTEN BY THE SERVER (src/app/api/posts/month/route.ts), for the plan is paid for and its
-- shape is checked there; the person reads their own and deletes their own.
--
-- BEFORE THIS IS RUN a plan is made and shown, and the screen says that it was not kept.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.post_plans;
--              (the plans go; the posts that were written from them stay)
-- ============================================================================

create table if not exists public.post_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  about text not null check (length(about) between 1 and 1500),
  locale text not null default 'el' check (length(locale) between 2 and 10),
  rows jsonb not null default '[]'::jsonb check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) <= 24),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists post_plans_user_idx on public.post_plans (user_id, created_at desc);

alter table public.post_plans enable row level security;
revoke all on public.post_plans from anon, authenticated;
grant select, delete on public.post_plans to authenticated;

drop policy if exists "own_post_plans_read" on public.post_plans;
create policy "own_post_plans_read" on public.post_plans for select using (auth.uid() = user_id);
drop policy if exists "own_post_plans_delete" on public.post_plans;
create policy "own_post_plans_delete" on public.post_plans for delete using (auth.uid() = user_id);

-- ───────────────────────────── 20270129000000_meeting_outcome.sql ─────────────────────────────
-- ============================================================================
-- WHAT A MEETING DECIDED, AND WHAT IT LEFT OPEN (docs/BUILD-SPECS.md 3Γ Συναντήσεις,
-- scenario 3; 2027-01-02): each on its own, beside the summary that had them in one text.
-- ============================================================================
--
-- NULL SAYS THAT NOBODY LOOKED: a meeting from before this has its summary and no list, and
-- the screen offers to find them. An empty list says that it was looked for and there was none.
--
-- BEFORE THIS IS RUN the two lists are shown once, when the meeting is summed up, and are
-- gone when the page closes; the summary and the actions are kept as they always were.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.meetings drop column if exists outcome;
--              (the lists go; the meetings, their text and their actions stay)
-- ============================================================================

alter table public.meetings add column if not exists outcome jsonb;
alter table public.meetings drop constraint if exists meetings_outcome_check;
alter table public.meetings add constraint meetings_outcome_check
  check (outcome is null or (jsonb_typeof(outcome) = 'object' and jsonb_typeof(outcome -> 'decisions') = 'array' and jsonb_typeof(outcome -> 'open') = 'array'));

-- ───────────────────────────── 20270130000000_lead_board.sql ─────────────────────────────
-- ============================================================================
-- SALES AS A BOARD (docs/BUILD-SPECS.md 3Δ Πωλήσεις, scenarios 1, 3, 6 and 7; 2027-01-02):
-- what a contact is worth, when anything was last done with it, and what of it is written
-- in the finances.
-- ============================================================================
--
-- TOUCHED BY ANYBODY WHO CHANGES IT. `touched_at` is moved by the trigger below when the
-- contact's own words, stage or worth change, whichever screen or import does it, and not by
-- the reminders that the server marks. A contact that nobody touched for two weeks is told
-- of once (src/app/api/cron/lead-reminders/route.ts), and again only after it was touched.
--
-- BEFORE THIS IS RUN Sales is the list it always was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop trigger if exists leads_touched on public.leads; drop function if exists
--              public.lead_touched(); alter table public.leads drop column if exists value,
--              drop column if exists touched_at, drop column if exists quiet_told_at,
--              drop column if exists income_id;
--              (the contacts, their stages and what is in the finances stay)
-- ============================================================================

alter table public.leads add column if not exists value numeric(14, 2);
alter table public.leads drop constraint if exists leads_value_check;
alter table public.leads add constraint leads_value_check check (value is null or value >= 0);
alter table public.leads add column if not exists touched_at timestamptz;
alter table public.leads add column if not exists quiet_told_at timestamptz;
alter table public.leads add column if not exists income_id uuid references public.finance_entries(id) on delete set null;

update public.leads set touched_at = coalesce(stage_changed_at, updated_at, created_at) where touched_at is null;
alter table public.leads alter column touched_at set default now();
alter table public.leads alter column touched_at set not null;

create or replace function public.lead_touched() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if (new.lead_name, new.stage, new.value, new.next_steps, new.cold_email, new.follow_up_email)
     is distinct from (old.lead_name, old.stage, old.value, old.next_steps, old.cold_email, old.follow_up_email) then
    new.touched_at := now();
    new.quiet_told_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.lead_touched() from public, anon, authenticated;

drop trigger if exists leads_touched on public.leads;
create trigger leads_touched before update on public.leads for each row execute function public.lead_touched();

create index if not exists leads_quiet_idx on public.leads (touched_at)
  where quiet_told_at is null and stage in ('new', 'contacted', 'meeting', 'proposal');

-- ───────────────────────────── 20270131000000_trade_picture.sql ─────────────────────────────
-- ============================================================================
-- A PICTURE OF THE CHART BESIDE A TRADE (docs/BUILD-SPECS.md 3Δ Trading, scenario 4; 2027-01-02).
-- ============================================================================
--
-- THE PICTURE IS A FILE OF THE PERSON'S OWN, in Files as every other (public.user_files), so it
-- is counted, shown, exported and deleted with them; a trade only says which one it is. One
-- that is deleted there leaves the trade as it was without it.
--
-- BEFORE THIS IS RUN the log has its notes and says nothing of pictures.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.trades drop column if exists picture_file;
--              (the trades and the pictures both stay; only which is whose goes)
-- ============================================================================

alter table public.trades add column if not exists picture_file uuid references public.user_files(id) on delete set null;

-- ───────────────────────────── 20270201000000_goal_measures.sql ─────────────────────────────
-- ============================================================================
-- A GOAL WITH A NUMBER (docs/BUILD-SPECS.md 3Γ Στόχοι, scenarios 2 and 3; 2027-01-02): what is
-- measured, where it began, where it has to get, and what it was each time somebody looked.
-- ============================================================================
--
-- ONE FOR EACH GOAL, gone with it. What comes from Finances or from Sales is not written here:
-- it is counted from there each time the goal opens (src/lib/goals/measure.ts), so it cannot
-- disagree with them.
--
-- BEFORE THIS IS RUN a goal is its steps, as it always was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.goal_measures;
--              (the numbers go; the goals and their steps stay)
-- ============================================================================

create table if not exists public.goal_measures (
  goal_id uuid primary key references public.ai_missions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  source text not null default 'typed' check (source in ('typed', 'income', 'won')),
  start_value numeric(16, 2) not null default 0,
  target_value numeric(16, 2) not null,
  by_day date,
  readings jsonb not null default '[]'::jsonb check (jsonb_typeof(readings) = 'array' and jsonb_array_length(readings) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint goal_measures_somewhere check (target_value <> start_value)
);

create index if not exists goal_measures_user_idx on public.goal_measures (user_id);

alter table public.goal_measures enable row level security;
revoke all on public.goal_measures from anon, authenticated;
grant select, insert, update, delete on public.goal_measures to authenticated;

-- The goal has to be theirs too: a measure on somebody else's would say that it is there.
drop policy if exists "own_goal_measures" on public.goal_measures;
create policy "own_goal_measures" on public.goal_measures for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.ai_missions m where m.id = goal_id and m.user_id = auth.uid()));

-- ───────────────────────────── 20270202000000_week_note.sql ─────────────────────────────
-- ============================================================================
-- YOUR WEEK, IN CHAT (docs/BUILD-SPECS.md 3Γ Εβδομάδα, scenarios 1 to 4; 2027-01-02): who wants
-- it, on which day and at what hour of their own, and the last one that went out.
-- ============================================================================
--
-- NOTHING IS IN HERE BUT THE WISH, as with the morning and the evening
-- (20270112000000_morning_notes.sql). What a week says is read from the account's own tables
-- when it is sent (src/lib/week/send.ts) and is a message of a talk in Chat, which the person
-- may answer, and delete as every other.
--
-- OFF UNTIL SOMEBODY TURNS IT ON. `last_week` and `week_talk` are the server's.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.morning_notes drop column if exists weekly,
--                drop column if exists weekly_day, drop column if exists weekly_hour,
--                drop column if exists last_week, drop column if exists week_talk;
--              (nobody gets a week; the ones that were sent stay in Chat)
-- ============================================================================

alter table public.morning_notes add column if not exists weekly boolean not null default false;
alter table public.morning_notes add column if not exists weekly_day smallint not null default 1;
alter table public.morning_notes add column if not exists weekly_hour smallint not null default 9;
alter table public.morning_notes add column if not exists last_week date;
alter table public.morning_notes add column if not exists week_talk uuid references public.chat_conversations(id) on delete set null;
alter table public.morning_notes drop constraint if exists morning_notes_weekly_check;
alter table public.morning_notes add constraint morning_notes_weekly_check check (weekly_day between 0 and 6 and weekly_hour between 5 and 22);

create index if not exists morning_notes_weekly_idx on public.morning_notes (weekly_day, weekly_hour) where weekly;

grant insert (weekly, weekly_day, weekly_hour), update (weekly, weekly_day, weekly_hour) on public.morning_notes to authenticated;

comment on column public.morning_notes.weekly is 'Whether the week is wanted as a message in Chat (src/lib/week/note.ts). 0 is Sunday in weekly_day.';
comment on column public.morning_notes.last_week is 'The last day a week was made for: the server''s alone.';

commit;

-- Ο ΕΛΕΓΧΟΣ: μία γραμμή ανά migration.
select 1 as n, '20261208000000_iowork_chats.sql' as migration, case when to_regclass('public.iowork_chats') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 2 as n, '20261217000000_work_stops.sql' as migration, case when to_regclass('public.work_stops') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 3 as n, '20261218000000_iowork_schedules.sql' as migration, case when to_regclass('public.iowork_schedules') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 4 as n, '20261219000000_revoke_unargued_grants.sql' as migration, case when not has_function_privilege('authenticated', 'public.reverse_purchased_credits(uuid, integer, text, text)', 'execute') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 5 as n, '20261220000000_app_records.sql' as migration, case when to_regclass('public.app_records') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 6 as n, '20261221000000_open_510_switches.sql' as migration, case when (select audience from public.feature_flags where key = 'sheets-tool') = 'everyone' then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 7 as n, '20261221000001_user_sheets.sql' as migration, case when to_regclass('public.user_sheets') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 8 as n, '20261222000000_app_public.sql' as migration, case when to_regclass('public.app_visitors') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 9 as n, '20261223000000_open_new_tools.sql' as migration, case when (select audience from public.feature_flags where key = 'apps-public') = 'everyone' then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 10 as n, '20261224000000_open_memory_import.sql' as migration, case when (select audience from public.feature_flags where key = 'memory-import') = 'everyone' then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 11 as n, '20261225000000_user_canvases.sql' as migration, case when to_regclass('public.user_canvases') is not null and (select audience from public.feature_flags where key = 'avatars-tool') = 'everyone' then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 12 as n, '20261226000000_revoke_maintain.sql' as migration, case when current_setting('server_version_num')::int < 170000 or not exists (select 1 from information_schema.table_privileges where table_schema = 'public' and privilege_type = 'MAINTAIN' and grantee in ('anon', 'authenticated')) then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 13 as n, '20261231000000_assistant_tasks.sql' as migration, case when to_regclass('public.assistant_tasks') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 14 as n, '20261231010000_assistant_reminders.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'assistant_tasks' and column_name = 'reminded_at') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 15 as n, '20261231020000_iowork_device_load.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'iowork_devices' and column_name = 'load_at') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 16 as n, '20270101000000_work_versions.sql' as migration, case when to_regclass('public.work_versions') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 17 as n, '20270101010000_assistant_task_url.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'assistant_tasks' and column_name = 'url') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 18 as n, '20270102000000_game_public.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'user_games' and column_name = 'public_slug') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 19 as n, '20270102010000_mcp_sign_in.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'mcp_servers' and column_name = 'oauth_encrypted') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 20 as n, '20270102020000_code_project.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'code_sessions' and column_name = 'files') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 21 as n, '20270102030000_user_translations.sql' as migration, case when to_regclass('public.user_translations') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 22 as n, '20270103000000_footage.sql' as migration, case when to_regclass('public.footage_takes') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 23 as n, '20270104000000_meeting_lines.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'meetings' and column_name = 'lines') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 24 as n, '20270105000000_skills_write.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'user_skills' and column_name = 'versions') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 25 as n, '20270106000000_telegram_talk.sql' as migration, case when to_regclass('public.telegram_asks') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'telegram_links' and column_name = 'daily_credits') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 26 as n, '20270107000000_billing_problems.sql' as migration, case when to_regclass('public.billing_problems') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 27 as n, '20270108000000_business_profile.sql' as migration, case when to_regclass('public.business_profiles') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 28 as n, '20270109000000_credit_returns.sql' as migration, case when to_regclass('public.credit_returns') is not null and to_regprocedure('public.return_credits(uuid,uuid,integer,integer,numeric,text,text)') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 29 as n, '20270110000000_client_links.sql' as migration, case when to_regclass('public.client_links') is not null and to_regclass('public.client_comments') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 30 as n, '20270111000000_reports.sql' as migration, case when to_regclass('public.reports') is not null and to_regclass('public.content_refusals') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 31 as n, '20270112000000_morning_notes.sql' as migration, case when to_regclass('public.morning_notes') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 32 as n, '20270113000000_card_desk.sql' as migration, case when to_regclass('public.business_bookings') is not null and to_regclass('public.business_unanswered') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'business_profiles' and column_name = 'desk') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 33 as n, '20270114000000_view_links.sql' as migration, case when exists (select 1 from pg_constraint where conname = 'client_links_kind_check' and pg_get_constraintdef(oid) like '%dashboard%') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 34 as n, '20270115000000_own_helpers.sql' as migration, case when to_regclass('public.user_helpers') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'chat_conversations' and column_name = 'helper_id') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 35 as n, '20270116000000_finance_month.sql' as migration, case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'finance_entries' and column_name in ('category', 'source_ref')) = 2 then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 36 as n, '20270117000000_dashboard_alerts.sql' as migration, case when to_regclass('public.dashboard_alerts') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 37 as n, '20270118000000_evening_note.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'morning_notes' and column_name = 'last_evening') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 38 as n, '20270119000000_team_space.sql' as migration, case when to_regclass('public.team_log') is not null and to_regclass('public.team_comments') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'team_members' and column_name = 'access') and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'team_comments' and column_name = 'proposal_state') and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'business_profiles' and column_name = 'team_shared') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 39 as n, '20270120000000_receipt_tax.sql' as migration, case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'finance_entries' and column_name in ('vat', 'tax_number')) = 2 then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 40 as n, '20270121000000_team_write.sql' as migration, case when to_regclass('public.team_edits') is not null and to_regclass('public.team_here') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'team_items' and column_name = 'lets') and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'user_documents' and column_name = 'rev') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 41 as n, '20270122000000_team_things.sql' as migration, case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name in ('user_sheets', 'ai_presentations', 'user_canvases') and column_name = 'rev') = 3 and exists (select 1 from pg_constraint where conname = 'team_items_kind_check' and pg_get_constraintdef(oid) like '%whiteboard%') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 42 as n, '20270123000000_api_keys.sql' as migration, case when to_regclass('public.api_keys') is not null and not has_table_privilege('authenticated', 'public.api_keys', 'select') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 43 as n, '20270124000000_memory_care.sql' as migration, case when to_regprocedure('public.memory_told(uuid, uuid[], text)') is not null and to_regprocedure('public.memory_bring_back(uuid)') is not null and to_regclass('public.chat_memory_uses') is not null then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 44 as n, '20270125000000_ready_answers.sql' as migration, case when to_regclass('public.ready_counts') is not null and to_regprocedure('public.ready_hit(uuid, uuid, integer)') is not null and not has_table_privilege('authenticated', 'public.ready_answers', 'select') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 45 as n, '20270126000000_shared_templates.sql' as migration, case when to_regclass('public.shared_templates') is not null and to_regprocedure('public.template_decide(uuid, boolean)') is not null and not has_table_privilege('authenticated', 'public.offered_templates', 'select') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 46 as n, '20270127000000_second_step.sql' as migration, case when to_regprocedure('guard.second_step_gate()') is not null and to_regclass('public.recovery_codes') is not null and exists (select 1 from pg_roles where rolname = 'authenticator' and array_to_string(rolconfig, ',') like '%second_step_gate%') and exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and permissive = 'RESTRICTIVE') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 47 as n, '20270128000000_post_plans.sql' as migration, case when to_regclass('public.post_plans') is not null and not has_table_privilege('authenticated', 'public.post_plans', 'insert') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 48 as n, '20270129000000_meeting_outcome.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'meetings' and column_name = 'outcome') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 49 as n, '20270130000000_lead_board.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'leads' and column_name = 'income_id') and exists (select 1 from pg_trigger where tgname = 'leads_touched') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 50 as n, '20270131000000_trade_picture.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'trades' and column_name = 'picture_file') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 51 as n, '20270201000000_goal_measures.sql' as migration, case when to_regclass('public.goal_measures') is not null and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'goal_measures') then 'ok' else 'ΛΕΙΠΕΙ' end as status
union all select 52 as n, '20270202000000_week_note.sql' as migration, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'morning_notes' and column_name = 'week_talk') then 'ok' else 'ΛΕΙΠΕΙ' end as status
order by n;
