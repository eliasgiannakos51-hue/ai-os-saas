/**
 * THE OBJECTS A DEPLOY IS MOST LIKELY TO BE AHEAD OF.
 *
 * /dashboard/overview went down because `home_seen_at` — added by
 * 20260914000000_home_seen_at.sql — was not in the production database.
 * PostgREST answered 400, the page discarded the error, read null as "not
 * onboarded", and redirected every user to /onboarding. It never threw,
 * so nothing caught it, and /api/health said db:true because the database
 * was answering perfectly.
 *
 * IT WAS RIGHT TO SAY db:true. The probe deliberately reads
 * user_onboarding.user_id — a column present since the baseline schema —
 * because an earlier version probed the NEWEST table and reported
 * "database down" every time the schema was one migration behind, which
 * is the single most common state a deploying project is ever in.
 *
 * So drift is a SEPARATE QUESTION from liveness, and this is the list it
 * is asked about: the newest additive objects, the ones a database is
 * most likely not to have yet. `db` still means "did it answer".
 * `schema` means "does it have what this build asks for".
 *
 * DECLARED HERE, KEPT HONEST BY A GATE.
 * scripts/tests/schema-canaries.test.mjs derives the objects the newest
 * migrations add and fails if this list drifts from them — the same
 * arrangement as ROUTE_GROUPS in lib/i18n/message-slices.ts, and for the
 * same reason: a hand-written list that nothing checks is a comment.
 */

export type SchemaCanary = {
  /** What to probe. A column is `table.column`; a function is its name. */
  readonly kind: "column" | "table" | "function";
  readonly table?: string;
  readonly column?: string;
  readonly fn?: string;
  /** The migration that adds it — printed so the fix is one file away. */
  readonly migration: string;
  /** What a user sees when it is missing. */
  readonly breaks: string;
};

