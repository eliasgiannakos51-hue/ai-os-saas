#!/usr/bin/env node
/*
 * EVERY MIGRATION NOT YET PASTED, IN ONE FILE (the owner, 2026-12-20:
 * «τα merge»). Migrations are pasted by hand (CLAUDE.md); nine waiting at
 * once is nine chances to miss one. This writes them, unchanged and in
 * filename order, into supabase/run-once/all-pending.sql, inside one
 * transaction — all or nothing — and ends with a query that answers,
 * object by object, whether each one is now there.
 *
 * FROM is the first migration the owner had not run when this was
 * written (measured 2026-12-20 from his own list, not from the database:
 * nothing here can reach it). Every file from FROM on goes in, so a
 * migration added later joins the bundle by being regenerated:
 *
 *   node scripts/db/bundle-pending.mjs          writes the file
 *   node scripts/db/bundle-pending.mjs --check  exits 1 if it is stale
 *
 * scripts/tests/db-bundle.test.mjs runs --check, so a new migration with
 * a stale bundle does not pass the gates. Each file is safe to paste
 * twice (if not exists, drop policy if exists, on conflict), so a file
 * that did run already does no harm inside the bundle.
 *
 * When the owner reports the bundle run, move FROM past it.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

export const FROM = "20261208000000";
const DIR = "supabase/migrations";
const OUT = "supabase/run-once/all-pending.sql";

export function pendingFiles() {
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".sql") && f.slice(0, 14) >= FROM)
    .sort();
}

/** What each file leaves behind that a query can see, for the closing report. */
const PROOF = {
  "20261208000000_iowork_chats.sql": "to_regclass('public.iowork_chats') is not null",
  "20261217000000_work_stops.sql": "to_regclass('public.work_stops') is not null",
  "20261218000000_iowork_schedules.sql": "to_regclass('public.iowork_schedules') is not null",
  "20261219000000_revoke_unargued_grants.sql": "not has_function_privilege('authenticated', 'public.reverse_purchased_credits(uuid, integer, text, text)', 'execute')",
  "20261220000000_app_records.sql": "to_regclass('public.app_records') is not null",
  "20261221000000_open_510_switches.sql": "(select audience from public.feature_flags where key = 'sheets-tool') = 'everyone'",
  "20261221000001_user_sheets.sql": "to_regclass('public.user_sheets') is not null",
  "20261222000000_app_public.sql": "to_regclass('public.app_visitors') is not null",
  "20261223000000_open_new_tools.sql": "(select audience from public.feature_flags where key = 'apps-public') = 'everyone'",
  // String comparison through information_schema, never has_table_privilege(..., 'MAINTAIN'):
  // the privilege name is an error on Postgres 15/16, where this file does nothing.
  "20261226000000_revoke_maintain.sql": "current_setting('server_version_num')::int < 170000 or not exists (select 1 from information_schema.table_privileges where table_schema = 'public' and privilege_type = 'MAINTAIN' and grantee in ('anon', 'authenticated'))",
  "20261224000000_open_memory_import.sql": "(select audience from public.feature_flags where key = 'memory-import') = 'everyone'",
  "20270107000000_billing_problems.sql": "to_regclass('public.billing_problems') is not null",
  "20270108000000_business_profile.sql": "to_regclass('public.business_profiles') is not null",
  "20270128000000_post_plans.sql": "to_regclass('public.post_plans') is not null and not has_table_privilege('authenticated', 'public.post_plans', 'insert')",
  "20270129000000_meeting_outcome.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'meetings' and column_name = 'outcome')",
  "20270130000000_lead_board.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'leads' and column_name = 'income_id') and exists (select 1 from pg_trigger where tgname = 'leads_touched')",
  "20270131000000_trade_picture.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'trades' and column_name = 'picture_file')",
  "20270201000000_goal_measures.sql": "to_regclass('public.goal_measures') is not null and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'goal_measures')",
  "20270202000000_week_note.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'morning_notes' and column_name = 'week_talk')",
  "20270127000000_second_step.sql": "to_regprocedure('guard.second_step_gate()') is not null and to_regclass('public.recovery_codes') is not null and exists (select 1 from pg_roles where rolname = 'authenticator' and array_to_string(rolconfig, ',') like '%second_step_gate%') and exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and permissive = 'RESTRICTIVE')",
  "20270126000000_shared_templates.sql": "to_regclass('public.shared_templates') is not null and to_regprocedure('public.template_decide(uuid, boolean)') is not null and not has_table_privilege('authenticated', 'public.offered_templates', 'select')",
  "20270125000000_ready_answers.sql": "to_regclass('public.ready_counts') is not null and to_regprocedure('public.ready_hit(uuid, uuid, integer)') is not null and not has_table_privilege('authenticated', 'public.ready_answers', 'select')",
  "20270124000000_memory_care.sql": "to_regprocedure('public.memory_told(uuid, uuid[], text)') is not null and to_regprocedure('public.memory_bring_back(uuid)') is not null and to_regclass('public.chat_memory_uses') is not null",
  "20270123000000_api_keys.sql": "to_regclass('public.api_keys') is not null and not has_table_privilege('authenticated', 'public.api_keys', 'select')",
  "20270122000000_team_things.sql": "(select count(*) from information_schema.columns where table_schema = 'public' and table_name in ('user_sheets', 'ai_presentations', 'user_canvases') and column_name = 'rev') = 3 and exists (select 1 from pg_constraint where conname = 'team_items_kind_check' and pg_get_constraintdef(oid) like '%whiteboard%')",
  "20270121000000_team_write.sql": "to_regclass('public.team_edits') is not null and to_regclass('public.team_here') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'team_items' and column_name = 'lets') and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'user_documents' and column_name = 'rev')",
  "20270120000000_receipt_tax.sql": "(select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'finance_entries' and column_name in ('vat', 'tax_number')) = 2",
  "20270119000000_team_space.sql": "to_regclass('public.team_log') is not null and to_regclass('public.team_comments') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'team_members' and column_name = 'access') and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'team_comments' and column_name = 'proposal_state') and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'business_profiles' and column_name = 'team_shared')",
  "20270118000000_evening_note.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'morning_notes' and column_name = 'last_evening')",
  "20270117000000_dashboard_alerts.sql": "to_regclass('public.dashboard_alerts') is not null",
  "20270116000000_finance_month.sql": "(select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'finance_entries' and column_name in ('category', 'source_ref')) = 2",
  "20270115000000_own_helpers.sql": "to_regclass('public.user_helpers') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'chat_conversations' and column_name = 'helper_id')",
  "20270114000000_view_links.sql": "exists (select 1 from pg_constraint where conname = 'client_links_kind_check' and pg_get_constraintdef(oid) like '%dashboard%')",
  "20270113000000_card_desk.sql": "to_regclass('public.business_bookings') is not null and to_regclass('public.business_unanswered') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'business_profiles' and column_name = 'desk')",
  "20270112000000_morning_notes.sql": "to_regclass('public.morning_notes') is not null",
  "20270111000000_reports.sql": "to_regclass('public.reports') is not null and to_regclass('public.content_refusals') is not null",
  "20270110000000_client_links.sql": "to_regclass('public.client_links') is not null and to_regclass('public.client_comments') is not null",
  "20270109000000_credit_returns.sql": "to_regclass('public.credit_returns') is not null and to_regprocedure('public.return_credits(uuid,uuid,integer,integer,numeric,text,text)') is not null",
  "20270106000000_telegram_talk.sql": "to_regclass('public.telegram_asks') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'telegram_links' and column_name = 'daily_credits')",
  "20270105000000_skills_write.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'user_skills' and column_name = 'versions')",
  "20270104000000_meeting_lines.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'meetings' and column_name = 'lines')",
  "20270103000000_footage.sql": "to_regclass('public.footage_takes') is not null",
  "20270102030000_user_translations.sql": "to_regclass('public.user_translations') is not null",
  "20270102020000_code_project.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'code_sessions' and column_name = 'files')",
  "20270102010000_mcp_sign_in.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'mcp_servers' and column_name = 'oauth_encrypted')",
  "20270102000000_game_public.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'user_games' and column_name = 'public_slug')",
  "20270101010000_assistant_task_url.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'assistant_tasks' and column_name = 'url')",
  "20270101000000_work_versions.sql": "to_regclass('public.work_versions') is not null",
  "20261231020000_iowork_device_load.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'iowork_devices' and column_name = 'load_at')",
  "20261231010000_assistant_reminders.sql": "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'assistant_tasks' and column_name = 'reminded_at')",
  "20261231000000_assistant_tasks.sql": "to_regclass('public.assistant_tasks') is not null",
  "20261225000000_user_canvases.sql": "to_regclass('public.user_canvases') is not null and (select audience from public.feature_flags where key = 'avatars-tool') = 'everyone'",
};

