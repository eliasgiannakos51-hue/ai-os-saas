-- What Supabase provides before any project migration runs. Not part of
-- the project's own schema; needed so the migrations can be executed
-- against a plain Postgres.
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;
create extension if not exists unaccent;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then create role supabase_admin nologin; end if;
  -- ==========================================================
  -- THE OTHER ROLES A SUPABASE PROJECT HAS.
  -- ==========================================================
  --
  -- WHY THEY ARE HERE WITH NO PRIVILEGES. scripts/db/role-grants.mjs asks
  -- "which roles hold this?" and compares the answer against a named
  -- list. Against a fixture where `authenticator`, `dashboard_user` and
  -- `supabase_storage_admin` do not exist, that check cannot go red for
  -- any of them — not because they hold nothing, but because there is
  -- nothing to hold anything. A check whose subject is absent is the same
  -- decoration as a check whose subject is empty, which is the shape
  -- gate-vacuity.test.mjs exists for one level up.
  --
  -- WHAT IS AND IS NOT MODELLED, so nobody reads more into this than it
  -- says. The NAMES and authenticator's membership are Supabase's
  -- documented arrangement: PostgREST logs in as authenticator, which is
  -- NOINHERIT and holds nothing of its own, and SET ROLEs to anon or
  -- authenticated according to the JWT. What is NOT modelled is which
  -- objects these roles own or are granted on a real project — this
  -- fixture's auth and storage schemas are stubs owned by postgres, where
  -- production's are owned by supabase_auth_admin and
  -- supabase_storage_admin. So a green run here is not a statement about
  -- production; `npm run db:grants -- --sql` is how production answers
  -- for itself.
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator noinherit nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'dashboard_user') then create role dashboard_user nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_storage_admin') then create role supabase_storage_admin nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_read_only_user') then create role supabase_read_only_user nologin; end if;
end $$;
grant anon, authenticated, service_role to authenticator;
create schema if not exists auth;
create schema if not exists storage;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb default '{}'::jsonb,
  -- SOFT DELETE. GoTrue sets this rather than removing the row, and a
  -- migration that reads auth.users has to exclude them or a deleted
  -- account still counts as a customer. It was missing here, which made
  -- this stub disagree with the real thing in a direction that hides a
  -- bug: SQL filtering on it failed loudly against this database and
  -- would have worked in production, so the gap was found. The reverse —
  -- a stub with a column production lacks — is the one that ships.
  deleted_at timestamptz,
  created_at timestamptz default now(),
  -- GoTrue advances this on every admin update, and
  -- supabase/migrations/20260910000000_merge_user_metadata.sql keeps doing
  -- so because merge_user_metadata replaces exactly those calls and a
  -- drop-in replacement should not quietly stop a column moving.
  --
  -- It was missing here for the same reason deleted_at was, and it failed
  -- in the same safe direction: `column "updated_at" of relation "users"
  -- does not exist` from user-metadata-merge.dbtest.mjs, against a function
  -- that is correct on real Supabase. A stub missing a production column is
  -- a loud test failure; a stub with a column production lacks is the one
  -- that ships.
  updated_at timestamptz default now(),
  -- GoTrue sets this on every sign-in; scripts/db/customers.mjs reads it.
  -- A real production column, so adding it here cannot hide a bug.
  last_sign_in_at timestamptz
);
-- Added separately so an existing throwaway database from before these
-- lines gains the columns too.
alter table auth.users add column if not exists deleted_at timestamptz;
alter table auth.users add column if not exists updated_at timestamptz default now();
-- app_metadata AND THE BAN, the two columns a suspension writes
-- (supabase/migrations/20261115000000_account_suspension.sql reads both).
-- Real Supabase has had them all along; this stub lacked them, which is the
-- loud direction again — the function that reads them would fail here.
alter table auth.users add column if not exists raw_app_meta_data jsonb default '{}'::jsonb;
alter table auth.users add column if not exists banned_until timestamptz;
-- The second factors of an account (an authenticator app). Real Supabase has the table, with an enum for its status; what
-- supabase/migrations/20270127000000_second_step.sql reads of it is these three columns.
create table if not exists auth.mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'unverified'
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'authenticated')
$$;

