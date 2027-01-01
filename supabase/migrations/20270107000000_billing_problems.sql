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
