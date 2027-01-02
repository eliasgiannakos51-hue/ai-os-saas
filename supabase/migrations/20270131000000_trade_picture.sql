-- ============================================================================
-- A PICTURE OF THE CHART BESIDE A TRADE (docs/BUILD-SPECS.md 3Δ Trading, scenario 4; 2027-01-02).
-- ============================================================================
--
-- THE PICTURE IS A FILE OF THE PERSON'S OWN, in Files as every other (public.user_files), so it
-- is counted, shown, exported and deleted with them; a trade only says which one it is. One
-- that is deleted there leaves the trade as it was without it.
--
-- BEFORE THIS IS RUN the log has its notes and says nothing of pictures.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.trades drop column if exists picture_file;
--              (the trades and the pictures both stay; only which is whose goes)
-- ============================================================================

alter table public.trades add column if not exists picture_file uuid references public.user_files(id) on delete set null;
