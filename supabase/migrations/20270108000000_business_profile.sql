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
