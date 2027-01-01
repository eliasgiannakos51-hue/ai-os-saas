-- ============================================================================
-- A LINK THAT IS ONLY SEEN (docs/QUEUE.md PAR-20 and DB49.5; 2027-01-01): a talk
-- with Chat, a dashboard and a sheet open at an address of their own, as a
-- result for a customer already does (20270110000000_client_links.sql).
-- ============================================================================
--
-- ONE RULE OF ONE TABLE CHANGES: which kinds client_links may name. Nothing is
-- copied: the page is read through the link by the server
-- (src/lib/client-link/store.ts), and a talk only as far as the link's own
-- moment (created_at).
--
-- BEFORE THIS IS RUN the three new kinds are refused by the table, the button
-- says that a step is missing, and every link there is works as it did.
--
-- Needs 20270110000000_client_links.sql first.
-- Idempotent. No DROP TABLE, no TRUNCATE, no DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: delete from public.client_links where kind in ('chat', 'dashboard', 'sheet');
--              alter table public.client_links drop constraint if exists client_links_kind_check;
--              alter table public.client_links add constraint client_links_kind_check
--                check (kind in ('document', 'slides', 'posts', 'image'));
-- ============================================================================

alter table public.client_links drop constraint if exists client_links_kind_check;
alter table public.client_links add constraint client_links_kind_check
  check (kind in ('document', 'slides', 'posts', 'image', 'chat', 'dashboard', 'sheet'));

comment on table public.client_links is
  'Addresses that open one result without an account: for a customer''s comments (document, slides, posts, image), or only to be seen (chat, dashboard, sheet). Written by the server alone.';
