-- ============================================================================
-- IOWORK CHATS — the IOWork conversations, kept with their history.
-- (owner, 2026-12-08: «μετά να είναι σαν chat αυτό, με το history».)
-- ============================================================================
--
-- One row per conversation on the IOWork page (src/components/pilot/
-- pilot-shell.tsx): its title and its messages as the page shows them,
-- including what each computer job answered. Read and written by
-- api/iowork/chats (src/app/api/iowork/chats/route.ts and [id]/route.ts),
-- with the person's own session, so the policies below are the whole
-- boundary: a person reads and writes their own rows and nothing else.
--
-- The messages carry what the jobs answered, so a job's result outlives
-- its iowork_commands row (the poll route clears those after 7 days).
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.iowork_chats;
--              (only the IOWork conversation history is lost; the page
--              keeps working on the conversation open in this browser)
-- ============================================================================

create table if not exists public.iowork_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'IOWork' check (char_length(title) <= 200),
  messages jsonb not null default '[]'::jsonb check (pg_column_size(messages) <= 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists iowork_chats_user_idx on public.iowork_chats (user_id, updated_at desc);

alter table public.iowork_chats enable row level security;

drop policy if exists "select_own_iowork_chats" on public.iowork_chats;
create policy "select_own_iowork_chats" on public.iowork_chats
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_iowork_chats" on public.iowork_chats;
create policy "insert_own_iowork_chats" on public.iowork_chats
  for insert with check (auth.uid() = user_id);

drop policy if exists "update_own_iowork_chats" on public.iowork_chats;
create policy "update_own_iowork_chats" on public.iowork_chats
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete_own_iowork_chats" on public.iowork_chats;
create policy "delete_own_iowork_chats" on public.iowork_chats
  for delete using (auth.uid() = user_id);

comment on table public.iowork_chats is
  'IOWork conversations with their history (src/components/pilot/pilot-shell.tsx), owner-only. Written by api/iowork/chats with the person''s own session.';
