-- SKILLS CAN BE WRITTEN (the owner's «29. SKILLS: ΤΟ ΜΑΘΑΙΝΕΙΣ ΜΙΑ ΦΟΡΑ», parts 2 and 5,
-- the switch "skills-stage"; src/app/api/skills). Until now the table was read only
-- (20261107000000_user_skills.sql). Two columns: whether a skill is followed, and what it said
-- before each change. Each person writes their own rows and nobody else's, and no more than
-- fifty: the trigger holds it, whoever writes.
--
-- Safe to run twice. Nothing that is already there changes.
--
-- How to undo:
--   drop trigger if exists user_skills_most on public.user_skills;
--   drop function if exists public.user_skills_most();
--   drop policy if exists "insert_own_user_skills" on public.user_skills;
--   drop policy if exists "update_own_user_skills" on public.user_skills;
--   drop policy if exists "delete_own_user_skills" on public.user_skills;
--   revoke insert, update, delete on public.user_skills from authenticated;
--   alter table public.user_skills drop column if exists enabled, drop column if exists versions;

alter table public.user_skills add column if not exists enabled boolean not null default true;
alter table public.user_skills add column if not exists versions jsonb not null default '[]'::jsonb;

drop policy if exists "insert_own_user_skills" on public.user_skills;
create policy "insert_own_user_skills" on public.user_skills
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "update_own_user_skills" on public.user_skills;
create policy "update_own_user_skills" on public.user_skills
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete_own_user_skills" on public.user_skills;
create policy "delete_own_user_skills" on public.user_skills
  for delete to authenticated using (auth.uid() = user_id);

grant insert, update, delete on public.user_skills to authenticated;

create or replace function public.user_skills_most()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- One at a time for one person, so two writes together cannot both be the fiftieth.
  perform pg_advisory_xact_lock(hashtextextended('user_skills:' || new.user_id::text, 0));
  if (select count(*) from public.user_skills where user_id = new.user_id) >= 50 then
    raise exception 'user_skills_most' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
-- The trigger runs it; nobody calls it.
revoke all on function public.user_skills_most() from public, anon, authenticated;

drop trigger if exists user_skills_most on public.user_skills;
create trigger user_skills_most before insert on public.user_skills
  for each row execute function public.user_skills_most();

comment on table public.user_skills is
  'A procedure taught once and followed again (directive 29): name, when_used, ordered steps, whether it is followed, and the ten versions before. Written by its own person through src/app/api/skills; a line that carries a password or a key is taken out before it arrives (src/lib/skills/write.ts).';
