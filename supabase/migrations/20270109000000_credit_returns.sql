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
