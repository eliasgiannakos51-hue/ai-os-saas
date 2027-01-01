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
