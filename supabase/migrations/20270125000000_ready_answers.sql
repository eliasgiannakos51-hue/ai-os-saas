-- ============================================================================
-- THE SAME QUESTION TWICE (docs/BUILD-SPECS.md 2.14, the PERSONAL space only;
-- docs/QUEUE.md E.7, 2027-01-02; the switch "ready-answers").
-- ============================================================================
--
-- 1. public.ready_answers: what somebody was answered in Chat, by what they
--    asked and what the model knew when it answered. Asked again by the SAME
--    person within its days, it is given at once, for a quarter of the price.
--    Nobody else is ever given it: every row is one account's, every read names
--    it, and it goes with the account.
-- 2. public.ready_counts: one row for each day, for the owner: how many times,
--    what it saved, how often somebody asked again all the same. Nobody is in it.
--
-- THERE IS NO SPACE SHARED BY PEOPLE. The owner's own rule is that he sees what
-- the check for personal data does (docs/PERSONAL-DATA-CHECK.md) before there is.
--
-- Written and read by the server alone. Idempotent. No DROP TABLE, no TRUNCATE,
-- no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop function if exists public.ready_hit(uuid, uuid, integer), public.ready_count(integer, integer, integer);
--              drop table if exists public.ready_answers, public.ready_counts;
-- ============================================================================

create table if not exists public.ready_answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (key ~ '^[0-9a-f]{64}$'),
  message_id uuid references public.chat_messages(id) on delete cascade,
  answer text not null,
  credits integer not null check (credits >= 0),
  cost_usd numeric not null default 0 check (cost_usd >= 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (user_id, key)
);
create index if not exists ready_answers_message_idx on public.ready_answers (message_id);
create index if not exists ready_answers_expires_idx on public.ready_answers (expires_at);

create table if not exists public.ready_counts (
  day date primary key default current_date,
  given integer not null default 0,
  credits integer not null default 0,
  saved_usd numeric not null default 0,
  asked_again integer not null default 0,
  disliked integer not null default 0,
  kept integer not null default 0
);

alter table public.ready_answers enable row level security;
alter table public.ready_counts enable row level security;
revoke all on public.ready_answers, public.ready_counts from anon, authenticated;

-- One was given: counted, with what it took and what it saved.
create or replace function public.ready_hit(p_id uuid, p_user uuid, p_credits integer)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_cost numeric;
begin
  select cost_usd into v_cost from public.ready_answers where id = p_id and user_id = p_user;
  if v_cost is null then
    return false;
  end if;
  insert into public.ready_counts (day, given, credits, saved_usd) values (current_date, 1, greatest(p_credits, 0), v_cost)
  on conflict (day) do update set given = ready_counts.given + 1, credits = ready_counts.credits + excluded.credits, saved_usd = ready_counts.saved_usd + excluded.saved_usd;
  return true;
end;
$fn$;

-- The rest of what the owner reads.
create or replace function public.ready_count(p_again integer, p_disliked integer, p_kept integer)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $fn$
  insert into public.ready_counts (day, asked_again, disliked, kept) values (current_date, greatest(p_again, 0), greatest(p_disliked, 0), greatest(p_kept, 0))
  on conflict (day) do update set asked_again = ready_counts.asked_again + excluded.asked_again, disliked = ready_counts.disliked + excluded.disliked, kept = ready_counts.kept + excluded.kept;
$fn$;

revoke all on function public.ready_hit(uuid, uuid, integer), public.ready_count(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.ready_hit(uuid, uuid, integer), public.ready_count(integer, integer, integer) to service_role;

comment on table public.ready_answers is 'What one person was answered in Chat, to be given to THEM again when they ask the same (src/lib/ready/store.ts). Never to anybody else.';
comment on table public.ready_counts is 'How ready answers went, by day. Nobody is in it.';
