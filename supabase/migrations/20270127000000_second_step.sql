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
