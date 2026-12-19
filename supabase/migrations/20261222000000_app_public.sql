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
