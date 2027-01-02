-- ============================================================================
-- A MEMORY THAT KNOWS WHAT MAY HAVE CHANGED (docs/QUEUE.md 1.2, 2027-01-02;
-- the switch "memory-care").
-- ============================================================================
--
-- 1. public.chat_memory_past: what somebody's memory said until something newer
--    took its place («lives in Athens», then «lives in Patras»). The old line
--    LEAVES public.chat_memory, so that no tool that reads it, today's or next
--    year's, can be told both. It is kept here, for its person to read, to
--    bring back or to delete.
-- 2. public.chat_memory_uses: which tool was told which line, and when last.
-- 3. Four functions, because chat_memory has no update policy on purpose:
--    memory_confirm()     «this still holds», by its person
--    memory_put_aside()   the older lines that a newer one replaced
--    memory_bring_back()  «no, the older one holds»
--    memory_told()        written by the server alone, after a tool has read
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: insert into public.chat_memory (user_id, memory_text, memory_fold, surface, kind, times_seen, created_at, last_seen_at)
--                select user_id, memory_text, memory_fold, surface, kind, times_seen, learned_at, last_seen_at from public.chat_memory_past
--                on conflict do nothing;
--              drop function if exists public.memory_confirm(uuid), public.memory_put_aside(uuid[], uuid), public.memory_bring_back(uuid), public.memory_told(uuid, uuid[], text);
--              drop table if exists public.chat_memory_uses, public.chat_memory_past;
-- ============================================================================

create table if not exists public.chat_memory_past (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_text text not null,
  memory_fold text,
  surface text not null default 'chat',
  kind text not null default 'fact',
  times_seen integer not null default 1,
  learned_at timestamptz not null,
  last_seen_at timestamptz not null,
  source_conversation_id uuid references public.chat_conversations(id) on delete set null,
  replaced_by uuid references public.chat_memory(id) on delete set null,
  put_aside_at timestamptz not null default now()
);
create index if not exists chat_memory_past_user_idx on public.chat_memory_past (user_id, put_aside_at desc);
create index if not exists chat_memory_past_replaced_idx on public.chat_memory_past (replaced_by);

create table if not exists public.chat_memory_uses (
  memory_id uuid not null references public.chat_memory(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  surface text not null check (surface in ('chat', 'website', 'presentation', 'posts', 'coding', 'agent', 'document')),
  last_used_at timestamptz not null default now(),
  primary key (memory_id, surface)
);
create index if not exists chat_memory_uses_user_idx on public.chat_memory_uses (user_id);

alter table public.chat_memory_past enable row level security;
alter table public.chat_memory_uses enable row level security;
revoke all on public.chat_memory_past, public.chat_memory_uses from anon, authenticated;
grant select, delete on public.chat_memory_past to authenticated;
grant select on public.chat_memory_uses to authenticated;

drop policy if exists "select_own_chat_memory_past" on public.chat_memory_past;
create policy "select_own_chat_memory_past" on public.chat_memory_past for select using (auth.uid() = user_id);
drop policy if exists "delete_own_chat_memory_past" on public.chat_memory_past;
create policy "delete_own_chat_memory_past" on public.chat_memory_past for delete using (auth.uid() = user_id);
drop policy if exists "select_own_chat_memory_uses" on public.chat_memory_uses;
create policy "select_own_chat_memory_uses" on public.chat_memory_uses for select using (auth.uid() = user_id);

-- «This still holds.»
create or replace function public.memory_confirm(p_id uuid)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'memory_confirm: no authenticated user' using errcode = '28000';
  end if;
  update public.chat_memory set confirmed_at = now() where id = p_id and user_id = auth.uid() returning confirmed_at into v_at;
  return v_at;
end;
$fn$;

-- What a newer line replaced. Nothing that is not the caller's moves, and the newer line must be theirs and not one of the older ones.
create or replace function public.memory_put_aside(p_old uuid[], p_new uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_count integer := 0;
begin
  if v_user is null then
    raise exception 'memory_put_aside: no authenticated user' using errcode = '28000';
  end if;
  if not exists (select 1 from public.chat_memory where id = p_new and user_id = v_user) then
    return 0;
  end if;
  with gone as (
    delete from public.chat_memory
     where user_id = v_user and id = any (coalesce(p_old, '{}')) and id <> p_new
    returning *
  )
  insert into public.chat_memory_past (id, user_id, memory_text, memory_fold, surface, kind, times_seen, learned_at, last_seen_at, source_conversation_id, replaced_by)
  select id, user_id, memory_text, memory_fold, surface, kind, times_seen, created_at, last_seen_at, source_conversation_id, p_new from gone
  on conflict (id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$fn$;

-- «No, the older one holds»: it comes back confirmed, and what had taken its place steps aside for it.
create or replace function public.memory_bring_back(p_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user uuid := auth.uid();
  v_old public.chat_memory_past%rowtype;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'memory_bring_back: no authenticated user' using errcode = '28000';
  end if;
  delete from public.chat_memory_past where id = p_id and user_id = v_user returning * into v_old;
  if v_old.id is null then
    return null;
  end if;
  insert into public.chat_memory (id, user_id, memory_text, memory_fold, surface, kind, times_seen, created_at, last_seen_at, confirmed_at, source_conversation_id)
  values (v_old.id, v_user, v_old.memory_text, v_old.memory_fold, v_old.surface, v_old.kind, v_old.times_seen, v_old.learned_at, now(), now(), v_old.source_conversation_id)
  -- It was said again in the meantime: that line is this one.
  on conflict (user_id, memory_fold) where memory_fold is not null
  do update set confirmed_at = now(), last_seen_at = now(), times_seen = chat_memory.times_seen + excluded.times_seen
  returning id into v_id;
  if v_old.replaced_by is not null and v_old.replaced_by <> v_id then
    perform public.memory_put_aside(array[v_old.replaced_by], v_id);
  end if;
  return v_id;
end;
$fn$;

-- Which lines a tool was told. By the server, for the person it works for.
create or replace function public.memory_told(p_user uuid, p_ids uuid[], p_surface text)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_count integer := 0;
begin
  insert into public.chat_memory_uses (memory_id, user_id, surface)
  select m.id, m.user_id, p_surface from public.chat_memory m where m.user_id = p_user and m.id = any (coalesce(p_ids, '{}'))
  on conflict (memory_id, surface) do update set last_used_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$fn$;

revoke all on function public.memory_confirm(uuid), public.memory_put_aside(uuid[], uuid), public.memory_bring_back(uuid), public.memory_told(uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.memory_confirm(uuid), public.memory_put_aside(uuid[], uuid), public.memory_bring_back(uuid) to authenticated, service_role;
grant execute on function public.memory_told(uuid, uuid[], text) to service_role;

comment on table public.chat_memory_past is 'What a memory said until something newer took its place (src/lib/memory/care.ts). No tool reads it.';
comment on table public.chat_memory_uses is 'Which tool was told which line of a memory, and when last. Written by memory_told() alone.';
