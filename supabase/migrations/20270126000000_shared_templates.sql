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
