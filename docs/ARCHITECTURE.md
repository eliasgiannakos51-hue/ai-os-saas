# Πώς είναι φτιαγμένο το Ionexa

Για όποιον ανοίγει τον κώδικα πρώτη φορά (MASTER 13 Δ). Γράφτηκε από τον ίδιο τον κώδικα, 2027-01-02. Ο έλεγχος
`scripts/tests/architecture.test.mjs` αποτυγχάνει αν λείπει από εδώ ένας φάκελος του `src/lib`, μια προγραμματισμένη
εργασία ή μια μεταβλητή που ζητά ο κώδικας.

## Με δύο λόγια

Μία εφαρμογή Next.js (App Router, React, TypeScript) στο Vercel, με Supabase για λογαριασμούς, βάση και αρχεία.
Ο browser μιλά με τις σελίδες (`src/app/dashboard`) και με τις διαδρομές (`src/app/api`). Τα μοντέλα και οι πάροχοι
καλούνται μόνο από τον server. Το IOWork είναι ξεχωριστή εφαρμογή για τον υπολογιστή, στο `apps/iowork`.

Μια αίτηση περνά πάντα από τα ίδια βήματα:

1. Ποιος είσαι: `src/lib/auth`. Η βάση ελέγχει ξανά μόνη της, με row level security σε κάθε πίνακα.
2. Σου ανοίγει; `isFeatureOn` από το `src/lib/flags/flags.ts`.
3. Πόσες φορές: `src/lib/rate-limit.ts`.
4. Πόσο κοστίζει: κράτηση credits πριν, χρέωση όσων ξοδεύτηκαν μετά (`src/lib/billing/charged-step.ts`).
5. Το μοντέλο: `src/lib/ai/providers/complete.ts`. Ό,τι έρχεται από αρχείο, σελίδα ή email μπαίνει ως δεδομένα, ποτέ ως εντολή.
6. Αποθήκευση, και απάντηση στη γλώσσα του ανθρώπου (`messages`, δέκα γλώσσες).

## Τα συστήματα, ένας φάκελος το καθένα

Κάθε φάκελος του `src/lib`:

| Σύστημα | Φάκελοι |
|---|---|
| Λογαριασμός και ασφάλεια | `auth`, `account`, `security`, `verification`, `gdpr`, `legal`, `safety`, `network` |
| Βάση και αρχεία | `supabase`, `files`, `zip`, `download`, `pdf`, `import` |
| Χρέωση | `billing`, `stripe`, `payments`, `affiliate` |
| Μοντέλα | `ai`, `evals` |
| Chat και φωνή | `chat`, `ready`, `memory`, `voice`, `skills`, `helpers`, `learn`, `assistant`, `create-studio` |
| Γραφή | `documents`, `presentations`, `posts`, `research`, `translate`, `contracts`, `notes`, `text` |
| Sites και εφαρμογές | `website-builder`, `websites`, `cinematic`, `publishing`, `seo`, `apps`, `rebuild`, `games`, `coding`, `github` |
| Εικόνα, βίντεο, ήχος | `images`, `video`, `footage`, `editing`, `avatars`, `audio`, `three-d` |
| Αριθμοί | `data-analysis`, `sheets`, `dashboards`, `canvases`, `whiteboard` |
| Επιχείρηση | `business`, `brand`, `finance`, `sales`, `trading`, `insights`, `client-link`, `reports` |
| Δουλειά και χρόνος | `projects`, `flows`, `goals`, `meetings`, `waiting`, `work`, `morning`, `evening`, `week`, `team` |
| Αυτόματα | `automations`, `templates`, `agents`, `jobs`, `integrations`, `mcp`, `api`, `telegram`, `discord`, `iowork`, `pilot` |
| Ό,τι έφτιαξες | `my-stuff`, `origin`, `library`, `search`, `sample-data` |
| Η οθόνη | `ui`, `nav`, `overview`, `onboarding`, `landing`, `transitions`, `pwa`, `i18n`, `ideas` |
| Ειδοποιήσεις | `notifications`, `notify`, `push`, `email`, `support` |
| Διαχείριση και υγεία | `admin`, `flags`, `health`, `errors` |

Οι οθόνες είναι στο `src/components`, με τα ίδια ονόματα. Το κοινό πλαίσιο κάθε εργαλείου είναι το
`src/components/shell/tool-shell.tsx`, και οι κανόνες του στο `docs/TOOL-RULES.md`.

## Τι τρέχει μόνο του

Στο `vercel.json`, με τις ώρες σε UTC. Καμία δεν δέχεται κλήση χωρίς το `CRON_SECRET`.

