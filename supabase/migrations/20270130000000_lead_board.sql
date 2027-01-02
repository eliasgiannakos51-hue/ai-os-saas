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