export function bundle() {
  const files = pendingFiles();
  const parts = [
    "-- ============================================================================",
    `-- ΟΛΑ ΤΑ MIGRATIONS ΠΟΥ ΠΕΡΙΜΕΝΟΥΝ, ΣΕ ΕΝΑ ΑΡΧΕΙΟ (${files.length}, από ${FROM}).`,
    "-- Επικόλλησέ το όλο στο Supabase SQL editor και πάτα Run, μία φορά.",
    "-- Τρέχει όλο ή τίποτα (begin … commit). Στο τέλος βγαίνει ένας πίνακας:",
    "-- μία γραμμή ανά migration, με «ok» δίπλα σε όσα είναι πια στη βάση.",
    "-- Αν κάποιο είχε τρέξει ήδη, δεν πειράζει: κάθε αρχείο τρέχει και δεύτερη φορά.",
    "--",
    "-- Φτιάχνεται από το scripts/db/bundle-pending.mjs· μην το διορθώνεις με το χέρι.",
    "-- ============================================================================",
    "",
    "begin;",
    "",
  ];
  for (const f of files) {
    parts.push(`-- ───────────────────────────── ${f} ─────────────────────────────`, readFileSync(`${DIR}/${f}`, "utf8").trimEnd(), "");
  }
  parts.push("commit;", "", "-- Ο ΕΛΕΓΧΟΣ: μία γραμμή ανά migration.");
  parts.push(
    files
      .map((f, i) => `${i ? "union all " : ""}select ${i + 1} as n, '${f}' as migration, case when ${PROOF[f] ?? "null"} then 'ok' else 'ΛΕΙΠΕΙ' end as status`)
      .join("\n") + "\norder by n;",
    "",
  );
  return parts.join("\n");
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const text = bundle();
  if (process.argv.includes("--check")) {
    let current = "";
    try {
      current = readFileSync(OUT, "utf8");
    } catch {}
    if (current !== text) {
      console.log(`${OUT} is stale: run node scripts/db/bundle-pending.mjs`);
      process.exit(1);
    }
    console.log(`${OUT} is current (${pendingFiles().length} migrations).`);
  } else {
    writeFileSync(OUT, text);
    console.log(`wrote ${OUT}: ${pendingFiles().length} migrations`);
  }
}
