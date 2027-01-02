-- ============================================================================
-- A MONTH OF POSTS, PLANNED (docs/BUILD-SPECS.md 3Α Posts, scenario 4; 2027-01-02):
-- which day, on which network, about what, and which posts were written from each line.
-- ============================================================================
--
-- NO POST IS IN HERE. The posts are in generated_posts as they always were; a line keeps
-- only the id of the one that was written from it, and a post that is deleted leaves its
-- line behind to be written again.
--
-- WRITTEN BY THE SERVER (src/app/api/posts/month/route.ts), for the plan is paid for and its
-- shape is checked there; the person reads their own and deletes their own.
--
-- BEFORE THIS IS RUN a plan is made and shown, and the screen says that it was not kept.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.post_plans;
--              (the plans go; the posts that were written from them stay)
-- ============================================================================

create table if not exists public.post_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  about text not null check (length(about) between 1 and 1500),
  locale text not null default 'el' check (length(locale) between 2 and 10),
  rows jsonb not null default '[]'::jsonb check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) <= 24),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists post_plans_user_idx on public.post_plans (user_id, created_at desc);

alter table public.post_plans enable row level security;
revoke all on public.post_plans from anon, authenticated;
grant select, delete on public.post_plans to authenticated;

drop policy if exists "own_post_plans_read" on public.post_plans;
create policy "own_post_plans_read" on public.post_plans for select using (auth.uid() = user_id);
drop policy if exists "own_post_plans_delete" on public.post_plans;
create policy "own_post_plans_delete" on public.post_plans for delete using (auth.uid() = user_id);
