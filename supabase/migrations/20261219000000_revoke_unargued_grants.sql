-- ============================================================================
-- WHAT A SIGNED-IN USER COULD STILL CALL OR CHANGE, AND SHOULD NOT
-- (2026-12-19, found by scripts/tests/grants-and-policies.dbtest.mjs once
-- the mutation suites ahead of it in CI were green again and it ran).
--
-- 1. TWO BILLING FUNCTIONS WERE CALLABLE BY ANY SIGNED-IN USER.
--    20261117000000_billing_reversals.sql revoked them from PUBLIC and
--    granted them to service_role — but Supabase's default privileges hand
--    EXECUTE on every new function in `public` to anon and authenticated
--    BY NAME, and a revoke from PUBLIC does not touch a grant by name.
--    Both take a user id as an argument and are SECURITY DEFINER:
--      reverse_purchased_credits(p_user_id, p_amount, …) takes credits away,
--      clamp_credits_to_plan(p_user_id, p_monthly, …) cuts a balance down,
--    so a signed-in user could have called either on ANOTHER account.
--    Only the server calls them (src/lib/billing/credits.ts, admin client).
--
-- 2. THREE TABLE VERBS WITH A GRANT AND NO POLICY.
--    Row level security already refuses each (no policy = no row), so no
--    request worked through them; the grant goes so that a later
--    `disable row level security` finds nothing loaded — the rule of
--    20260926000000_revoke_authenticated_grants_without_policy.sql.
--      work_stops: update, delete   (only insert/select are the person's,
--                                    src/app/api/work/stop/route.ts)
--      agent_approvals: delete      (no screen deletes an approval)
--
-- business_contact_record stays callable by a signed-in user ON PURPOSE:
-- src/lib/chat/memory.ts calls it with the person's own session, it takes
-- no user id and writes only for auth.uid() — it is on the argued list in
-- grants-and-policies.dbtest.mjs now, with that reason.
--
-- How to undo:
--   grant execute on function public.reverse_purchased_credits(uuid, integer, text, text) to authenticated;
--   grant execute on function public.clamp_credits_to_plan(uuid, integer, text, text) to authenticated;
--   grant update, delete on public.work_stops to authenticated;
--   grant delete on public.agent_approvals to authenticated;
--   (each would only put the hole back; nothing in the app needs them)
-- ============================================================================

revoke execute on function public.reverse_purchased_credits(uuid, integer, text, text) from anon, authenticated, public;
revoke execute on function public.clamp_credits_to_plan(uuid, integer, text, text) from anon, authenticated, public;
grant execute on function public.reverse_purchased_credits(uuid, integer, text, text) to service_role;
grant execute on function public.clamp_credits_to_plan(uuid, integer, text, text) to service_role;

revoke update, delete on table public.work_stops from anon, authenticated;
revoke delete on table public.agent_approvals from anon, authenticated;
