-- ============================================================================
-- A LINK FOR THE CUSTOMER (docs/MASTER.md, Part 18 §5.9; 2027-01-01): a result
-- opens as a clean page to whoever has its address, who writes comments on its
-- parts and approves it, with no account.
-- ============================================================================
--
-- THE ADDRESS IS THE KEY. `token` is 32 random characters made by the server.
-- Taking the link back deletes the row, and with it the comments: the address
-- answers like one that never was.
--
-- WHAT IS SHOWN IS THE RESULT AS IT IS NOW, read through the link by the server
-- (src/lib/client-link/store.ts). Nothing of it is copied here.
--
-- WHAT A STRANGER WRITES is text in client_comments and nothing else. Only the
-- server writes it, after its own limits (src/app/api/client-links/public).
-- The account reads its own rows and changes none directly.
--
-- BEFORE THIS IS RUN the button is not there and nothing else changes.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.client_comments;
--              drop table if exists public.client_links;
--              (every link stops opening, and the comments go with them)
-- ============================================================================

create table if not exists public.client_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('document', 'slides', 'posts', 'image')),
  item_id uuid not null,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{32}$'),
  approved_at timestamptz,
  approved_by text not null default '' check (length(approved_by) <= 60),
  -- What it was when it was approved: a result that changed since is not approved.
  approved_mark text not null default '' check (length(approved_mark) <= 64),
  created_at timestamptz not null default now(),
  unique (user_id, kind, item_id)
);

create table if not exists public.client_comments (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.client_links(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  part text not null default '' check (length(part) <= 40),
  part_name text not null default '' check (length(part_name) <= 80),
  author text not null check (length(author) between 1 and 60),
  body text not null check (length(body) between 1 and 1000),
  done_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists client_comments_link_idx on public.client_comments (link_id, created_at);
create index if not exists client_comments_user_idx on public.client_comments (user_id);

alter table public.client_links enable row level security;
alter table public.client_comments enable row level security;
revoke all on public.client_links from anon, authenticated;
revoke all on public.client_comments from anon, authenticated;
grant select on public.client_links to authenticated;
grant select on public.client_comments to authenticated;

drop policy if exists "select_own_client_links" on public.client_links;
create policy "select_own_client_links" on public.client_links
  for select using (auth.uid() = user_id);

drop policy if exists "select_own_client_comments" on public.client_comments;
create policy "select_own_client_comments" on public.client_comments
  for select using (auth.uid() = user_id);
