-- ============================================================================
-- THE EIGHTH VERB: MAINTAIN, WHICH POSTGRES 17 ADDED TO "ALL"
-- ============================================================================
--
-- HOW THIS WAS FOUND (2026-12-24). The database job in CI went red on
-- every push from 2026-12-19, at scripts/tests/role-grants.dbtest.mjs:
--
--     FAIL  every holding is on the named list
--           authenticated MAINTAIN on default public.postgres:tables
--           anon MAINTAIN on relation public.help_articles
--           authenticated MAINTAIN on relation public.account_addons
--           ...
--     FAIL  anon reads exactly two relations, both argued for
--           MAINTAIN public.help_articles, SELECT public.help_articles, ...
--
-- The runner's `apt-get install postgresql` had moved to Postgres 18; this
-- machine tests on 16, where the verb does not exist, so the gate passed
-- here and failed there. 20260928000000_privileges_rls_cannot_scope.sql
-- says "`ALL` is seven verbs" — true on 16. From 17, ALL is eight, and
-- Supabase's
--
--     ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES
--         TO anon, authenticated, service_role
--
-- hands MAINTAIN to anon and authenticated on every table: VACUUM,
-- ANALYZE, REINDEX, CLUSTER, REFRESH MATERIALIZED VIEW and LOCK TABLE.
-- No policy covers it and nobody argued for it. The API cannot issue any
-- of those statements, so this is a privilege held, not a hole used — and
-- it is removed for the reason 20260928000000 removed TRUNCATE: a grant
-- nobody argued for is one nobody is watching.
--
-- ON POSTGRES 15 AND 16 THIS FILE DOES NOTHING. The word MAINTAIN is a
-- syntax error there, so every statement is built and run only when
-- server_version_num is 170000 or more. Which version the production
-- project runs is in Supabase → Project Settings → Infrastructure.
--
-- How to undo: on Postgres 17 or newer,
--              grant maintain on all tables in schema public to authenticated;
--              alter default privileges in schema public grant maintain on tables to authenticated, anon;
--              (not recommended: it gives back what this file argues against)
-- ============================================================================

do $$
declare
  r record;
  n int := 0;
begin
  if current_setting('server_version_num')::int < 170000 then
    raise notice 'Postgres % has no MAINTAIN privilege: nothing to revoke', current_setting('server_version');
    return;
  end if;

  -- Unconditional over every relation, not filtered by has_table_privilege,
  -- for the reason 20260928000000 gives: a no-op costs nothing.
  for r in
    select c.oid::regclass as ref
      from pg_class c
      join pg_namespace ns on ns.oid = c.relnamespace
     where ns.nspname = 'public'
       and c.relkind in ('r', 'p', 'v', 'm', 'f')
     order by 1
  loop
    execute format('revoke maintain on table %s from authenticated, anon', r.ref);
    n := n + 1;
  end loop;
  raise notice 'maintain revoked on % relation(s)', n;

  -- So the next table does not arrive holding it (the role running this
  -- file, as in 20260928000000 section 3).
  execute 'alter default privileges in schema public revoke maintain on tables from authenticated, anon';
end $$;
