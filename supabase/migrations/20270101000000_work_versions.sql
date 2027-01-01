-- ============================================================================
-- EARLIER VERSIONS OF A PIECE OF WORK (the owner's «ΕΚΔΟΣΕΙΣ» in Document,
-- 2027-01-01, and the same for Slides, Posts and Research): what a document or
-- a deck was before a change, so it can be brought back.
-- ============================================================================
--
-- ONE TABLE FOR EVERY TOOL. `tool` says which (any short name, so the next
-- tool needs no migration; VERSION_TOOLS in the file below is the list), `item_id` the row in that
-- tool's own table, `content` that row's body as it was
-- (src/lib/work/versions.ts names each tool's table and column). There is no
-- foreign key on item_id: it points at a different table for each tool. A
-- version whose piece was deleted is unreachable from the app and goes with
-- the account; the trigger below keeps the newest forty of each piece.
--
-- WRITTEN BY THE APP'S ROUTES as the signed-in person, so auth.uid() decides
-- whose it is. BEFORE THIS IS RUN every tool works as before: nothing is kept,
-- and «Versions» says so.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.work_versions;
--              drop function if exists public.work_versions_trim();
--              (only the earlier versions are lost; the work itself is elsewhere)
-- ============================================================================

create table if not exists public.work_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tool text not null,
  item_id uuid not null,
  title text not null default '',
  -- What the change that followed was: the words asked for, or nothing for one made by hand.
  note text not null default '',
  content jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.work_versions drop constraint if exists work_versions_tool_check;
alter table public.work_versions add constraint work_versions_tool_check
  check (tool ~ '^[a-z][a-z-]{1,23}$');

alter table public.work_versions drop constraint if exists work_versions_size_check;
alter table public.work_versions add constraint work_versions_size_check
  check (length(title) <= 300 and length(note) <= 300 and length(content::text) <= 1500000);

create index if not exists work_versions_item_idx
  on public.work_versions (user_id, tool, item_id, created_at desc);

alter table public.work_versions enable row level security;

revoke all on public.work_versions from anon, authenticated;
grant select, insert, delete on public.work_versions to authenticated;

drop policy if exists "select_own_work_versions" on public.work_versions;
create policy "select_own_work_versions" on public.work_versions
  for select using (auth.uid() = user_id);

drop policy if exists "insert_own_work_versions" on public.work_versions;
create policy "insert_own_work_versions" on public.work_versions
  for insert with check (auth.uid() = user_id);

drop policy if exists "delete_own_work_versions" on public.work_versions;
create policy "delete_own_work_versions" on public.work_versions
  for delete using (auth.uid() = user_id);

-- The newest forty of each piece stay. Run as the person who inserts, so it
-- can reach nobody else's.
create or replace function public.work_versions_trim()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.work_versions v
  where v.id in (
    select id from public.work_versions
    where user_id = new.user_id and tool = new.tool and item_id = new.item_id
    order by created_at desc, id desc
    offset 40
  );
  return null;
end;
$$;

revoke all on function public.work_versions_trim() from public, anon, authenticated;

drop trigger if exists work_versions_trim on public.work_versions;
create trigger work_versions_trim
  after insert on public.work_versions
  for each row execute function public.work_versions_trim();