-- AND THE GRANT THAT MAKES THEM CALLABLE, which was missing here for the
-- same reason deleted_at was, and hid for longer.
--
-- Every RLS policy in this project is `using (user_id = auth.uid())`. A
-- policy is evaluated as the querying role, so `authenticated` must be
-- able to reach into the auth schema and run that function — Supabase
-- grants exactly this, and without it a policy does not deny access, it
-- ERRORS with "permission denied for schema auth".
--
-- Nothing noticed for as long as nothing impersonated. Fourteen dbtests
-- ran against this database as the owning superuser, for whom RLS does
-- not apply at all; the first suite to `set local role authenticated` --
-- user-isolation.dbtest.mjs -- failed on its second assertion. A stub
-- missing a production grant is a loud failure the moment anything uses
-- it, which is the safe direction; the reverse would have made every
-- isolation result below meaningless and green.
grant usage on schema auth to authenticated, anon, service_role;
grant execute on function auth.uid() to authenticated, anon, service_role;
grant execute on function auth.role() to authenticated, anon, service_role;
-- SELECT ON auth.users GOES TO service_role ONLY, and it used to go to
-- all three.
--
-- WHAT THAT MEANT HERE, measured on 2026-09-07 against this very fixture:
--
--     set role anon; select count(*), max(email) from auth.users;
--     -> 2 | leak-probe@example.com
--
-- auth.users has no row level security in this stub (and none in
-- production either — GoTrue relies on nobody being granted the table),
-- so the grant was the only thing between the signed-OUT role and every
-- registered address. No gate saw it: every privilege check this project
-- had was scoped to schema `public`, and this table is in `auth`.
--
-- WHY REVOKING IS RIGHT RATHER THAN CONVENIENT. Nothing in this
-- repository reads auth.users as anon or authenticated. The RLS policies
-- call auth.uid(), which reads a GUC and needs EXECUTE on the function
-- above, not SELECT on the table; the server-side readers all use
-- createAdminClient(), which is service_role. Supabase's own arrangement
-- is the same — the API roles are given the helper functions and not the
-- table — so this line moves the fixture TOWARDS production rather than
-- away from it.
--
-- AND IT IS THE SAFE DIRECTION IF THAT BELIEF IS WRONG. A stub more
-- locked down than production makes anything that needs the grant fail
-- loudly here; a stub more permissive makes a real hole invisible, which
-- is what this line was doing. `npm run db:grants -- --sql` is how
-- production says which of the two it is.
grant select on auth.users to service_role;

-- ============================================================
-- THE PUBLIC SCHEMA'S DEFAULT PRIVILEGES, and why their absence was the
-- most misleading thing in this file.
-- ============================================================
--
-- Supabase grants ALL on every table in `public` to anon, authenticated
-- and service_role, and sets the same as a default privilege so new
-- tables inherit it. That is not an accident of configuration: it is why
-- RLS is mandatory there. On Supabase a table without RLS is readable by
-- anyone holding the anon key, which is shipped to every browser.
--
-- This stub granted nothing, so `authenticated` could reach only the 26
-- tables whose migration happens to write an explicit GRANT. The other 80
-- were unreachable in the throwaway database FOR A REASON PRODUCTION DOES
-- NOT HAVE — a missing grant rather than a policy — and that is the
-- dangerous direction: a table whose policy is wrong, or absent, looks
-- safe here and is open there.
--
-- Found by user-isolation.dbtest.mjs, which impersonates `authenticated`
-- and got "permission denied for table user_files" 87 times where it
-- expected an isolation result. Nothing before it had impersonated
-- anybody, so nothing before it could have noticed.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on functions to anon, authenticated, service_role;
create table if not exists storage.buckets (
  id text primary key, name text, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id), name text, owner uuid,
  created_at timestamptz default now(), metadata jsonb
);
-- Supabase's own helper, used by storage RLS policies to read the first
-- path segment as the owning user's id.
create or replace function storage.foldername(name text) returns text[]
language sql immutable as $$ select string_to_array(name, '/') $$;

-- ============================================================
-- AND THE TWO THINGS THAT MAKE THE STORAGE POLICIES REAL.
-- ============================================================
--
-- The migrations create TEN policies on storage.objects -- three buckets
-- times select/insert/delete, plus one update. Every one of them was
-- INERT in this database, for two independent reasons, and neither was
-- visible from anything the build runs:
--
--   1. `authenticated` had no USAGE on the storage schema, so it could
--      not reach the table at all: "permission denied for schema
--      storage". Real Supabase grants it -- that is how the storage API
--      works at all.
--   2. The table was created here without row level security, and a
--      POLICY ON A TABLE WITHOUT RLS DOES NOTHING. Supabase ships
--      storage.objects with RLS enabled.
--
-- Measured on this stub, with two accounts and one file each:
--
--     rls off, usage granted -> A sees B's file: 1
--     rls on                 -> A sees B's file: 0, A sees own: 1
--
-- So the ten policies are correct. Nothing here knew that, and nothing
-- here would have known if one of them had said `using (true)` --
-- db_exposure_report's tables_without_rls filters `nspname = 'public'`,
-- so the storage schema is outside every check this project owns.
--
-- AND THE LEAK ABOVE WAS THIS FIXTURE'S, NOT PRODUCTION'S. Asked on
-- 2026-09-05, `select relrowsecurity from pg_class where oid =
-- 'storage.objects'::regclass` answered TRUE there. So this line does
-- not close a production hole; it makes the ten policies testable at
-- all, which is the thing that was actually missing.
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to anon, authenticated;
alter table storage.objects enable row level security;
