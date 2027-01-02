-- ============================================================================
-- WHAT A MEETING DECIDED, AND WHAT IT LEFT OPEN (docs/BUILD-SPECS.md 3Γ Συναντήσεις,
-- scenario 3; 2027-01-02): each on its own, beside the summary that had them in one text.
-- ============================================================================
--
-- NULL SAYS THAT NOBODY LOOKED: a meeting from before this has its summary and no list, and
-- the screen offers to find them. An empty list says that it was looked for and there was none.
--
-- BEFORE THIS IS RUN the two lists are shown once, when the meeting is summed up, and are
-- gone when the page closes; the summary and the actions are kept as they always were.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.meetings drop column if exists outcome;
--              (the lists go; the meetings, their text and their actions stay)
-- ============================================================================

alter table public.meetings add column if not exists outcome jsonb;
alter table public.meetings drop constraint if exists meetings_outcome_check;
alter table public.meetings add constraint meetings_outcome_check
  check (outcome is null or (jsonb_typeof(outcome) = 'object' and jsonb_typeof(outcome -> 'decisions') = 'array' and jsonb_typeof(outcome -> 'open') = 'array'));
