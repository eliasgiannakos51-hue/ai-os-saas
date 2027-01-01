-- ============================================================================
-- VIDEOS AND FILMS, SHOT BY SHOT, AND SPEECH, LINE BY LINE (the owner's «19. VIDEO»,
-- «20. FILMS», «17. AUDIO» and «21. AVATARS», 2027-01-03; docs/design/approved/
-- 15-Video.png, 16-Films.png, 18-Avatars.png, 19-Audio.png).
--
-- footage_projects — one video, film, presenter's video, voice-over or podcast: its scenes
--   or its lines, and how the next takes are made (src/lib/footage/plan.ts reads and
--   bounds `plan`).
-- footage_takes — one row for every picture, clip or spoken line asked for: waiting, being made,
--   ready, or not. A clip takes minutes at the provider, so the row is what remembers it
--   when the page is closed: the provider's answer, the page that is open, or the sweep
--   every five minutes (api/cron/footage) finishes it.
--
-- WHO WRITES WHAT. A project is the account's own to read, change and delete. A take is
-- written by the server alone: it says what was paid and where the file is. The account
-- reads its own. (The provider's address in it opens with our key and no other.)
--
-- The files are in the bucket of the Image tool (ai-images), under the person's own
-- folder, so that everything that already deletes or exports that folder covers them.
-- A clip in 4K is larger than the 50 MB a picture needs: the bucket's limit goes to 500.
-- The project's own limit (Storage, Settings) still stands above it.
--
-- BEFORE IT IS RUN Video and Films stay as they were: the page asks for the table first.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.footage_takes;
--              drop table if exists public.footage_projects;
--              update storage.buckets set file_size_limit = 52428800 where id = 'ai-images';
--              (the videos and films go from the list; their files stay until the account
--              is deleted)
-- ============================================================================

create table if not exists public.footage_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('video', 'film', 'avatar', 'voice', 'podcast')),
  title text not null check (length(title) between 1 and 200),
  plan jsonb not null check (jsonb_typeof(plan) = 'object' and length(plan::text) <= 600000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists footage_projects_user_idx on public.footage_projects (user_id, kind, updated_at desc);

create table if not exists public.footage_takes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.footage_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  scene text not null check (length(scene) between 1 and 16),
  rev integer not null default 1,
  kind text not null check (kind in ('picture', 'clip', 'voice')),
  status text not null default 'waiting' check (status in ('waiting', 'working', 'storing', 'ready', 'failed', 'refused', 'stopped')),
  mode text check (mode in ('normal', 'high')),
  size text check (size in ('720p', '1080p', '2K', '4K')),
  seconds integer not null default 0 check (seconds between 0 and 60),
  ms integer not null default 0 check (ms >= 0),
  credits integer not null default 0 check (credits >= 0),
  path text,
  provider_url text,
  reservation_id text,
  error text check (length(error) <= 500),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists footage_takes_project_idx on public.footage_takes (project_id, created_at desc);
create index if not exists footage_takes_open_idx on public.footage_takes (status, started_at) where status in ('waiting', 'working', 'storing');

alter table public.footage_projects enable row level security;
alter table public.footage_takes enable row level security;

drop policy if exists "select_own_footage_projects" on public.footage_projects;
create policy "select_own_footage_projects" on public.footage_projects
  for select using (auth.uid() = user_id);
drop policy if exists "insert_own_footage_projects" on public.footage_projects;
create policy "insert_own_footage_projects" on public.footage_projects
  for insert with check (auth.uid() = user_id);
drop policy if exists "update_own_footage_projects" on public.footage_projects;
create policy "update_own_footage_projects" on public.footage_projects
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "delete_own_footage_projects" on public.footage_projects;
create policy "delete_own_footage_projects" on public.footage_projects
  for delete using (auth.uid() = user_id);
drop policy if exists "select_own_footage_takes" on public.footage_takes;
create policy "select_own_footage_takes" on public.footage_takes
  for select using (auth.uid() = user_id);

revoke all on public.footage_projects from anon, authenticated;
grant select, insert, update, delete on public.footage_projects to authenticated;
revoke all on public.footage_takes from anon, authenticated;
grant select on public.footage_takes to authenticated;

drop trigger if exists set_updated_at on public.footage_projects;
create trigger set_updated_at before update on public.footage_projects
  for each row execute function public.set_updated_at();

update storage.buckets set file_size_limit = 524288000 where id = 'ai-images' and coalesce(file_size_limit, 0) < 524288000;

comment on table public.footage_projects is
  'One video, film, presenter''s video, voice-over or podcast: its scenes or its lines (src/lib/footage/plan.ts).';
comment on table public.footage_takes is
  'One picture, clip or spoken line asked for, from waiting to ready; written by the server alone (src/lib/footage/make.ts).';
