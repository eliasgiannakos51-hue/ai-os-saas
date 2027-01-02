-- ============================================================================
-- A TEAM WRITES ONE DOCUMENT TOGETHER (docs/QUEUE.md CO51.1, CO51.4 and CO51.5;
-- 2027-01-02), and has a whole project in common (TM46.3): what the team may do with each common thing, a document that
-- several people write at once, and who changed what.
-- ============================================================================
--
-- team_items.lets: what the team may do with it: see it, write beside it
-- (comment), or write in it. Said by whoever put it there or an admin. What a
-- person may do is the less of this and of their own place in the team
-- (src/lib/team/space.ts).
--
-- user_documents.rev: how many times its words have changed. A trigger counts,
-- whoever writes: a page that saves says which number it was made from, and one
-- made from an older number is not written over the newer; the page puts the two
-- together and tries again (src/lib/team/merge.ts, together-store.ts).
--
-- team_edits: who changed what in a common document, one row for each sitting
-- of each person: the paragraphs as they were and as they became, and the whole
-- as it was before, so that it can be brought back. The newest eighty of each
-- document stay.
--
-- team_here: who has it open now, and where. A row a person, a few seconds old.
--
-- THE SERVER'S ALONE, like the rest of a team's space
-- (20270119000000_team_space.sql, which is run first).
--
-- BEFORE THIS IS RUN what is common is seen and commented on, as it was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.team_edits, public.team_here;
--              drop trigger if exists user_documents_rev on public.user_documents;
--              drop function if exists public.count_document_change();
--              drop function if exists public.team_edits_trim();
--              alter table public.user_documents drop column if exists rev;
--              alter table public.team_items drop column if exists lets;
--              delete from public.team_items where kind = 'project';
--              (every document stays as it was last written, every project where it is)
-- ============================================================================

alter table public.team_items add column if not exists lets text not null default 'comment';
alter table public.team_items drop constraint if exists team_items_lets_check;
alter table public.team_items add constraint team_items_lets_check check (lets in ('see', 'comment', 'write'));
-- A project is a thing in common too (TM46.3, src/lib/team/project.ts).
alter table public.team_items drop constraint if exists team_items_kind_check;
alter table public.team_items add constraint team_items_kind_check check (kind in ('document', 'slides', 'sheet', 'dashboard', 'project'));
comment on column public.team_items.lets is 'What the team may do with it: see, comment or write (src/lib/team/space.ts).';

alter table public.team_log drop constraint if exists team_log_what_check;
alter table public.team_log add constraint team_log_what_check
  check (what in ('invited', 'joined', 'access', 'removed', 'shared', 'unshared', 'copied', 'kept', 'lets'));

alter table public.user_documents add column if not exists rev bigint not null default 0;
comment on column public.user_documents.rev is 'How many times its words have changed; counted by a trigger, and asked of whoever saves a document that a team writes together (src/lib/team/together-store.ts).';

create or replace function public.count_document_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- Whoever writes the row does not choose the number.
  new.rev := old.rev + (case when new.content is distinct from old.content then 1 else 0 end);
  return new;
end;
$$;
revoke all on function public.count_document_change() from public, anon, authenticated;
drop trigger if exists user_documents_rev on public.user_documents;
create trigger user_documents_rev before update on public.user_documents
  for each row execute function public.count_document_change();

create table if not exists public.team_edits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  item uuid not null references public.team_items(id) on delete cascade,
  who uuid not null references auth.users(id) on delete cascade,
  who_name text not null default '' check (char_length(who_name) <= 120),
  changes jsonb not null default '[]'::jsonb check (pg_column_size(changes) <= 400000),
  before text not null default '' check (char_length(before) <= 500000),
  since timestamptz not null default now(),
  at timestamptz not null default now()
);
create index if not exists team_edits_item_idx on public.team_edits (item, at desc);
create index if not exists team_edits_who_idx on public.team_edits (who);

create or replace function public.team_edits_trim()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.team_edits e
  where e.id in (select id from public.team_edits where item = new.item order by at desc, id desc offset 80);
  return null;
end;
$$;
revoke all on function public.team_edits_trim() from public, anon, authenticated;
drop trigger if exists team_edits_trim on public.team_edits;
create trigger team_edits_trim after insert on public.team_edits
  for each row execute function public.team_edits_trim();

create table if not exists public.team_here (
  item uuid not null references public.team_items(id) on delete cascade,
  who uuid not null references auth.users(id) on delete cascade,
  who_name text not null default '' check (char_length(who_name) <= 120),
  place int not null default -1,
  at timestamptz not null default now(),
  primary key (item, who)
);
create index if not exists team_here_who_idx on public.team_here (who);

alter table public.team_edits enable row level security;
alter table public.team_here enable row level security;
revoke all on public.team_edits, public.team_here from anon, authenticated;

comment on table public.team_edits is 'Who changed what in a document that a team writes together, a row for each sitting (src/lib/team/together-store.ts).';
comment on table public.team_here is 'Who has a common document open now (src/lib/team/together-store.ts).';