| Διαδρομή | Πότε | Τι κάνει |
|---|---|---|
| `/api/cron/agent-runs` | κάθε 15 λεπτά | όσοι βοηθοί έχουν ώρα |
| `/api/cron/agent-batches` | κάθε 10 λεπτά | βήματα βοηθών που περιμένουν φθηνότερη απάντηση |
| `/api/cron/automation-flows` | κάθε 15 λεπτά | αυτοματισμοί που ήρθε η ώρα τους |
| `/api/cron/scheduled-runs` | κάθε μέρα στις 9 | οι παλιότεροι, μίας πρότασης |
| `/api/cron/footage` | κάθε 5 λεπτά | τελειώνει βίντεο, ταινίες και παρουσιαστές με κλειστή σελίδα |
| `/api/cron/morning` | κάθε 15 λεπτά | πρωινή και βραδινή ενημέρωση, και η εβδομάδα στο Chat, τη μέρα και την ώρα του καθενός |
| `/api/cron/assistant-reminders` | κάθε λεπτό | υπενθυμίσεις του Βοηθού |
| `/api/cron/lead-reminders` | κάθε 15 λεπτά | επαφές για τηλέφωνο |
| `/api/cron/meeting-action-reminders` | κάθε 15 λεπτά | ό,τι συμφωνήθηκε σε συνάντηση |
| `/api/cron/dashboard-alerts` | κάθε 15 λεπτά | ένας αριθμός πέρασε το όριό του |
| `/api/cron/iowork-schedules` | κάθε 15 λεπτά | προγραμματισμένες δουλειές στον υπολογιστή |
| `/api/cron/voice-live-sweep` | κάθε 5 λεπτά | κλείνει φωνητικές συνομιλίες που έμειναν ανοιχτές |
| `/api/cron/cost-alerts` | κάθε ώρα | κόστος πάνω από το όριο, με email σε σένα |
| `/api/cron/billing-retries` | 7 και 8 | πληρωμές που αρνήθηκε η τράπεζα |
| `/api/cron/monthly-credits` | κάθε μέρα στις 3 | credits του μήνα |
| `/api/cron/reset-credits` | την πρώτη του μήνα | μηδενισμός των δωρεάν |
| `/api/cron/affiliate-payouts` | την πρώτη του μήνα | τι χρωστά το πρόγραμμα συνεργατών |
| `/api/cron/website-storage-cleanup` | κάθε μέρα στις 4 | εικόνες που δεν τις δείχνει πια τίποτα |
| `/api/cron/nav-retention` | κάθε μέρα στις 5 | σβήνει παλιές μετρήσεις χρήσης |
| `/api/cron/execute-deletions` | κάθε μέρα στις 2 | λογαριασμοί που ζήτησαν διαγραφή |
| `/api/weekly-digest` | Δευτέρα στις 8 | η σύνοψη της εβδομάδας, σε όποιον τη θέλει |

## Πώς προσθέτω

**Εργαλείο.** Διακόπτης στο `src/lib/flags/flags.ts` · πλακίδιο στο `src/lib/nav/all-tools.ts` · σελίδα στο
`src/app/dashboard` · οθόνη πάνω στο κοινό πλαίσιο · διαδρομές στο `src/app/api` · γραμμή στο
`src/lib/billing/feature-catalog.ts` · λόγια σε δέκα γλώσσες · άρθρο βοήθειας. Το `npm run gates` λέει τι ξέχασες.

**Πάροχο μοντέλων.** Ένα αρχείο στο `src/lib/ai/providers`, μία γραμμή στο `src/lib/ai/providers/registry.ts`, τιμή στο
`src/lib/billing/model-pricing.ts` από την επίσημη σελίδα του, και η μεταβλητή του στο `src/lib/env-check.ts`.

**Σύνδεση.** Με MCP δεν θέλει κώδικα: ο χρήστης δίνει τη διεύθυνση. Με OAuth: ο πάροχος στο `src/lib/integrations`, με τα
κλειδιά του κρυπτογραφημένα από το `INTEGRATION_ENCRYPTION_KEY`.

**Πίνακα.** Migration στο `supabase/migrations` με row level security και «How to undo», και μετά όσα ζητά το
`docs/MIGRATIONS-HOWTO.md`. Τις τρέχει ο ιδιοκτήτης με το χέρι.

## Πώς τρέχει τοπικά

    npm install
    cp .env.local.example .env.local     # συμπλήρωσε τα πέντε απαραίτητα
    npm run dev

Χωρίς κλειδιά και χωρίς βάση, ολόκληρη η εφαρμογή τρέχει με ψεύτικη βάση μέσα στους ελέγχους:

    node scripts/tests/site-stage.prodtest.mjs     # ένας έλεγχος σε browser
    npm run gates                                  # όλοι οι γρήγοροι
    npm run test:db                                # η βάση, σε αληθινή PostgreSQL
    npm run build:ci                               # το build όπως το κάνει το Vercel

## Κάθε μεταβλητή, χωρίς τιμή

Τι κάνει η καθεμία και τι σωπαίνει χωρίς αυτήν: `src/lib/env-check.ts`. Τι χρεώνει ο κάθε πάροχος και πού βγάζεις το
κλειδί: `docs/api-keys.md`. Τιμές και κλειδιά δεν γράφονται ποτέ σε αρχείο.

