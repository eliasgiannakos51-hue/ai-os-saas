-- ============================================================================
-- ONE MORE SWITCH, OPEN TO EVERYONE (2026-12-22; the owner's standing answer
-- for new switches, 2026-12-19: «Ναι, για όλους»).
--
-- The same as pressing «everyone» on /dashboard/system-health for it. The
-- switch is declared in src/lib/flags/flags.ts; this writes the owner's
-- choice into public.feature_flags (20261017000000_feature_flags.sql).
--
--   memory-import   bring a memory from ChatGPT or Gemini into AI memory,
--                   reviewed line by line before anything is saved
--
-- How to undo: update public.feature_flags set audience = 'staff', updated_at = now()
--   where key = 'memory-import';
--   (the import box goes back to you and the test account; lines already
--   saved stay in each person's memory, where they can delete them)
-- ============================================================================

insert into public.feature_flags (key, audience, updated_at, updated_by)
values ('memory-import', 'everyone', now(), 'migration 20261224000000')
on conflict (key) do update
  set audience = excluded.audience,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by;
