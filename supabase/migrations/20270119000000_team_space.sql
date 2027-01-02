-- ============================================================================
-- THE TEAM'S SPACE (docs/QUEUE.md TM46.1 to TM46.6; 2027-01-01): what each person
-- may do, what the team has in common, a link that asks somebody in and ends by
-- itself, and who did what.
-- ============================================================================
--
-- team_members.access: admin, member or viewer. The owner is the account the rows
-- belong to, and is in no row. What each may do is in src/lib/team/space.ts.
--
-- team_items: a thing of somebody's that they put in the team's space. The thing
-- stays theirs and stays where it is: this names it, and the server reads it for
-- the others (src/lib/team/space-store.ts). When somebody is taken off the team,
-- what they had put there is copied to the owner, and their own stays with them.
--
-- team_invite_links: the hash of a link that asks one person in, for seven days.
--
-- team_comments: what somebody wrote beside a part of something common, the answers
-- under it, whom they named, and whether it is settled. With an account go its words
-- here and its lines in the log; what others answered stays, on its own. `proposal`
-- is one section of a document written again because the comment asked for it, and
-- it changes nothing until whoever has the document puts it in (src/lib/team/propose.ts).
--
-- team_log: who did what, for the people of the team.
--
-- THE SERVER'S ALONE: row level security is on, no policy is given, and nobody
-- but the service role reads or writes them. Every request asks first who the
-- person is in that team.
--
-- BEFORE THIS IS RUN the team's page is as it was.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.team_comments, public.team_log, public.team_invite_links, public.team_items;
--              alter table public.team_members drop column if exists access;
--              alter table public.business_profiles drop column if exists team_shared;
--              (the people stay in the team; what was in common is each one's own again)
-- ============================================================================

alter table public.team_members add column if not exists access text not null default 'member';
alter table public.team_members drop constraint if exists team_members_access_check;
alter table public.team_members add constraint team_members_access_check check (access in ('admin', 'member', 'viewer'));
comment on column public.team_members.access is 'What they may do in the team''s space (src/lib/team/space.ts). Written by the server alone.';

-- One business for the team: said by whoever has it, and written by the server alone (the account has no right to write this column).
alter table if exists public.business_profiles add column if not exists team_shared boolean not null default false;

create table if not exists public.team_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  shared_by uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('document', 'slides', 'sheet', 'dashboard')),
  item_id uuid not null,
  title text not null default '' check (char_length(title) <= 200),
  created_at timestamptz not null default now(),
  unique (owner_id, kind, item_id)
);
create index if not exists team_items_owner_idx on public.team_items (owner_id, created_at desc);
create index if not exists team_items_shared_by_idx on public.team_items (shared_by);

create table if not exists public.team_invite_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique check (char_length(token_hash) = 64),
  access text not null check (access in ('admin', 'member', 'viewer')),
  expires_at timestamptz not null,
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists team_invite_links_owner_idx on public.team_invite_links (owner_id, created_at desc);

create table if not exists public.team_comments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  item uuid not null references public.team_items(id) on delete cascade,
  reply_to uuid references public.team_comments(id) on delete set null,
  part text not null default '' check (char_length(part) <= 120),
  part_name text not null default '' check (char_length(part_name) <= 120),
  user_id uuid not null references auth.users(id) on delete cascade,
  author text not null default '' check (char_length(author) <= 120),
  body text not null check (char_length(body) between 1 and 1500),
  proposal jsonb check (pg_column_size(proposal) <= 200000),
  proposal_state text check (proposal_state in ('open', 'used', 'left')),
  done_at timestamptz,
  done_by text check (char_length(done_by) <= 120),
  created_at timestamptz not null default now()
);
create index if not exists team_comments_item_idx on public.team_comments (item, created_at);
create index if not exists team_comments_user_idx on public.team_comments (user_id);

create table if not exists public.team_log (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  who uuid not null references auth.users(id) on delete cascade,
  who_name text not null default '' check (char_length(who_name) <= 120),
  what text not null check (what in ('invited', 'joined', 'access', 'removed', 'shared', 'unshared', 'copied', 'kept')),
  about text not null default '' check (char_length(about) <= 200),
  at timestamptz not null default now()
);
create index if not exists team_log_owner_idx on public.team_log (owner_id, at desc);

alter table public.team_items enable row level security;
alter table public.team_invite_links enable row level security;
alter table public.team_log enable row level security;
alter table public.team_comments enable row level security;
revoke all on public.team_items, public.team_invite_links, public.team_log, public.team_comments from anon, authenticated;

comment on table public.team_items is 'What a team has in common, by name; the thing itself stays its owner''s (src/lib/team/space-store.ts).';
comment on table public.team_invite_links is 'Links that ask one person into a team, seven days each; the hash alone (src/app/api/team/join/route.ts).';
comment on table public.team_comments is 'What was written beside something common (src/lib/team/comments-store.ts).';
comment on table public.team_log is 'Who did what in a team''s space (src/lib/team/space-store.ts).';
