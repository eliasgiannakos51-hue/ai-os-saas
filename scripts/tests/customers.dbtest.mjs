// THE CUSTOMER LIST, RUN BY POSTGRES ON ROWS SHAPED LIKE THE APP'S.
//
// scripts/db/customers.mjs is pasted into the production editor, where a
// wrong join does not fail — it quietly doubles a number or drops a person.
// So this file runs it and checks the four ways it could lie:
//
//   1. EVERYONE IS THERE, ONCE: an account with no visits, no credits row
//      and no bills still has its row, and one with many of each has one.
//   2. A DELETED ACCOUNT IS NOT: auth.users.deleted_at is set, not removed.
//   3. THE NUMBERS DO NOT MULTIPLY: three visits x two credit rows x two
//      billed months must read 3, spent and billed — not 12 of each.
//   4. NEWEST FIRST.
//
// Run: DATABASE_URL=... node scripts/tests/customers.dbtest.mjs
//  or: npm run test:db -- customers
import { execFileSync } from "node:child_process";
import { SQL } from "../db/customers.mjs";

const DB = process.env.DATABASE_URL ?? process.env.PGDATABASE;
if (!DB) {
  console.log("SKIPPED: no DATABASE_URL / PGDATABASE — this file needs a real Postgres.");
  process.exit(0);
}
const dbArgs = () => (process.env.DATABASE_URL ? [process.env.DATABASE_URL] : []);
const psql = (q) => execFileSync("psql", [...dbArgs(), "-v", "ON_ERROR_STOP=1", "-tA", "-F", "|", "-c", q], { encoding: "utf8" }).trim();

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${detail}`}`); }
}

const A = "00000000-0000-4000-8000-00000000c001"; // busy, paying
const B = "00000000-0000-4000-8000-00000000c002"; // signed up, did nothing
const D = "00000000-0000-4000-8000-00000000c003"; // deleted
const ids = `'${A}','${B}','${D}'`;
const cleanup = () => psql(`
  delete from public.nav_events where user_id in (${ids});
  delete from public.credit_transactions where user_id in (${ids});
  delete from public.subscriber_months where user_id in (${ids});
  delete from public.user_credits where user_id in (${ids});
  delete from auth.users where id in (${ids});`);

try {
  cleanup();
  psql(`
    insert into auth.users (id, email, raw_user_meta_data, created_at, last_sign_in_at, deleted_at) values
      ('${A}', 'busy@customers.test', '{"full_name":"Μαρία Π."}', '2026-11-01 10:00+00', '2026-12-28 09:00+00', null),
      ('${B}', 'quiet@customers.test', '{}', '2026-12-20 10:00+00', null, null),
      ('${D}', 'gone@customers.test', '{}', '2026-12-25 10:00+00', null, '2026-12-26 10:00+00');
    insert into public.nav_events (user_id, path, created_at) values
      ('${A}', '/dashboard', '2026-12-27 08:00+00'), ('${A}', '/dashboard/image-studio', '2026-12-28 08:00+00'), ('${A}', '/dashboard/posts', '2026-12-28 09:30+00');
    insert into public.user_credits (user_id, credits_remaining, credits_total, plan_tier) values ('${A}', 1200, 2500, 'pro');
    insert into public.credit_transactions (user_id, amount, action_type, description) values
      ('${A}', -36, 'image', 'four pictures'), ('${A}', 500, 'purchase', 'pack');
    insert into public.subscriber_months (user_id, month, tier, billing_interval, seats, mrr_eur) values
      ('${A}', '2026-11-01', 'pro', 'month', 1, 50), ('${A}', '2026-12-01', 'pro', 'month', 1, 50);`);

  const rows = psql(SQL).split("\n").map((l) => l.split("|")).filter((r) => r[0]?.endsWith("@customers.test"));
  const by = Object.fromEntries(rows.map((r) => [r[0], r]));
  const a = by["busy@customers.test"], b = by["quiet@customers.test"];

  check("an account that did nothing still has its row", !!b && b[5] === "0" && b[6] === "free" && b[11] === "0", b?.join("|"));
  check("each account appears once", rows.length === 2, rows.map((r) => r[0]).join(", "));
  check("a deleted account is not listed", !by["gone@customers.test"]);
  check("pages are counted, not multiplied by the other tables (3)", a?.[5] === "3", a?.join("|"));
  check("credits: left 1200, spent 36, bought 500", a?.[7] === "1200" && a?.[8] === "36" && a?.[9] === "500", a?.join("|"));
  check("billed: 2 months, 100 EUR", a?.[10] === "2" && Number(a?.[11]) === 100, a?.join("|"));
  check("name and plan come through", a?.[1] === "Μαρία Π." && a?.[6] === "pro");
  check("times are Athens time (09:30 UTC is 11:30)", a?.[4] === "2026-12-28 11:30" && a?.[3] === "2026-12-28 11:00", a?.join("|"));
  check("newest first", rows[0]?.[0] === "quiet@customers.test");
  check("it is one read-only SELECT", /^with /i.test(SQL) && !/\b(insert|update|delete|drop|alter|grant)\b/i.test(SQL));
} finally {
  cleanup();
}

console.log(failures.length ? `\nFAILURES: ${failures.length}\n${failures.join("\n")}` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length ? 1 : 0);
