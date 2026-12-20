-- ============================================================================
-- THREE MORE SWITCHES, OPEN TO EVERYONE (the owner, 2026-12-20: «Να ανοίξω
-- για όλους και τις δημόσιες διευθύνσεις εφαρμογών;» — «Ναι, για όλους»;
-- and the two new tiles of the same day, Learn and Contracts, for which
-- his answer of 2026-12-19 already stands: «Ναι, για όλους»).
--
-- The same thing as pressing «everyone» on /dashboard/system-health for
-- each of these, done in one paste. The switches are declared in
-- src/lib/flags/flags.ts; this writes the owner's choice for them into
-- public.feature_flags (20261017000000_feature_flags.sql).
--
--   apps-public     an approved app at its public address, with visitors
--                   (needs 20261222000000_app_public.sql run first)
--   learn-tool      Learn: lessons, tests, flashcards, study plans
--   contracts-tool  Contracts: review, compare, checklist
--
-- How to undo: update public.feature_flags set audience = 'staff', updated_at = now()
--   where key in ('apps-public', 'learn-tool', 'contracts-tool');
--   (each goes back to you and the test account; every public address
--   answers «not found» again at once; nothing anyone saved is lost)
-- ============================================================================

insert into public.feature_flags (key, audience, updated_at, updated_by)
values
  ('apps-public', 'everyone', now(), 'migration 20261223000000'),
  ('learn-tool', 'everyone', now(), 'migration 20261223000000'),
  ('contracts-tool', 'everyone', now(), 'migration 20261223000000')
on conflict (key) do update
  set audience = excluded.audience,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;
