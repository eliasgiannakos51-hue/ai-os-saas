-- ============================================================================
-- CODING KEEPS THE FILES OF A TASK AND WHAT WAS SAID ABOUT THEM (the owner's
-- «13. CODING: ΤΕΛΙΚΗ ΟΘΟΝΗ», 2027-01-02; docs/design/approved/20-Coding.png).
--
--   1. code_sessions.files — the task's files, each as it came in, as it was
--      last accepted and as it stands: [{ path, now, kept?, start?, note? }]
--      (src/lib/coding/stage.ts toStored). NULL for every session of before,
--      which opens as it always did.
--   2. code_sessions.talk — what was asked and what was answered, with the
--      steps: [{ role, text, steps? }], sixty at most.
--
-- The account already reads, renames and deletes its own sessions and nobody
-- else's (20260902000000_data_analysis_and_coding.sql), and no other row level
-- rule is needed. The restore points are rows of work_versions
-- (20270101000000_work_versions.sql).
--
-- BEFORE IT IS RUN the new screen works and nothing is kept when the page
-- closes: it says so.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.code_sessions drop column if exists files;
--              alter table public.code_sessions drop column if exists talk;
--              (the files of the tasks made on the new screen go with them)
-- ============================================================================

alter table public.code_sessions add column if not exists files jsonb;
alter table public.code_sessions add column if not exists talk jsonb;

alter table public.code_sessions drop constraint if exists code_sessions_files_check;
alter table public.code_sessions add constraint code_sessions_files_check
  check (files is null or (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 300 and length(files::text) <= 4000000));
alter table public.code_sessions drop constraint if exists code_sessions_talk_check;
alter table public.code_sessions add constraint code_sessions_talk_check
  check (talk is null or (jsonb_typeof(talk) = 'array' and jsonb_array_length(talk) <= 60 and length(talk::text) <= 2000000));

comment on column public.code_sessions.files is
  'The files of a task on the approved Coding screen: [{path,now,kept?,start?,note?}]; NULL for a session of before (src/lib/coding/stage.ts).';
comment on column public.code_sessions.talk is
  'What was asked and answered in that task: [{role,text,steps?}], sixty at most.';
