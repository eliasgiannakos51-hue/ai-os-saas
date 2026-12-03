-- ============================================================================
-- NOTES — the person's own notes, a tool of their own (owner, 2026-12-03:
-- «κάνε νέα καρτέλα, ονόμασέ τη σημειώσεις»).
-- ============================================================================
--
-- Written by hand on /dashboard/notes (src/app/dashboard/notes/page.tsx,
-- src/app/api/notes/route.ts, src/app/api/notes/[id]/route.ts) and by
-- Pilot when a command asks for something to be written down — the place
-- its results land unless the person names another one.
--
-- A NEW TABLE, NOT chat_memory and NOT projects.notes. chat_memory is what
-- the AI remembers about the account (fed into every prompt); projects.notes
-- is one free-text field about one project. These are documents the person
-- reads, edits and deletes, many per account, never fed into a prompt on
-- their own.
--
-- The person owns every row: select, insert, update and delete are their
-- own, scoped by auth.uid(). `source` says who wrote it ('manual' or
-- 'pilot'), `source_url` what Pilot read to write it (a video, a page).
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.user_notes;
--              (only the notes are lost; nothing else reads this table)
-- ============================================================================

create table if not exists public.user_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '',
  body text not null default '',
  source text not null default 'manual',
  source_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_notes drop constraint if exists user_notes_source_check;
alter table public.user_notes add constraint user_notes_source_check
  check (source in ('manual', 'pilot'));

alter table public.user_notes drop constraint if exists user_notes_size_check;
alter table public.user_notes add constraint user_notes_size_check
  check (length(title) <= 300 and length(body) <= 200000 and (source_url is null or length(source_url) <= 2000));

create index if not exists user_notes_user_updated_idx
  on public.user_notes (user_id, updated_at desc);

alter table public.user_notes enable row level security;

revoke all on public.user_notes from anon, authenticated;
grant select, insert, update, delete on public.user_notes to authenticated;

drop policy if exists "select_own_user_notes" on public.user_notes;
create policy "select_own_user_notes" on public.user_notes
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_user_notes" on public.user_notes;
create policy "insert_own_user_notes" on public.user_notes
  for insert with check (auth.uid() = user_id);

drop policy if exists "update_own_user_notes" on public.user_notes;
create policy "update_own_user_notes" on public.user_notes
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete_own_user_notes" on public.user_notes;
create policy "delete_own_user_notes" on public.user_notes
  for delete using (auth.uid() = user_id);