export const SCHEMA_CANARIES: readonly SchemaCanary[] = [
  {
    kind: "column",
    table: "user_onboarding",
    column: "home_seen_at",
    migration: "20260914000000_home_seen_at.sql",
    breaks: "/dashboard/overview redirects every user to /onboarding",
  },
  {
    kind: "table",
    table: "nav_events",
    migration: "20260915000000_nav_events.sql",
    breaks: "navigation tracking 404s on every page load",
  },
  {
    kind: "function",
    fn: "consume_rate_limit",
    migration: "20260919000000_atomic_rate_limit.sql",
    breaks: "rate limiting falls back to a read-then-write race",
  },
  {
    kind: "function",
    fn: "record_cost_alert",
    migration: "20260922000000_cost_alert_once.sql",
    breaks: "cost alerts send repeatedly instead of once",
  },
  {
    kind: "function",
    fn: "increment_daily_ai_spend",
    migration: "20260921000000_daily_spend_call_count.sql",
    breaks: "the daily spend ceiling stops counting calls",
  },
  // FOUND BY THE GATE, NOT BY ME. The first version of this list held the
  // five objects I happened to remember from one session. The rule —
  // recently added AND read by src/ — named five more, each one a page
  // that fails while `db` stays true.
  {
    kind: "function",
    fn: "search_all",
    migration: "20260824000000_unified_search.sql",
    breaks: "⌘K search returns nothing, on every query",
  },
  {
    // V6 #2. TWO CANARIES FOR ONE FILE, and the reason is that the two
    // halves fail differently and both fail quietly.
    //
    // Without the COLUMN, every read still works — `select ... surface`
    // simply errors, loadMemories logs and returns [], and the product
    // looks like a person who has never told it anything. Nothing on any
    // screen says the migration did not run.
    kind: "column",
    table: "chat_memory",
    column: "surface",
    migration: "20261007000000_universal_memory.sql",
    breaks: "every feature reads an empty memory and the per-feature list on /dashboard/ai-memory is blank",
  },
  {
    // Without the FUNCTION, nothing is ever learned again — recordMemory
    // is best-effort by design, so the failure is one line in the log and
    // a memory that silently stops growing.
    kind: "function",
    fn: "memory_record",
    migration: "20261007000000_universal_memory.sql",
    breaks: "nothing new is ever remembered, in any feature, and the failure is a log line",
  },
  {
    kind: "function",
    fn: "match_agent_templates",
    migration: "20260826000000_agent_templates.sql",
    breaks: "the agent template picker offers no templates",
  },
  {
    kind: "function",
    fn: "prune_nav_events",
    migration: "20260915000000_nav_events.sql",
    breaks: "the nav-retention cron fails and nav_events grows unbounded",
  },
  {
    // WIRED 2026-09-16, and a canary the same day, because the moment a
    // function becomes one the app CALLS, /api/health has to be able to
    // say whether it is there. It swept nothing for the two weeks it
    // existed unwired; a missing one now takes the whole nav-retention
    // job down with it, including the two sweeps that were working.
    kind: "function",
    fn: "prune_orphan_project_links",
    migration: "20261001000000_projects.sql",
    breaks:
      "the nav-retention cron throws, so nav_events and transition_suggestions stop being swept too, and deleted projects leave their in_project edges behind",
  },
  {
    kind: "function",
    fn: "db_exposure_report",
    migration: "20260917000000_db_exposure_report.sql",
    breaks: "/dashboard/system-health cannot report what the database exposes",
  },
  // OBSERVED MISSING IN PRODUCTION, 2026-09-02, and OLDER than the window
  // the gate derives from. It is here because a live database was without
  // it, which is evidence no heuristic can argue with.
  {
    kind: "function",
    fn: "merge_user_metadata",
    migration: "20260910000000_merge_user_metadata.sql",
    breaks: "seven call sites — the Stripe webhook, /auth/callback, /api/checkout and four more — fall back to read-modify-write on user_metadata, so concurrent writes overwrite each other",
  },
  {
    kind: "function",
    fn: "settle_reservation",
    migration: "20260815_purchased_credits.sql",
    breaks: "credit reservations are never settled — users are charged and not credited",
  },
  // V4.6 — the Stop button. Without the column the cancel routes 500 and
  // the workers never see a stop; a person presses Stop and is charged
  // for the whole run.
  {
    kind: "column",
    table: "ai_jobs",
    column: "cancel_requested_at",
    migration: "20260924000000_stop_requests.sql",
    breaks: "Stop on a background job (agents, files, analysis) fails; the job runs and charges to the end",
  },
  {
    kind: "column",
    table: "user_websites",
    column: "cancel_requested_at",
    migration: "20260924000000_stop_requests.sql",
    breaks: "Stop on a website generation fails; the stream runs and charges to the end",
  },
  {
    kind: "column",
    table: "research_reports",
    column: "cancel_requested_at",
    migration: "20260924000000_stop_requests.sql",
    breaks: "Stop on a research report fails; every question is answered and charged",
  },
  // V4.6 — what the code did to a generated site. Without the column the
  // worker's final update is rejected by PostgREST and the site stays on
  // 'processing' until the stale reaper fails it — after the charge.
  {
    kind: "column",
    table: "user_websites",
    column: "generation_notes",
    migration: "20260925000000_website_generation_notes.sql",
    breaks: "every website generation ends 'failed' after being charged: the row update carrying the notes is rejected",
  },
  // V4.6 — MRR from paid subscriptions only. The function exists since the
  // revenue engine; this version is what stops a beta account with a tier
  // and no Stripe subscription from counting as EUR 2000 of MRR.
  {
    kind: "function",
    fn: "mrr_inputs",
    migration: "20260923000000_mrr_paid_only.sql",
    breaks: "Business Health shows no MRR/ARR at all, or — on the previous version — counts unpaid beta tiers as revenue",
  },
  // ------------------------------------------------------------------
  // 2026-09-11 — THE THREE SCREENS THE OWNER TRIED, none of which had a
  // canary. Their migrations are the three newest in the tree and every
  // one of them is applied by hand; /api/health answered
  // {"schema":{"ok":true,"checked":16,"missing":[]}} while nothing in the
  // list reached past 20260925.
  //
  // schema-canaries.test.mjs §3 now requires one canary per migration in
  // the window, which is what would have said so.
  // ------------------------------------------------------------------
  {
    kind: "column",
    table: "ai_presentations",
    column: "slides",
    migration: "20260929000000_presentation_decks.sql",
    breaks: "Presentations: every deck fails to save AFTER the model has run and the credits are spent — the row carrying the slides is rejected",
  },
  {
    kind: "table",
    table: "generated_posts",
    migration: "20260930000000_generated_posts.sql",
    breaks: "Posts: every generated post fails to save after the model has run; the person waits, is charged, and gets nothing",
  },
  {
    kind: "table",
    table: "projects",
    migration: "20261001000000_projects.sql",
    breaks: "Projects: the page can neither list nor create a project — every request is rejected",
  },
  {
    // THE EXPENSIVE ORDER. The meeting row is written AFTER the
    // transcription has run and settled, so a missing table is not a page
    // that fails to load — it is a person who uploaded a recording,
    // waited, paid for the minutes, and got a transcript that vanishes
    // when they close the tab. The route hands the text back anyway for
    // exactly that reason, which makes the failure survivable and
    // completely invisible without this line.
    kind: "table",
    table: "meetings",
    migration: "20261006000000_meetings.sql",
    breaks:
      "Meetings: a recording is transcribed and CHARGED, and then the row fails to save — the person pays for minutes and keeps nothing",
  },
  // ------------------------------------------------------------------
  // 2026-09-11 — THE RPCs src CALLS, after a sweep found 27 of them with
  // no canary and one canary guarding a function nothing calls any more.
  //
  // `search_all` was the canary; api/search/route.ts moved to
  // `search_all_localized` in 20260914 and the canary stayed behind. So
  // the probe was watching a forwarder while the function every ⌘K query
  // depends on went unwatched — the same shape as the six functions this
  // endpoint once reported missing while all six existed, pointed the
  // other way.
  //
  // rpc-canaries.test.mjs now derives this set from the `.rpc("…")` calls
  // in src/ and requires each one to be either a canary here or a named
  // exemption carrying a reason, so the list cannot fall behind the code
  // again without a red build.
  // ------------------------------------------------------------------
  {
    kind: "function",
    fn: "search_all_localized",
    migration: "20260914000000_search_index_locale.sql",
    breaks: "every ⌘K search fails — api/search calls this and nothing else; search_all survives only as a forwarder nothing calls",
  },
  {
    kind: "function",
    fn: "deduct_credits_atomic",
    migration: "20260815_purchased_credits.sql",
    breaks: "every paid action refuses at the charge: credits are never deducted and no work is done",
  },
  {
    kind: "function",
    fn: "grant_credits_idempotent",
    migration: "20260805_idempotent_credit_grants.sql",
    breaks: "a completed Stripe payment never becomes credits",
  },
  {
    kind: "function",
    fn: "reset_monthly_credits",
    migration: "20260815_purchased_credits.sql",
    breaks: "a subscriber's monthly allowance never refills",
  },
  {
    kind: "function",
    fn: "reset_monthly_credits_for_unbilled",
    migration: "20260813_monthly_credit_reset.sql",
    breaks: "the monthly reset cron fails; unbilled accounts keep last month's balance indefinitely",
  },
  {
    kind: "function",
    fn: "claim_affiliate_commissions",
    migration: "20260820000000_affiliate.sql",
    breaks: "an affiliate's earned commissions can never be claimed",
  },
  {
    kind: "function",
    fn: "consume_voice_seconds",
    migration: "20260827000000_voice_usage.sql",
    breaks: "voice transcription and speech refuse every request",
  },
  {
    kind: "function",
    fn: "voice_usage_this_month",
    migration: "20260827000000_voice_usage.sql",
    breaks: "the voice quota cannot be read, so the monthly cap cannot be enforced",
  },
  {
    kind: "function",
    fn: "mark_cost_alert_delivered",
    migration: "20260823000000_cost_alerts.sql",
    breaks: "a delivered cost alert is never marked, so the same alert is sent again on every cron tick",
  },
  {
    kind: "function",
    fn: "pwa_adoption_summary",
    migration: "20260823000000_pwa_client_stats.sql",
    breaks: "/dashboard/system-health cannot report PWA adoption (the panel says so itself and names the migration)",
  },
  {
    kind: "function",
    fn: "record_template_use",
    migration: "20260826000000_agent_templates.sql",
    breaks: "adopting an agent template fails after the agent has already been created",
  },
  {
    kind: "function",
    fn: "forget_user_in_production_errors",
    migration: "20260808_gdpr_erasure_gaps.sql",
    breaks: "account deletion completes while the deleted user's id stays queryable in production_errors — an Article 17 erasure that did not erase",
  },
  {
    kind: "function",
    fn: "badge_removals_due",
    migration: "20260905000000_badge_removal_credits.sql",
    breaks: "the badge-removal cron fails, so a paid badge removal never takes effect",
  },
  {
    kind: "function",
    fn: "site_shows_badge",
    migration: "20260905000000_badge_removal_credits.sql",
    breaks: "every published site shows the badge — the decision fails towards the badge on purpose, including on sites that paid to remove it",
  },
  {
    kind: "function",
    fn: "routing_savings",
    migration: "20260904000000_model_routing.sql",
    breaks: "the routing panel cannot show what the cheaper models saved",
  },
  {
    kind: "function",
    fn: "routing_success_rates",
    migration: "20260904000000_model_routing.sql",
    breaks: "the router cannot read its own success rates, so it stops learning from outcomes",
  },
  {
    kind: "function",
    fn: "prune_transition_suggestions",
    migration: "20260927000000_transition_suggestions.sql",
    breaks: "the nav-retention cron fails, so transition_suggestions grows unbounded",
  },
  {
    kind: "function",
    fn: "subscription_cohort",
    migration: "20260903000000_revenue_engine.sql",
    breaks: "Business Health cannot show cohort retention",
  },
  {
    kind: "column",
    table: "chat_memory",
    column: "times_seen",
    migration: "20261003000000_chat_memory_dedup_and_retention.sql",
    breaks: "/dashboard/ai-memory 400s and every remembered fact is written again as a new row",
  },
  {
    kind: "function",
    fn: "chat_memory_record",
    migration: "20261003000000_chat_memory_dedup_and_retention.sql",
    breaks: "chat memory stops being written at all — the extractor calls this and nothing else",
  },
  {
    kind: "column",
    table: "ai_jobs",
    column: "timeline",
    migration: "20261004200000_ai_jobs_timeline.sql",
    breaks: "no job records its steps, so the timeline under a finished agent run stays empty",
  },
  {
    kind: "column",
    table: "user_websites",
    column: "timeline",
    migration: "20261008000000_website_timeline.sql",
    breaks: "a website generation records no phases, so the builder falls back to rotating messages and shows no timeline or per-step credits",
  },
  {
    kind: "table",
    table: "feature_flags",
    migration: "20261017000000_feature_flags.sql",
    breaks: "every switch on /dashboard/system-health reads as 'you and the test account' and cannot be changed, so a finished tool cannot be opened to everyone",
  },
  {
    kind: "column",
    table: "chat_messages",
    column: "rating",
    migration: "20261016000000_chat_message_rating.sql",
    breaks: "thumbs up and down under a Chat answer fail to save, and say so",
  },
  {
    kind: "column",
    table: "chat_messages",
    column: "attachments",
    migration: "20261018000000_chat_message_attachments.sql",
    breaks: "a Chat message's PDFs and images are answered but not kept: after a reload the chips are gone, and a later question in the same conversation no longer sees them",
  },
  {
    kind: "column",
    table: "chat_messages",
    column: "provenance",
    migration: "20261018000000_chat_message_attachments.sql",
    breaks: "which remembered facts an answer used is shown when it arrives but not after a reload",
  },
  {
    kind: "column",
    table: "generated_images",
    column: "variants",
    migration: "20261019000000_generated_images.sql",
    breaks: "the Image tool makes four pictures, cannot write their row, deletes them again and charges nothing — so it makes nothing at all",
  },
  {
    kind: "column",
    table: "automation_runs",
    column: "steps",
    migration: "20261021000000_automation_flows.sql",
    breaks: "Automations as boxes (switch \"automations\") cannot save a single automation, so nothing is made, run or shown — and a file upload queues nothing",
  },
  {
    kind: "column",
    table: "leads",
    column: "stage",
    migration: "20261023000000_lead_stages.sql",
    breaks: "Sales stages (switch \"finance-sales\") cannot move a contact or set its reminder: every move answers «it could not be saved», and no reminder is ever sent",
  },
  {
    kind: "table",
    table: "user_games",
    migration: "20261024000000_user_games.sql",
    breaks: "Games (no switch since 2026-10-24) plan a game, charge for the plan, and cannot keep it: the person pays and sees «it could not be saved»; the page itself shows no games",
  },
  {
    kind: "table",
    table: "tool_notify_subscriptions",
    migration: "20261028000000_tool_notify_subscriptions.sql",
    breaks: "Every «Notify me» press on a not-ready All tools tile answers «it could not be saved», and nobody is ever told when that tool opens",
  },
  {
    kind: "table",
    table: "translate_glossary",
    migration: "20261029000000_translate_glossary.sql",
    breaks: "Glossary terms the account saved stop showing or saving in the standalone Translate tool, and «it could not be saved» answers every attempt",
  },
  {
    kind: "table",
    table: "user_apps",
    migration: "20261030000000_user_apps.sql",
    breaks: "The App builder plans an app, charges for it and then cannot store it: «it could not be saved» after the model has already been paid for, and no app the account made is ever listed again",
  },
  {
    kind: "table",
    table: "app_records",
    migration: "20261220000000_app_records.sql",
    breaks: "«Open the app» shows its screens, but a form says «it was not saved» on every press and every list is empty: there is nowhere for an app's rows to go",
  },
  {
    kind: "table",
    table: "app_visitors",
    migration: "20261222000000_app_public.sql",
    breaks: "«Give it an address» says «that didn't work» on every press, and no app has a public address: there is no column for the address and no table for its visitors",
  },
  {
    kind: "table",
    table: "user_canvases",
    migration: "20261225000000_user_canvases.sql",
    breaks: "The Whiteboard and Dashboards draw and count, but say «Not saved» after every change and keep no list: a reload loses the board or the dashboard",
  },
  {
    kind: "table",
    table: "user_sheets",
    migration: "20261221000001_user_sheets.sql",
    breaks: "Sheets says «Not saved» after every change and the list of your sheets stays empty: a reload loses the sheet, as before",
  },
  {
    kind: "table",
    table: "iowork_devices",
    migration: "20261031000000_iowork_devices.sql",
    breaks: "iowork can connect no computer at all: the person types the code their machine is showing and gets «something went wrong», and /dashboard/iowork lists nothing it could disconnect",
  },
  {
    kind: "table",
    table: "iowork_pairings",
    migration: "20261031000000_iowork_devices.sql",
    breaks: "The desktop app can never show a code: pairing fails at its first step, before the person is asked to type anything, so no computer can be connected",
  },
  {
    kind: "table",
    table: "iowork_commands",
    migration: "20261204000000_iowork_commands.sql",
    breaks: "Pilot can send nothing to a connected computer: every request to open an app or move a file fails before the computer is asked, and the desktop app's poll answers an error instead of «nothing for you»",
  },
  {
    kind: "table",
    table: "iowork_chats",
    migration: "20261208000000_iowork_chats.sql",
    breaks: "The IOWork page keeps no history: «Ιστορικό» says it is not available and each conversation lives only in the browser it was typed in, lost on another device or after clearing the browser",
  },
  {
    kind: "table",
    table: "work_stops",
    migration: "20261217000000_work_stops.sql",
    breaks: "With «background-work» on, a Stop press cannot be recorded, so every tool falls back to stopping its work when the page is closed — the behaviour from before; nothing is charged for a stop that was not seen",
  },
  {
    kind: "table",
    table: "iowork_schedules",
    migration: "20261218000000_iowork_schedules.sql",
    breaks: "«Κάν' το αυτόματα» under a finished IOWork list says a migration is missing, and no scheduled IOWork work runs: the cron finds no table and stores nothing",
  },
  {
    kind: "table",
    table: "telegram_links",
    migration: "20261031000001_telegram_link.sql",
    breaks: "The whole Connect page goes down to a «not ready yet» Telegram section: the account can connect no chat, and a chat that was connected before loses the right to command Ionexa with nothing on screen saying why",
  },
  {
    kind: "table",
    table: "telegram_pairings",
    migration: "20261031000001_telegram_link.sql",
    breaks: "Pressing «Σύνδεση» on the Telegram section fails at its first step: no code is ever shown, so no chat can be connected",
  },
  {
    kind: "table",
    table: "rebuild_projects",
    migration: "20261027000000_rebuild_projects.sql",
    breaks: "Rebuild plans an app and charges for the plan, then cannot save it: the person pays and sees «it could not be saved», and no app appears in its own history",
  },
  {
    kind: "column",
    table: "rebuild_projects",
    column: "has_app_phase",
    migration: "20261105000000_rebuild_app_phase.sql",
    breaks: "Rebuild's «Approve plan» (Κομμάτι 3) cannot tell a two-phase app from a one-phase one: every app looks like it needs an App-logic phase, or none ever does",
  },
  {
    kind: "column",
    table: "rebuild_projects",
    column: "app_definition",
    migration: "20261105000000_rebuild_app_phase.sql",
    breaks: "Rebuild charges for the App-logic phase and then cannot save its result: the person pays and sees «it could not be saved», and the Write phase that follows never gets the structured definition it needs",
  },
  {
    kind: "column",
    table: "rebuild_projects",
    column: "subdomain",
    migration: "20261106000000_rebuild_publish.sql",
    breaks: "Rebuild's Publish (Κομμάτι 4) cannot save the address the app was given: the person sees it published and the link 404s, because /a/[subdomain] has nothing to look up",
  },
  {
    // Κομμάτι 1 has no write path (the migration grants select only), so
    // a missing table would not surface as a visible error: loadSkills
    // catches the failed select and returns [] (lib/skills/load.ts), the
    // same empty state as a reader with zero rows. A row put there by
    // hand for testing would silently never appear, with nothing on
    // screen to say why.
    kind: "table",
    table: "user_skills",
    migration: "20261107000000_user_skills.sql",
    breaks: "Skills (switch \"skills-tool\") shows «no skills yet» even to a reader a skill was put in by hand — loadSkills swallows the failed select and returns an empty list, with no error on screen to say the table never arrived",
  },
  {
    kind: "table",
    table: "pending_deletions",
    migration: "20261108000000_pending_deletions.sql",
    breaks: "With the switch \"deferred-deletion\" on, confirming an account deletion fails at its last step: scheduleDeletion's insert fails, the link is given back, and the person sees «Something went wrong» every time they try; Settings cannot show or cancel a scheduled deletion and api/cron/execute-deletions finds nothing to run",
  },
  {
    // NOTHING FAILS WITHOUT IT, which is why it needs a probe: the
    // application falls back (lib/account/pending-deletion.ts), so the
    // only sign this file never ran is two guarantees quietly absent.
    kind: "column",
    table: "pending_deletions",
    column: "previous_cancel_token_hashes",
    migration: "20261112000000_pending_deletions_one_open.sql",
    breaks: "Nothing on screen: a second confirmation of a deletion already scheduled writes a second row with the same date instead of joining the first (either email's link still cancels both), and a carried-out deletion leaves no record — the row still goes with the account, so nothing shows the deletion ever ran",
  },
  {
    // logAdminAction does not read its insert's error and readAuditLog
    // answers [] on one (lib/admin/audit-log.ts), so a missing table is
    // silent on both sides — which is why it needs a probe.
    kind: "table",
    table: "admin_audit_log",
    migration: "20261110000000_admin_audit_log.sql",
    breaks: "Every admin action goes unrecorded: the admin dashboard's audit trail stays empty while refunds, credit adjustments and suspensions go through with no record of who did them, and nothing on screen says the table never arrived",
  },
  {
    kind: "table",
    table: "my_stuff_sessions",
    migration: "20261024100000_my_stuff_sessions.sql",
    breaks: "«Τα δικά μου» (switch \"my-stuff\") charges for a question and cannot save the answer: the person pays and sees «it could not be saved», and no session appears in its own history",
  },
  {
    kind: "column",
    table: "project_flows",
    column: "steps",
    migration: "20261022000000_project_flows.sql",
    breaks: "Flows (switch \"flows\") cannot be approved: the project is made but the flow is not saved, so no step runs",
  },
  {
    kind: "column",
    table: "projects",
    column: "primary_colour",
    migration: "20261025000000_projects_colours.sql",
    breaks: "a project's colour picker (owner's message 2026-10-22, point 6) cannot save either colour: the PATCH route's write fails and the page shows the colour reverting every time",
  },
  {
    kind: "column",
    table: "projects",
    column: "notes",
    migration: "20261101000000_projects_notes.sql",
    breaks: "«What Ionexa knows» (Projects Κομμάτι 4) cannot save: the PATCH route's write fails, the field reverts on every blur, and nothing a project's own chats/creates/plans/agent builds read ever carries what was written there",
  },
  {
    kind: "column",
    table: "projects",
    column: "share_token",
    migration: "20261102000000_projects_share_token.sql",
    breaks: "Share (Projects Κομμάτι 7) cannot create or revoke a link: api/projects/[id]/share's POST/DELETE fail, and the project page's Share button never shows one",
  },
  {
    kind: "column",
    table: "meeting_actions",
    column: "remind_at",
    migration: "20261103000000_meeting_action_reminders.sql",
    breaks: "«Remind me» (Meetings Κομμάτι 4) cannot save a reminder: the PATCH route's write fails, and api/cron/meeting-action-reminders has no column to read, so nothing is ever sent",
  },
  {
    kind: "table",
    table: "meeting_questions",
    migration: "20261104000000_meeting_questions.sql",
    breaks: "Q&A about a meeting (Meetings Κομμάτι 6) answers the question but fails to save it: api/meetings/[id]/ask's insert fails after the model has already been charged, and the question never shows again on reopening the meeting",
  },
  {
    kind: "function",
    fn: "chat_memory_fold",
    migration: "20261004100000_chat_memory_fold_matches_app.sql",
    breaks: "every fact remembered before 2026-10-03 is stored again as a second row the next time it is said, because its stored fold still ends in a full stop",
  },
  {
    kind: "function",
    fn: "chat_memory_prunable",
    migration: "20261003000000_chat_memory_dedup_and_retention.sql",
    breaks: "/dashboard/ai-memory cannot show what retention would remove, so the page loads without its clean-up offer",
  },
  {
    kind: "function",
    fn: "prune_chat_memory",
    migration: "20261003000000_chat_memory_dedup_and_retention.sql",
    breaks: "the clean-up button on /dashboard/ai-memory fails",
  },
  // delete_user_storage_objects (20261005000000) is no longer probed:
  // account deletion removes files through the Storage API since
  // 2026-10-08 (src/lib/account/erase-storage.ts), because Supabase
  // refuses that function's delete, so its absence breaks nothing.
  {
    kind: "column",
    table: "automation_flows",
    column: "minutes_saved",
    migration: "20261114000000_automation_minutes_saved.sql",
    breaks: "«Σου γλίτωσε» (Automations, the switch automation-time-saved) is not drawn for anyone: the page's own read of the column fails and hides the minutes field and the time saved, so the owner sees nothing to set and nothing measured — every other part of Automations works as before",
  },
  {
    kind: "table",
    table: "github_connections",
    migration: "20261025100000_github_connections.sql",
    breaks: "the Coding tool's GitHub connection fails to save after OAuth and the connect flow silently drops the token",
  },
  {
    kind: "table",
    table: "mcp_servers",
    migration: "20261026000000_mcp_servers.sql",
    breaks: "Connect by address: adding an app fails at its final save, and the apps already connected are not listed",
  },
  {
    kind: "function",
    fn: "clamp_credits_to_plan",
    migration: "20261117000000_billing_reversals.sql",
    breaks: "a move to a lower plan or the end of a subscription leaves the higher plan's balance in place instead of lowering it to the new allowance",
  },
  {
    kind: "function",
    fn: "reverse_purchased_credits",
    migration: "20261117000000_billing_reversals.sql",
    breaks: "a refunded or lost-dispute credit pack keeps its credits on the balance",
  },
  {
    kind: "function",
    fn: "telegram_spend",
    migration: "20270106000000_telegram_talk.sql",
    breaks: "what is spent in Telegram is not counted for the day, so the limit its person set there stops nothing",
  },
  {
    // Without the FUNCTION, nothing is ever added to the business's own
    // network — extraction is best-effort, never allowed to fail the chat
    // itself (lib/chat/memory.ts), the same shape memory_record above is
    // held to, so the failure is one log line and the panel on
    // /dashboard/ai-memory silently stops growing.
    kind: "function",
    fn: "business_contact_record",
    migration: "20261121000000_business_contacts.sql",
    breaks: "no customer, supplier or partner named in Chat is ever remembered, and the failure is a log line",
  },
  {
    // «Μόνο Ευρώπη» (agent/mistral, 2026-11-07): a column add on an
    // EXISTING table, not a new table — the shape the pending list this
    // repository keeps said this canary should take.
    kind: "column",
    table: "user_credits",
    column: "eu_only_ai",
    migration: "20261122000000_eu_only_ai.sql",
    breaks: "the account's own «Μόνο Ευρώπη» toggle (dashboard/settings) 500s on GET and PATCH, which looks identical to the setting simply not existing",
  },
  {
    // SILENT ON PURPOSE: the crons log the failed read and skip nobody
    // (lib/auth/suspended-accounts.ts), so this probe is the only place
    // the gap shows.
    kind: "function",
    fn: "suspended_user_ids",
    migration: "20261115000000_account_suspension.sql",
    breaks: "A suspended account's agents, automations, flows and reminders keep running on schedule, and an account suspended before 2026-11-05 can clear its own suspension flag — sign-in and the API are still refused",
  },
  {
    // ONE OBJECT FOR THE WHOLE FILE: discord_builds and discord_build_items
    // are the other two 20261119000000 creates, and a missing
    // discord_guilds answers the same "was this ever pasted in" question
    // for all three — api/discord/connect's callback writes this one first.
    kind: "table",
    table: "discord_guilds",
    migration: "20261119000000_discord_bot.sql",
    breaks: "connecting a Discord server fails at the final save after the OAuth round trip, and /dashboard/discord shows no server ever connected",
  },
  {
    // Automations Κομμάτι 2a (2026-11-08): modeFor/modesByFlowIds
    // (lib/automations/flow-access.ts) already answer DEFAULT_FLOW_MODE
    // on a column-missing error, same as minutes_saved before it — so a
    // database this was never pasted into looks identical to one where
    // every automation is simply "auto", and nothing else would say so.
    kind: "column",
    table: "automation_flows",
    column: "mode",
    migration: "20261123000000_automation_mode.sql",
    breaks: "every automation silently stays \"auto\" — Shadow and Supervised can be set from the PATCH route but never take effect, with no error anywhere",
  },
  {
    // FS1 (2026-11-11): api/voice/live/start writes this row after the
    // first minute is paid and before the answer is handed to the
    // browser; without the table it refunds nothing it has not taken and
    // answers «not ready», which from the screen is one sentence.
    kind: "table",
    table: "voice_live_sessions",
    migration: "20261124000000_voice_live_sessions.sql",
    breaks: "a live voice conversation cannot start for anyone the switch \"voice-live\" is open to — the call is refused before it connects",
  },
  // Ionexa Payments (2026-11-11): one canary for the four tables.
  {
    kind: "table",
    table: "payments_accounts",
    migration: "20261125000000_ionexa_payments.sql",
    breaks: "the Payments page cannot connect a business or show any data for anyone the switch \"ionexa-payments\" is open to — the connect route catches the missing table and answers \"not ready\"",
  },
  // Agent approvals (AG1 Κ3, 2026-11-11).
  {
    kind: "table",
    table: "agent_approvals",
    migration: "20261126000000_agent_approvals.sql",
    breaks: "agents cannot request approval for irreversible actions — every action that needs approval would fail silently, with the agent either proceeding without asking or stopping with no way to resume",
  },
  {
    kind: "column",
    table: "payments_accounts",
    column: "invoice_settings",
    migration: "20261129000000_payments_invoices.sql",
    breaks: "the invoice settings form returns null, and every invoice attempt falls back to hard-coded defaults rather than the seller's saved preferences",
  },
  {
    kind: "table",
    table: "payments_coupons",
    migration: "20261128000000_payments_coupons.sql",
    breaks: "the coupons tab shows nothing, creating a coupon fails, and applying discounts at checkout is impossible",
  },
  {
    kind: "table",
    table: "payments_subscriptions",
    migration: "20261127000000_payments_subscriptions.sql",
    breaks: "the payments dashboard subscriptions tab shows nothing, recurring product checkout fails to record the subscription, and webhook handlers for subscription lifecycle events silently lose data",
  },
  // n8n canvas (2026-11-26). The two switches that read these are
  // "automation-canvas-cards" (edges, layout) and "automation-run-outputs".
  {
    kind: "column",
    table: "automation_flows",
    column: "edges",
    migration: "20261126000000_automation_graph.sql",
    breaks: "saving a flow with branches fails at the save, and the canvas draws every flow as a straight line whatever the person connected",
  },
  {
    kind: "table",
    table: "automation_run_step_outputs",
    migration: "20261126100000_automation_run_step_outputs.sql",
    breaks: "the input/output panels of a run stay empty; the run itself still works, because a failed output write is logged and never fails the run",
  },
  // Tags and multi-trigger (2026-11-30). Both columns are behind feature
  // switches that read them only when the switch is open.
  {
    kind: "column",
    table: "automation_flows",
    column: "tags",
    migration: "20261130100000_automation_tags.sql",
    breaks: "the tags display on the automation editor shows nothing, and filtering automations by tag returns no results",
  },
  {
    kind: "column",
    table: "automation_flows",
    column: "extra_triggers",
    migration: "20261130200000_automation_multi_trigger.sql",
    breaks: "adding a second trigger to an automation silently fails to save, and the multi-trigger panel shows no extra triggers",
  },
  {
    kind: "table",
    table: "user_notes",
    migration: "20261203000000_user_notes.sql",
    breaks: "the Notes page cannot load or save a note, and Pilot's «Save to Notes» says the note was not saved",
  },
  {
    kind: "table",
    table: "assistant_tasks",
    migration: "20261231000000_assistant_tasks.sql",
    breaks: "the Assistant keeps tasks and reminders on the one device they were said on, and its card says so; no other device shows them",
  },
  {
    kind: "column",
    table: "assistant_tasks",
    column: "reminded_at",
    migration: "20261231010000_assistant_reminders.sql",
    breaks: "the Assistant's reminders ring only in an open page; with it closed nothing is sent (api/cron/assistant-reminders answers not_ready)",
  },
  {
    kind: "column",
    table: "iowork_devices",
    column: "load_at",
    migration: "20261231020000_iowork_device_load.sql",
    breaks: "the connected computer's processor, memory and disk are not kept, and the Assistant's System card shows none",
  },
  {
    kind: "table",
    table: "work_versions",
    migration: "20270101000000_work_versions.sql",
    breaks: "no earlier version of a document, a deck, posts or a report is kept, and «Versions» on each says so; the work itself saves as before",
  },
  {
    kind: "column",
    table: "assistant_tasks",
    column: "url",
    migration: "20270101010000_assistant_task_url.sql",
    breaks: "an approved post still rings at its hour, but a press on the notification opens the Assistant's day instead of the post",
  },
  {
    kind: "column",
    table: "user_games",
    column: "public_slug",
    migration: "20270102000000_game_public.sql",
    breaks: "a game cannot be published at its own address and takes no picture of the person's own; making and playing it work as before",
  },
  {
    kind: "column",
    table: "mcp_servers",
    column: "oauth_encrypted",
    migration: "20270102010000_mcp_sign_in.sql",
    breaks: "an app that is signed in to (Notion, Canva, Figma…) cannot be connected, and what each app was asked lately is not shown; an app with a pasted key works as before",
  },
  {
    kind: "column",
    table: "code_sessions",
    column: "files",
    migration: "20270102020000_code_project.sql",
    breaks: "a task on the new Coding screen is not kept when the page closes, and the screen says so; the sessions of before open as they did",
  },
  {
    kind: "table",
    table: "user_translations",
    migration: "20270102030000_user_translations.sql",
    breaks: "a translation on the new Translate screen is made and downloaded as usual, and is not kept for another day; the screen says so",
  },
  {
    kind: "table",
    table: "footage_takes",
    migration: "20270103000000_footage.sql",
    breaks: "Video and Films stay as they were before the approved screens: the pages ask for the table first",
  },
  {
    kind: "column",
    table: "meetings",
    column: "lines",
    migration: "20270104000000_meeting_lines.sql",
    breaks: "Meetings stays as it was before the approved screen: the page asks for the column first, and a meeting is kept as text without its seconds",
  },
  {
    kind: "column",
    table: "user_skills",
    column: "versions",
    migration: "20270105000000_skills_write.sql",
    breaks: "a skill is drafted and shown and «Κράτα τη» answers that it did not work: the table still refuses every write",
  },
  {
    kind: "column",
    table: "telegram_links",
    column: "daily_credits",
    migration: "20270106000000_telegram_talk.sql",
    breaks: "the Telegram bot answers nothing: it stops before the first message it cannot mark as answered, and the Connect page shows the chat without its limit",
  },
  {
    kind: "table",
    table: "billing_problems",
    migration: "20270107000000_billing_problems.sql",
    breaks: "a payment that failed is Stripe's alone again: it is not tried at ten in the morning, nobody is told by IONEXA, and nothing is paused",
  },
  {
    kind: "table",
    table: "business_profiles",
    migration: "20270108000000_business_profile.sql",
    breaks: "«Η επιχείρησή μου» opens and says that it cannot keep anything: no tool learns the prices and the hours, and there is no card",
  },
  {
    kind: "column",
    table: "team_members",
    column: "access",
    migration: "20270119000000_team_space.sql",
    breaks: "a team's page is as it was before: a list of people, with nothing in common",
  },
  {
    kind: "table",
    table: "team_items",
    migration: "20270119000000_team_space.sql",
    breaks: "nothing can be put in a team's space",
  },
  {
    kind: "column",
    table: "team_items",
    column: "lets",
    migration: "20270121000000_team_write.sql",
    breaks: "nobody can say what the team may do with one thing: everything in common is seen and commented on",
  },
  {
    kind: "column",
    table: "user_documents",
    column: "rev",
    migration: "20270121000000_team_write.sql",
    breaks: "a team cannot write one document together: the page does not open",
  },
  {
    kind: "table",
    table: "post_plans",
    migration: "20270128000000_post_plans.sql",
    breaks: "a month of posts is planned and shown, and is not kept",
  },
  {
    kind: "column",
    table: "meetings",
    column: "outcome",
    migration: "20270129000000_meeting_outcome.sql",
    breaks: "what a meeting decided and left open is shown once and is not kept",
  },
  {
    kind: "column",
    table: "leads",
    column: "touched_at",
    migration: "20270130000000_lead_board.sql",
    breaks: "Sales is the list it was, with no board, no amounts and nobody told of who was left alone",
  },
  {
    kind: "column",
    table: "leads",
    column: "value",
    migration: "20270130000000_lead_board.sql",
    breaks: "what a contact is worth cannot be written",
  },
  {
    kind: "column",
    table: "trades",
    column: "picture_file",
    migration: "20270131000000_trade_picture.sql",
    breaks: "a picture of the chart cannot be put beside a trade",
  },
  {
    kind: "table",
    table: "goal_measures",
    migration: "20270201000000_goal_measures.sql",
    breaks: "a goal has no number, only its steps",
  },
  {
    kind: "column",
    table: "morning_notes",
    column: "weekly",
    migration: "20270202000000_week_note.sql",
    breaks: "your week cannot be turned on: the setting says that it is not ready",
  },
  {
    kind: "table",
    table: "ready_answers",
    migration: "20270125000000_ready_answers.sql",
    breaks: "the same question is asked of the model again and paid whole, and the owner's page says nothing of ready answers",
  },
  {
    kind: "table",
    table: "ready_counts",
    migration: "20270125000000_ready_answers.sql",
    breaks: "the owner's page has no numbers for ready answers",
  },
  {
    kind: "function",
    fn: "ready_hit",
    migration: "20270125000000_ready_answers.sql",
    breaks: "a ready answer is given and not counted",
  },
  {
    kind: "function",
    fn: "ready_count",
    migration: "20270125000000_ready_answers.sql",
    breaks: "the owner's page does not count what was asked again or disliked",
  },
  {
    kind: "table",
    table: "offered_templates",
    migration: "20270126000000_shared_templates.sql",
    breaks: "nobody is asked whether others may begin from what worked for them",
  },
  {
    kind: "table",
    table: "shared_templates",
    migration: "20270126000000_shared_templates.sql",
    breaks: "what worked for others is not among the ready automations and helpers",
  },
  {
    kind: "function",
    fn: "template_taken",
    migration: "20270126000000_shared_templates.sql",
    breaks: "how many began from a shared automation or helper is not counted",
  },
  {
    kind: "function",
    fn: "template_decide",
    migration: "20270126000000_shared_templates.sql",
    breaks: "the owner's yes or no on an offered automation or helper does not go through",
  },
  {
    kind: "table",
    table: "recovery_codes",
    migration: "20270127000000_second_step.sql",
    breaks: "a second code at the sign-in cannot be turned on: Settings says that it is not ready yet",
  },
  {
    kind: "function",
    fn: "recovery_use",
    migration: "20270127000000_second_step.sql",
    breaks: "somebody who lost the phone with their second code cannot come in with a recovery code",
  },
  {
    kind: "table",
    table: "chat_memory_past",
    migration: "20270124000000_memory_care.sql",
    breaks: "the Memory page says nothing of what may have changed or what was replaced, and an old line stays beside the newer one",
  },
  {
    kind: "table",
    table: "chat_memory_uses",
    migration: "20270124000000_memory_care.sql",
    breaks: "the Memory page does not say which tools were told a line",
  },
  {
    kind: "function",
    fn: "memory_put_aside",
    migration: "20270124000000_memory_care.sql",
    breaks: "a line that a newer one replaced stays, and every tool is told both",
  },
  {
    kind: "function",
    fn: "memory_confirm",
    migration: "20270124000000_memory_care.sql",
    breaks: "«Ισχύει ακόμα» on the Memory page does nothing, and what its person confirmed is still called old",
  },
  {
    kind: "function",
    fn: "memory_bring_back",
    migration: "20270124000000_memory_care.sql",
    breaks: "a line that was replaced by mistake cannot be brought back",
  },
  {
    kind: "function",
    fn: "memory_told",
    migration: "20270124000000_memory_care.sql",
    breaks: "the Memory page does not say which tools read a line",
  },
  {
    kind: "table",
    table: "api_keys",
    migration: "20270123000000_api_keys.sql",
    breaks: "the Ionexa API in Settings says that it is not ready yet, and no program is answered",
  },
  {
    kind: "column",
    table: "user_sheets",
    column: "rev",
    migration: "20270122000000_team_things.sql",
    breaks: "a team cannot write one sheet together: the page does not open",
  },
  {
    kind: "column",
    table: "ai_presentations",
    column: "rev",
    migration: "20270122000000_team_things.sql",
    breaks: "a team cannot write one presentation together: the page does not open",
  },
  {
    kind: "column",
    table: "user_canvases",
    column: "rev",
    migration: "20270122000000_team_things.sql",
    breaks: "a team cannot write one whiteboard together, nor put one in common",
  },
  {
    kind: "table",
    table: "team_edits",
    migration: "20270121000000_team_write.sql",
    breaks: "who changed what in a common document is not kept",
  },
  {
    kind: "table",
    table: "team_here",
    migration: "20270121000000_team_write.sql",
    breaks: "nobody sees who else has a common document open",
  },
  {
    kind: "table",
    table: "team_invite_links",
    migration: "20270119000000_team_space.sql",
    breaks: "a team has no invitation link: people are asked in by email alone",
  },
  {
    kind: "table",
    table: "team_comments",
    migration: "20270119000000_team_space.sql",
    breaks: "nobody can write beside something the team has in common",
  },
  {
    kind: "column",
    table: "team_comments",
    column: "proposal_state",
    migration: "20270119000000_team_space.sql",
    breaks: "«@Ionexa» in a comment writes nothing: the proposal has no place to be kept",
  },
  {
    kind: "column",
    table: "business_profiles",
    column: "team_shared",
    migration: "20270119000000_team_space.sql",
    breaks: "a team cannot have one business in common: each member writes their own",
  },
  {
    kind: "table",
    table: "team_log",
    migration: "20270119000000_team_space.sql",
    breaks: "a team's space does not open: what is done in it cannot be written down",
  },
  {
    kind: "column",
    table: "morning_notes",
    column: "evening",
    migration: "20270118000000_evening_note.sql",
    breaks: "the evening note cannot be turned on: the setting says that it is not ready",
  },
  {
    kind: "column",
    table: "finance_entries",
    column: "vat",
    migration: "20270120000000_receipt_tax.sql",
    breaks: "a receipt by photograph is written without its VAT and its tax number: the two fields are not shown",
  },
  {
    kind: "column",
    table: "finance_entries",
    column: "tax_number",
    migration: "20270120000000_receipt_tax.sql",
    breaks: "a receipt by photograph is written without its VAT and its tax number: the two fields are not shown",
  },
  {
    kind: "table",
    table: "dashboard_alerts",
    migration: "20270117000000_dashboard_alerts.sql",
    breaks: "a number on a dashboard cannot be watched: the button says that a step is missing",
  },
  {
    kind: "column",
    table: "finance_entries",
    column: "category",
    migration: "20270116000000_finance_month.sql",
    breaks: "the month in Finances is shown and no category can be put right",
  },
  {
    kind: "column",
    table: "finance_entries",
    column: "source_ref",
    migration: "20270116000000_finance_month.sql",
    breaks: "a payment through Ionexa Payments does not write itself in Finances",
  },
  {
    kind: "table",
    table: "user_helpers",
    migration: "20270115000000_own_helpers.sql",
    breaks: "the helpers' page says that a step is missing, and nobody can make one",
  },
  {
    kind: "column",
    table: "chat_conversations",
    column: "helper_id",
    migration: "20270115000000_own_helpers.sql",
    breaks: "a talk with a helper forgets at its second message who it is with",
  },
  {
    kind: "table",
    table: "business_bookings",
    migration: "20270113000000_card_desk.sql",
    breaks: "the card takes no bookings and answers no questions, and its owner's page says that it is not ready yet",
  },
  {
    kind: "table",
    table: "business_unanswered",
    migration: "20270113000000_card_desk.sql",
    breaks: "a question that the card could not answer is not shown to its owner",
  },
  {
    kind: "column",
    table: "business_profiles",
    column: "desk",
    migration: "20270113000000_card_desk.sql",
    breaks: "what an owner turned on for their card is not kept, and the card is as it was",
  },
  {
    kind: "table",
    table: "morning_notes",
    migration: "20270112000000_morning_notes.sql",
    breaks: "the morning note in Settings says that it is not ready yet, and nobody gets one",
  },
  {
    kind: "table",
    table: "content_refusals",
    migration: "20270111000000_reports.sql",
    breaks: "what is not made is still refused, but the owner's list of accounts that ask again and again stays empty",
  },
  {
    kind: "table",
    table: "reports",
    migration: "20270111000000_reports.sql",
    breaks: "«Πρόβλημα;» and the report page answer that they are not ready yet, and the owner's list says which migration is missing",
  },
  {
    kind: "table",
    table: "client_links",
    migration: "20270110000000_client_links.sql",
    breaks: "«Στον πελάτη» in Document, Slides, Posts and Image says that it is not ready yet, and no /c/ address opens",
  },
  {
    kind: "table",
    table: "client_comments",
    migration: "20270110000000_client_links.sql",
    breaks: "a customer's comment is not kept and the page says that it was not sent",
  },
  {
    kind: "table",
    table: "credit_returns",
    migration: "20270109000000_credit_returns.sql",
    breaks: "«Δεν μου κάνει» is offered beside what was spent and answers that it is not ready yet; nobody's credits go back",
  },
  {
    kind: "function",
    fn: "return_credits",
    migration: "20270109000000_credit_returns.sql",
    breaks: "«Δεν μου κάνει» answers that it is not ready yet: the limits and the return are this one function",
  },
];
