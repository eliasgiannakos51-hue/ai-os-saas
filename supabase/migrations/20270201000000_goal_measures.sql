-- ============================================================================
-- A GOAL WITH A NUMBER (docs/BUILD-SPECS.md 3Γ Στόχοι, scenarios 2 and 3; 2027-01-02): what is
-- measured, where it began, where it has to get, and what it was each time somebody looked.
-- ============================================================================
--
-- ONE FOR EACH GOAL, gone with it. What comes from Finances or from Sales is not written here:
-- it is counted from there each time the goal opens (src/lib/goals/measure.ts), so it cannot
-- disagree with them.
--
-- BEFORE THIS IS RUN a goal is its steps, as it always was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.goal_measures;
--              (the numbers go; the goals and their steps stay)
-- ============================================================================

create table if not exists public.goal_measures (
  goal_id uuid primary key references public.ai_missions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  source text not null default 'typed' check (source in ('typed', 'income', 'won')),
  start_value numeric(16, 2) not null default 0,
  target_value numeric(16, 2) not null,
  by_day date,
  readings jsonb not null default '[]'::jsonb check (jsonb_typeof(readings) = 'array' and jsonb_array_length(readings) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint goal_measures_somewhere check (target_value <> start_value)
);

create index if not exists goal_measures_user_idx on public.goal_measures (user_id);

alter table public.goal_measures enable row level security;
revoke all on public.goal_measures from anon, authenticated;
grant select, insert, update, delete on public.goal_measures to authenticated;

-- The goal has to be theirs too: a measure on somebody else's would say that it is there.
drop policy if exists "own_goal_measures" on public.goal_measures;
create policy "own_goal_measures" on public.goal_measures for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.ai_missions m where m.id = goal_id and m.user_id = auth.uid()));
