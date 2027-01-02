-- ============================================================================
-- A SHEET, A PRESENTATION AND A WHITEBOARD WRITTEN BY SEVERAL PEOPLE AT ONCE
-- (docs/QUEUE.md CO51.1; 2027-01-02), as a document already is
-- (20270121000000_team_write.sql, which is run first).
-- ============================================================================
--
-- user_sheets.rev, ai_presentations.rev, user_canvases.rev: how many times
-- what is in it has changed. A trigger counts, whoever writes: the page that saves says which
-- number it was made from, and one made from an older number is not written
-- over the newer; the page puts the two together and tries again
-- (src/lib/team/things.ts, things-store.ts).
--
-- Who changed what and who is here are kept where a document's are
-- (public.team_edits, public.team_here).
--
-- team_items.kind: a whiteboard can be put in common too.
--
-- BEFORE THIS IS RUN a sheet and a presentation in common are seen, spoken of
-- and copied, as they were, and a whiteboard cannot be put there.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: delete from public.team_items where kind = 'whiteboard';
--              alter table public.team_items drop constraint if exists team_items_kind_check;
--              alter table public.team_items add constraint team_items_kind_check
--                check (kind in ('document', 'slides', 'sheet', 'dashboard', 'project'));
--              drop trigger if exists user_canvases_rev on public.user_canvases;
--              drop function if exists public.count_canvas_change();
--              alter table public.user_canvases drop column if exists rev;
--              drop trigger if exists user_sheets_rev on public.user_sheets;
--              drop trigger if exists ai_presentations_rev on public.ai_presentations;
--              drop function if exists public.count_sheet_change();
--              drop function if exists public.count_deck_change();
--              alter table public.user_sheets drop column if exists rev;
--              alter table public.ai_presentations drop column if exists rev;
--              (every sheet, presentation and board stays as it was last written)
-- ============================================================================

alter table public.user_sheets add column if not exists rev bigint not null default 0;
comment on column public.user_sheets.rev is 'How many times its cells have changed; counted by a trigger, and asked of whoever saves a sheet that a team writes together (src/lib/team/things-store.ts).';
alter table public.ai_presentations add column if not exists rev bigint not null default 0;
comment on column public.ai_presentations.rev is 'How many times its slides have changed; counted by a trigger, and asked of whoever saves a presentation that a team writes together (src/lib/team/things-store.ts).';

create or replace function public.count_sheet_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- Whoever writes the row does not choose the number.
  new.rev := old.rev + (case when new.books is distinct from old.books then 1 else 0 end);
  return new;
end;
$$;
revoke all on function public.count_sheet_change() from public, anon, authenticated;
drop trigger if exists user_sheets_rev on public.user_sheets;
create trigger user_sheets_rev before update on public.user_sheets
  for each row execute function public.count_sheet_change();

create or replace function public.count_deck_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.rev := old.rev + (case when new.slides is distinct from old.slides then 1 else 0 end);
  return new;
end;
$$;
revoke all on function public.count_deck_change() from public, anon, authenticated;
drop trigger if exists ai_presentations_rev on public.ai_presentations;
create trigger ai_presentations_rev before update on public.ai_presentations
  for each row execute function public.count_deck_change();

alter table public.user_canvases add column if not exists rev bigint not null default 0;
comment on column public.user_canvases.rev is 'How many times what is on it has changed; counted by a trigger, and asked of whoever saves a whiteboard that a team writes together (src/lib/team/things-store.ts).';

create or replace function public.count_canvas_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.rev := old.rev + (case when new.content is distinct from old.content then 1 else 0 end);
  return new;
end;
$$;
revoke all on function public.count_canvas_change() from public, anon, authenticated;
drop trigger if exists user_canvases_rev on public.user_canvases;
create trigger user_canvases_rev before update on public.user_canvases
  for each row execute function public.count_canvas_change();

alter table public.team_items drop constraint if exists team_items_kind_check;
alter table public.team_items add constraint team_items_kind_check check (kind in ('document', 'slides', 'sheet', 'dashboard', 'project', 'whiteboard'));
