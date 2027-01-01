-- ============================================================================
-- A GAME AT ITS OWN ADDRESS, WITH THE PERSON'S OWN PICTURES (the owner's
-- «11. GAMES: ΝΕΑ ΟΘΟΝΗ», 2027-01-02; docs/design/approved/10-Games.png).
--
--   1. user_games.public_slug — the game's address, /g/<slug>. NULL means it
--      is private, which is every game until its owner presses «Publish»
--      (src/app/api/games/[id]/publish/route.ts). Turning it off sets it back
--      to NULL and the address answers 404 from that moment.
--   2. user_games.art — the pictures the person gave it, as the game draws
--      them: [{ name, label, data }], four at most, each a small data: URL
--      (src/lib/games/game-art.ts). They travel inside the game's own file, so
--      the game still reaches nothing outside itself.
--
-- Written by the app's routes only: the account may not update user_games
-- (20261024000000_user_games.sql). BEFORE IT IS RUN Games works as before:
-- «Publish» and the pictures say they are not ready.
--
-- Idempotent. No DROP TABLE, no TRUNCATE, no unqualified DELETE.
--
-- How to check it after running: npm run db:pending
-- How to undo: alter table public.user_games drop column if exists public_slug;
--              alter table public.user_games drop column if exists art;
--              (every public address stops answering; the games stay)
-- ============================================================================

alter table public.user_games
  add column if not exists public_slug text unique
    check (public_slug is null or public_slug ~ '^[a-z0-9]{12}$');

alter table public.user_games
  add column if not exists art jsonb not null default '[]'::jsonb;

alter table public.user_games drop constraint if exists user_games_art_check;
alter table public.user_games add constraint user_games_art_check
  check (jsonb_typeof(art) = 'array' and jsonb_array_length(art) <= 4 and length(art::text) <= 600000);

comment on column public.user_games.public_slug is
  'The game''s public address, /g/<slug>; NULL while it is private. Set and cleared by api/games/[id]/publish only.';
comment on column public.user_games.art is
  'The person''s own pictures inside the game: [{name,label,data}], four at most. Written by api/games/[id]/art only.';
