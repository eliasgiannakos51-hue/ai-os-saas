-- ============================================================================
-- A TRANSLATION THAT CAN BE OPENED AGAIN (the owner's «14. TRANSLATE»,
-- 2027-01-02; docs/design/approved/06-Translate.png).
--
-- user_translations — one row for each text or file translated on the new screen:
--   pieces   what was sent, in order: [{ text, marked }] (src/lib/translate/office.ts)
--   results  each language's answer, in the same order: { "en": ["…", null] };
--            null is a piece that kept its own words
--   file_id  the original, in the person's own files (user_files), when a file was
--            translated: the page and the translated file are made from it again.
--            A file deleted there leaves the words here and takes the page away.
--
-- The account reads, writes and deletes its own rows and nobody else's. The credits
-- are the routes' (api/translate/pieces): a row written by hand costs and gives nothing.
--
-- BEFORE IT IS RUN a translation is made and downloaded as usual, and is not kept:
-- the screen says so.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: drop table if exists public.user_translations;
--              (the list of earlier translations goes; the files and documents made
--              from them stay where they are)
-- ============================================================================

create table if not exists public.user_translations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(title) between 1 and 300),
  kind text not null check (kind in ('text', 'srt', 'docx', 'pptx', 'xlsx', 'pdf')),
  file_id uuid references public.user_files(id) on delete set null,
  from_language text not null check (length(from_language) between 2 and 12),
  style text not null default 'source' check (style in ('formal', 'friendly', 'source')),
  pieces jsonb not null check (jsonb_typeof(pieces) = 'array' and jsonb_array_length(pieces) <= 5000 and length(pieces::text) <= 2000000),
  results jsonb not null default '{}'::jsonb check (jsonb_typeof(results) = 'object' and length(results::text) <= 12000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_translations_user_idx
  on public.user_translations (user_id, updated_at desc);

alter table public.user_translations enable row level security;

drop policy if exists "select_own_user_translations" on public.user_translations;
create policy "select_own_user_translations" on public.user_translations
  for select using (auth.uid() = user_id);
drop policy if exists "insert_own_user_translations" on public.user_translations;
create policy "insert_own_user_translations" on public.user_translations
  for insert with check (auth.uid() = user_id);
drop policy if exists "update_own_user_translations" on public.user_translations;
create policy "update_own_user_translations" on public.user_translations
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "delete_own_user_translations" on public.user_translations;
create policy "delete_own_user_translations" on public.user_translations
  for delete using (auth.uid() = user_id);

revoke all on public.user_translations from anon, authenticated;
grant select, insert, update, delete on public.user_translations to authenticated;

drop trigger if exists set_updated_at on public.user_translations;
create trigger set_updated_at before update on public.user_translations
  for each row execute function public.set_updated_at();

comment on table public.user_translations is
  'One row per text or file translated: what was sent and each language''s answer, piece by piece (src/lib/translate/keep.ts).';
