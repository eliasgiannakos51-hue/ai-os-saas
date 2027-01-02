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
