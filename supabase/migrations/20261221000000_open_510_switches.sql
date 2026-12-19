-- ============================================================================
-- THE 510 LIST'S SWITCHES, OPEN TO EVERYONE (the owner, 2026-12-19: «Τα 51
-- που είναι χτισμένα αλλά ανοιχτά μόνο για σένα: να ανοίξουν για όλους;» —
-- «Ναι, για όλους»).
--
-- The same thing as pressing «everyone» on /dashboard/system-health for
-- each of these, done in one paste. The list of switches lives in
-- src/lib/flags/flags.ts; this only writes the owner's choice for them into
-- public.feature_flags (20261017000000_feature_flags.sql).
--
-- NOT HERE, ON PURPOSE: 'iowork-tool'. The IOWork desktop app is not yet
-- signed (Apple notarisation, Windows code signing), and an unsigned app
-- that controls a customer's computer is not something to hand to
-- customers. It opens on /dashboard/system-health the day it is signed.
--
-- How to undo: update public.feature_flags set audience = 'staff', updated_at = now()
--   where key in ('translate', 'translate-tool', 'sheets-tool', 'user-notes',
--                 'agent-teams', 'apps-tool', 'data-clean', 'audio-tool', 'video-tool', '3d-tool', 'editing-tool');
--   (each tool goes back to you and the test account; nothing anyone saved is lost)
-- ============================================================================

insert into public.feature_flags (key, audience, updated_at, updated_by)
values
  ('translate', 'everyone', now(), 'migration 20261221000000'),
  ('translate-tool', 'everyone', now(), 'migration 20261221000000'),
  ('sheets-tool', 'everyone', now(), 'migration 20261221000000'),
  ('user-notes', 'everyone', now(), 'migration 20261221000000'),
  ('agent-teams', 'everyone', now(), 'migration 20261221000000'),
  ('apps-tool', 'everyone', now(), 'migration 20261221000000'),
  ('data-clean', 'everyone', now(), 'migration 20261221000000'),
  ('audio-tool', 'everyone', now(), 'migration 20261221000000'),
  ('video-tool', 'everyone', now(), 'migration 20261221000000'),
  ('3d-tool', 'everyone', now(), 'migration 20261221000000'),
  ('editing-tool', 'everyone', now(), 'migration 20261221000000')
on conflict (key) do update
  set audience = excluded.audience,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;