- **Απαραίτητες:** `NEXT_PUBLIC_SUPABASE_URL` `NEXT_PUBLIC_SUPABASE_ANON_KEY` `SUPABASE_SERVICE_ROLE_KEY` `ANTHROPIC_API_KEY` `NEXT_PUBLIC_SITE_URL`
- **Χρήματα:** `STRIPE_SECRET_KEY` `STRIPE_WEBHOOK_SECRET` `STRIPE_PRICE_STARTER` `STRIPE_PRICE_GROWTH` `STRIPE_PRICE_PROFESSIONAL` `STRIPE_PRICE_ULTIMATE` `STRIPE_PRICE_STARTER_ANNUAL` `STRIPE_PRICE_GROWTH_ANNUAL` `STRIPE_PRICE_PROFESSIONAL_ANNUAL` `STRIPE_PRICE_ULTIMATE_ANNUAL` `STRIPE_PRICE_TEAM_SEAT` `STRIPE_PRICE_CREDITS_10` `STRIPE_PRICE_CREDITS_25` `STRIPE_PRICE_CREDITS_50` `STRIPE_PRICE_CREDITS_100` `BILLING_RETRIES_LIVE` `USD_TO_EUR_RATE` `CREDIT_MARGIN_MULTIPLIER` `CREDIT_PRICE_EUR` `ENTERPRISE_MIN_PRICE_EUR` `LARGE_ACTION_CONFIRM_THRESHOLD` `RESERVE_BUFFER_PERCENT`
- **Ποιος είσαι εσύ, και τι τρέχει μόνο του:** `ADMIN_EMAILS` `TEST_ACCOUNT_EMAILS` `SUPPORT_EMAIL` `CRON_SECRET` `MAX_FUNCTION_DURATION` `ERROR_TRACKING_ENABLED` `IONEXA_DIAG`
- **Άλλα μοντέλα:** `OPENAI_API_KEY` `OPENAI_BASE_URL` `GOOGLE_API_KEY` `GEMINI_API_KEY` `GROQ_API_KEY` `MISTRAL_API_KEY` `CONTEXT_RELEVANCE`
- **Εικόνα, βίντεο, φωνή:** `BFL_API_KEY` `ELEVENLABS_API_KEY` `ELEVENLABS_BASE_URL` `UNSPLASH_ACCESS_KEY` `UNSPLASH_REQUESTS_PER_GENERATION`
- **Συνδέσεις:** `INTEGRATION_ENCRYPTION_KEY` `GOOGLE_OAUTH_CLIENT_ID` `GOOGLE_OAUTH_CLIENT_SECRET` `SLACK_CLIENT_ID` `SLACK_CLIENT_SECRET` `GITHUB_APP_ID` `GITHUB_APP_CLIENT_ID` `GITHUB_APP_CLIENT_SECRET` `GITHUB_APP_PRIVATE_KEY` `DISCORD_BOT_TOKEN` `DISCORD_CLIENT_ID` `DISCORD_CLIENT_SECRET` `DISCORD_PUBLIC_KEY` `TELEGRAM_BOT_TOKEN`
- **Μηνύματα προς τα έξω:** `RESEND_API_KEY` `RESEND_FROM_EMAIL` `NEXT_PUBLIC_VAPID_PUBLIC_KEY` `VAPID_PRIVATE_KEY` `VAPID_SUBJECT`
- **Δημοσιευμένα sites:** `PUBLISHED_SITE_DOMAIN`
- **Όρια:** `MAX_DAILY_AI_CALLS` `AGENT_MAX_RUNS_PER_HOUR` `AGENT_LIMIT_STARTER` `AGENT_LIMIT_GROWTH` `AGENT_LIMIT_PROFESSIONAL` `AGENT_LIMIT_ULTIMATE` `INTEGRATION_MAX_READS_PER_HOUR` `FILE_MAX_UPLOADS_PER_HOUR` `FILE_MAX_QUESTIONS_PER_HOUR`
- **Δοκιμαστική πρόσβαση:** `BETA_INVITE_CODE` `BETA_FEEDBACK_URL`
- **Ζητιούνται και δεν τις διαβάζει κανένα εργαλείο ακόμα:** `DEEPGRAM_API_KEY` `IDEOGRAM_API_KEY` `RUNWAYML_API_SECRET`
- **Τις βάζει το Vercel ή το build:** `VERCEL` `VERCEL_ENV` `VERCEL_URL` `VERCEL_PROJECT_PRODUCTION_URL` `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA` `NEXT_PUBLIC_BUILD_ID` `NEXT_RUNTIME` `NODE_ENV`
- **Μόνο για τους ελέγχους, ποτέ στο Vercel:** `BFL_TEST_BASE` `GEMINI_TEST_BASE` `OUTBOUND_STUB` `MCP_ALLOW_INSECURE_LOCAL` `MCP_LOCAL_APP`
