-- ---------------------------------------------------------------------------
-- IONEXA IN TELEGRAM, TALKING (the owner's «24. IONEXA ΣΤΟ TELEGRAM», parts 2 to 9):
-- which conversation of Chat the connected chat goes on with, how many credits
-- it may use in a day, what has been used today, the messages that were already
-- answered, and the questions waiting for a press on a button.
--
-- How to undo: drop function if exists public.telegram_spend(uuid, integer);
--              drop table if exists public.telegram_asks;
--              drop table if exists public.telegram_seen;
--              alter table public.telegram_links drop column if exists conversation_id,
--                drop column if exists daily_credits, drop column if exists spent_on,
--                drop column if exists spent_credits;
--   (the bot stops answering; what was said stays in Chat, where it is kept.)
--
-- BEFORE THIS IS RUN the connection works as before and the bot answers nothing:
-- src/app/api/telegram/webhook/route.ts stops at telegram_seen.
--
-- telegram_seen and telegram_asks are the server's alone, like telegram_pairings
-- (20261031000001_telegram_link.sql): RLS on, no policy, nothing granted.
-- telegram_asks is erased with the account; telegram_seen holds no person's data.
-- Idempotent.
-- ---------------------------------------------------------------------------

alter table public.telegram_links add column if not exists conversation_id uuid references public.chat_conversations(id) on delete set null;
-- The owner's «ημερήσιο όριο credits». Zero means: it answers commands and spends nothing.
alter table public.telegram_links add column if not exists daily_credits integer not null default 100 check (daily_credits between 0 and 5000);
alter table public.telegram_links add column if not exists spent_on date;
alter table public.telegram_links add column if not exists spent_credits integer not null default 0 check (spent_credits >= 0);

-- Telegram sends a message again until it is told it was received, so the same one
-- can come twice. «u:<update>» is a message, «g:<album>» photos sent together.
create table if not exists public.telegram_seen (
  id text primary key check (char_length(id) <= 80),
  created_at timestamptz not null default now()
);
create index if not exists telegram_seen_created_idx on public.telegram_seen (created_at);
alter table public.telegram_seen enable row level security;
revoke all on public.telegram_seen from anon, authenticated;
comment on table public.telegram_seen is
  'Telegram updates already answered (src/lib/telegram/talk.ts). Server only; swept after two days by api/cron/scheduled-runs.';

-- A button carries the id of one of these and nothing else: what it does, and what
-- it was said to cost, are here and not in the message.
create table if not exists public.telegram_asks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('agent_run', 'agent_approval', 'disconnect')),
  target_id uuid,
  credits integer not null default 0 check (credits >= 0),
  status text not null default 'waiting' check (status in ('waiting', 'done', 'refused')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists telegram_asks_user_idx on public.telegram_asks (user_id, created_at desc);
alter table public.telegram_asks enable row level security;
revoke all on public.telegram_asks from anon, authenticated;
comment on table public.telegram_asks is
  'Questions the bot asked with buttons (src/lib/telegram/talk.ts): answered once, within a day. Server only; swept after two days by api/cron/scheduled-runs.';

-- Adds to what today's messages have used and says what it comes to, in one step, so
-- two messages at once cannot both read the sum from before. The day is the owner's.
create or replace function public.telegram_spend(p_user_id uuid, p_credits integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Europe/Athens')::date;
  total integer;
begin
  update public.telegram_links
     set spent_credits = case when spent_on = today then spent_credits else 0 end + greatest(0, p_credits),
         spent_on = today,
         last_used_at = now()
   where user_id = p_user_id
   returning spent_credits into total;
  return total;
end;
$$;
revoke all on function public.telegram_spend(uuid, integer) from public, anon, authenticated;
grant execute on function public.telegram_spend(uuid, integer) to service_role;
