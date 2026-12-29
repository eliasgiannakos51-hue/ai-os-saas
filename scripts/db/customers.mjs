#!/usr/bin/env node
/*
 * EVERY CUSTOMER, IN ONE QUERY — one row per account, newest first.
 *
 *   npm run db:customers            # with DATABASE_URL, through psql
 *   npm run db:customers -- --sql   # the one read-only query, to paste into the SQL editor
 *
 * The owner's question, 2026-12-29: who are the people who came into the
 * site? One row per account that signed up and was not deleted.
 *
 * WHERE EACH COLUMN COMES FROM, and nothing is inferred:
 *
 *   auth.users           email, name, when they signed up, last sign-in;
 *                        deleted_at excludes accounts GoTrue soft-deleted
 *   nav_events           pages opened while signed in, and the last one —
 *                        written by src/app/api/nav/track/route.ts
 *   user_credits         plan and the credits left
 *   credit_transactions  credits spent (negative rows) and bought ('purchase')
 *   subscriber_months    months billed (mrr_eur > 0) and their sum
 *
 * WHAT IT CANNOT SAY: a visitor who never made an account. Nothing in
 * the database records anonymous visits (nav_events needs a signed-in
 * user), so those people are not in this list and no query can put them
 * there.
 *
 * Times are Athens time. It writes nothing: one SELECT.
 *
 * Run: node scripts/db/customers.mjs
 */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const athens = (col) => `to_char(${col} at time zone 'Europe/Athens', 'YYYY-MM-DD HH24:MI')`;

export const SQL = `
with visits as (
  select user_id, count(*) as pages, max(created_at) as last_page
    from public.nav_events group by user_id
), credits as (
  select user_id,
         coalesce(-sum(amount) filter (where amount < 0), 0) as spent,
         coalesce(sum(amount) filter (where action_type = 'purchase' and amount > 0), 0) as bought
    from public.credit_transactions group by user_id
), billed as (
  select user_id,
         count(*) filter (where mrr_eur > 0) as months,
         coalesce(sum(mrr_eur) filter (where mrr_eur > 0), 0) as eur
    from public.subscriber_months group by user_id
)
select u.email,
       coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), nullif(u.raw_user_meta_data->>'name', ''), '') as name,
       ${athens("u.created_at")} as signed_up,
       ${athens("u.last_sign_in_at")} as last_sign_in,
       ${athens("v.last_page")} as last_page_opened,
       coalesce(v.pages, 0) as pages_opened,
       coalesce(c.plan_tier, 'free') as plan,
       coalesce(c.credits_remaining, 0) as credits_left,
       coalesce(k.spent, 0) as credits_spent,
       coalesce(k.bought, 0) as credits_bought,
       coalesce(b.months, 0) as months_billed,
       coalesce(b.eur, 0) as eur_billed
  from auth.users u
  left join visits v on v.user_id = u.id
  left join public.user_credits c on c.user_id = u.id
  left join credits k on k.user_id = u.id
  left join billed b on b.user_id = u.id
 where u.deleted_at is null
 order by u.created_at desc;
`.trim();

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.argv.includes("--sql")) {
    console.log(SQL);
    process.exit(0);
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("No DATABASE_URL, so nothing was read. Re-run with one, or use --sql");
    console.log("and paste the query into the Supabase SQL editor.");
    process.exit(1);
  }
  process.stdout.write(execFileSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-P", "pager=off", "-c", SQL], { encoding: "utf8" }));
}
