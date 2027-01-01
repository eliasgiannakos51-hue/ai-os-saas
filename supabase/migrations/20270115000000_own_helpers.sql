-- ============================================================================
-- HELPERS OF ONE'S OWN (docs/MASTER.md, Part 18 §4.6; 2027-01-01): «ο βοηθός
-- κρατήσεων», with what it does, the documents it knows and the questions it is
-- opened with. A talk with one is a talk in Chat.
-- ============================================================================
--
-- user_helpers: one row for each. The account reads its own; only the server
-- writes, after it has taken out every line that carries a secret
-- (src/lib/helpers/helper.ts, src/app/api/helpers/route.ts).
--
-- chat_conversations.helper_id: who a talk is with, written once when the talk
-- begins. A helper that is deleted leaves its talks, as plain talks.
--
-- BEFORE THIS IS RUN there is no button and every talk is as it was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.chat_conversations drop column if exists helper_id;
--              drop table if exists public.user_helpers;
--              (the talks stay; the helpers go)
-- ============================================================================

create table if not exists public.user_helpers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  does text not null check (char_length(does) between 1 and 3000),
  asks jsonb not null default '[]'::jsonb check (jsonb_typeof(asks) = 'array' and jsonb_array_length(asks) <= 4),
  knows jsonb not null default '[]'::jsonb check (jsonb_typeof(knows) = 'array' and jsonb_array_length(knows) <= 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_helpers_user_idx on public.user_helpers (user_id, created_at desc);

alter table public.user_helpers enable row level security;
revoke all on public.user_helpers from anon, authenticated;
grant select on public.user_helpers to authenticated;

drop policy if exists "select_own_user_helpers" on public.user_helpers;
create policy "select_own_user_helpers" on public.user_helpers
  for select using (auth.uid() = user_id);

alter table public.chat_conversations add column if not exists helper_id uuid references public.user_helpers(id) on delete set null;

comment on table public.user_helpers is
  'A helper the person made for Chat (Part 18 §4.6): its name, what it does, up to five documents it knows, and its first questions. Written by the server alone.';
