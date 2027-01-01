import "server-only";

// What this app needs from the environment, in one place.
//
// The reason it exists: a missing variable does not announce itself. The
// app boots, pages render, and the feature that needed it fails quietly
// per-request — or worse, succeeds with a wrong value. USD_TO_EUR_RATE
// set to 0.80 charged 45 credits where 52 was correct, and every settled
// row still reported a healthy margin, because the margin was measured
// against the same understated euros.
//
// So this reports, once, at startup: what is missing, and what is set to
// something suspicious. It NEVER throws and never fails a build — env
// validation that can break a deploy is worse than the problem it
// solves, and this deliberately runs at runtime only (see instrumentation.ts).

export type EnvRequirement = {
  name: string;
  /** required: the app is meaningfully broken without it. */
  level: "required" | "recommended" | "optional";
  what: string;
  /** What the code falls back to when unset. */
  fallback?: string;
  /** Returns a complaint string when the VALUE looks wrong. */
  suspicious?: (value: string) => string | null;
  /** Never print the value, whatever the complaint says. A malformed
   *  secret is still a secret: the reason is the useful half, and echoing
   *  a key into a log to explain that it is the wrong LENGTH would put it
   *  somewhere it was never meant to be. */
  secret?: boolean;
};

function numberIn(min: number, max: number) {
  return (value: string): string | null => {
    const n = Number(value);
    if (!Number.isFinite(n)) return "not a number";
    if (n < min || n > max) return `outside the sane range ${min}–${max} — the default will be used instead`;
    return null;
  };
}

export const ENV_REQUIREMENTS: EnvRequirement[] = [
  // --- the app does not work at all without these -------------------
  { name: "NEXT_PUBLIC_SUPABASE_URL", level: "required", what: "Supabase project URL (auth + database)" },
  { name: "NEXT_PUBLIC_SUPABASE_ANON_KEY", level: "required", what: "Supabase anon key, used by the browser and middleware" },
  { name: "SUPABASE_SERVICE_ROLE_KEY", level: "required", what: "Service-role key for credits, settlement and admin reads" },
  { name: "ANTHROPIC_API_KEY", level: "required", what: "Every AI feature. Without it they fail per-request, not at boot" },
  { name: "NEXT_PUBLIC_SITE_URL", level: "required", what: "Absolute URLs in emails, OAuth redirects and generated websites" },

  // --- money. Wrong values here lose money silently ------------------
  {
    name: "USD_TO_EUR_RATE",
    level: "recommended",
    what: "USD→EUR for pricing Anthropic's dollar costs in euros",
    fallback: "0.92",
    // Below the floor understates cost and eats margin invisibly.
    suspicious: numberIn(0.85, 1.5),
  },
  {
    name: "CREDIT_MARGIN_MULTIPLIER",
    level: "recommended",
    what: "Target margin on every AI action",
    fallback: "4",
    suspicious: numberIn(4, 10),
  },
  {
    name: "CREDIT_PRICE_EUR",
    level: "recommended",
    what: "List price of one credit",
    fallback: "0.02",
    suspicious: numberIn(0.001, 10),
  },
  {
    // Enterprise is the one plan with no price in code, which used to mean
    // its combined ceiling could not be checked at all — it inherited
    // Ultimate's free-chat allowance against a price nothing knew. This is
    // the contractual floor the gate measures it against; signing a deal
    // below it is what would break the guarantee, not setting this wrong.
    name: "ENTERPRISE_MIN_PRICE_EUR",
    level: "optional",
    what: "Floor price of an Enterprise contract — what its 25% ceiling is measured against",
    fallback: "400",
    suspicious: numberIn(200, 1_000_000),
  },
  {
    name: "STRIPE_SECRET_KEY",
    level: "recommended",
    what: "Checkout and subscriptions",
    fallback:
      "no Checkout session and no billing portal — the product runs as a free tier and nobody can pay. Refused outright rather than half-completed",
    secret: true,
  },
  {
    name: "BILLING_RETRIES_LIVE",
    level: "optional",
    what: "Asking the bank again for a real invoice that was refused (api/cron/billing-retries)",
    fallback:
      "with a live Stripe key nothing is tried again by this app; «on» allows it, and only together with Stripe's own retries turned off",
  },
  {
    name: "STRIPE_WEBHOOK_SECRET",
    level: "recommended",
    what: "Verifying Stripe webhooks. Without it, grants never land",
    fallback:
      "every webhook is rejected unverified, so a customer PAYS and is never upgraded — the worst shape of failure in the product, because Stripe reports success",
    secret: true,
  },

  // --- degrade gracefully, but a user notices ------------------------
  {
    // The one variable whose absence does not degrade but ACTIVELY breaks
    // on smaller plans: the app assumes it may run 800s per invocation, so
    // on a platform that kills at 60–300s a website generation dies mid-
    // work with no catch block — surfacing later as "stale job force-
    // failed" and "interrupted before it finished", which look like model
    // failures and are not. Must equal the platform's REAL function
    // ceiling in seconds (Vercel Hobby/Fluid: 300, Pro/Fluid: 800).
    name: "MAX_FUNCTION_DURATION",
    level: "recommended",
    what: "The platform's real function timeout in seconds — chunking and stale-job detection are calibrated to it",
    fallback: "800 (a Pro/Fluid figure — on a smaller plan, long generations are killed mid-work and force-failed as stale)",
    suspicious: numberIn(10, 3600),
  },
  {
    name: "CRON_SECRET",
    level: "recommended",
    what: "Authenticates scheduled runs. Without it cron endpoints return 503",
    fallback:
      "every cron route refuses to run (503), so credits are never reset, scheduled agent runs never fire and the weekly digest never goes out. It fails CLOSED on purpose: unset used to mean wide open, on the three endpoints that rewrite balances, spend money and email everybody",
    secret: true,
  },
  {
    name: "RESEND_API_KEY",
    level: "recommended",
    what: "All outbound email, including margin and error alerts",
    fallback:
      "nothing is sent and nothing errors: welcome emails, agent results, form-submission notifications, the weekly digest, and the cost and error alerts addressed to the operator all stop silently",
    secret: true,
  },
  {
    // Upgraded from "optional" after production logged 20 refused emails:
    // Resend's shared onboarding@resend.dev sender is TESTING mode, which
    // delivers only to the Resend account owner's own address. Every
    // welcome, new-device and digest email to a real user is refused with
    // "You can only send testing emails to your own address".
    name: "RESEND_FROM_EMAIL",
    level: "recommended",
    what: "Sender address, on a domain verified in Resend — unverified senders deliver only to the account owner",
    fallback: "Ionexa AI <onboarding@resend.dev> (testing mode: real users receive nothing)",
    suspicious: (value) =>
      /@resend\.dev>?\s*$/i.test(value)
        ? "resend.dev is Resend's testing sender — emails to anyone but the account owner are refused"
        : null,
  },
  {
    // A VAPID pair is what makes push possible AT ALL, and its absence is
    // completely silent by design: lib/push/web-push.ts logs once and every
    // send becomes a no-op. That is right for a deployment that does not
    // want push, and indistinguishable from a broken one for a deployment
    // that does — which is exactly what an env check is for.
    name: "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
    level: "recommended",
    what: "Web Push. The BROWSER needs this one to create a subscription at all",
    fallback: "the settings panel says 'not configured' and no notification is ever sent",
    suspicious: (value) =>
      // An uncompressed P-256 point is 65 bytes, which is 87 base64url
      // characters. A pasted private key or a truncated copy is the
      // failure this catches, and it fails at subscribe() time in the
      // browser with an opaque InvalidCharacterError.
      value.trim().length !== 87
        ? `expected 87 base64url characters (a 65-byte P-256 public key), got ${value.trim().length}`
        : null,
  },
  {
    name: "VAPID_PRIVATE_KEY",
    level: "recommended",
    what: "Web Push, server side. Signs the JWT every push service demands",
    fallback: "sends are skipped as 'unconfigured' — agent results and reminders never reach a phone",
    secret: true,
  },
  {
    name: "VAPID_SUBJECT",
    level: "optional",
    what: "The mailto: or https: URL identifying the sender in push JWTs",
    fallback: "mailto: built from RESEND_FROM_EMAIL, or support@ionexa.ai",
  },
  {
    // Set automatically by Vercel for Next.js projects; listed so the
    // fallback is documented rather than discovered.
    name: "NEXT_PUBLIC_BUILD_ID",
    level: "optional",
    what: "Stamps the service-worker registration URL so a deploy reaches the worker",
    fallback: "NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA, then \"dev\" — on a host that sets neither, the offline page cache is not purged on deploy",
  },
  {
    // V4 #18. OPTIONAL and cleanly absent: without it telegramConfigured()
    // is false, the Settings panel says so instead of offering a field
    // that cannot work, loadNotifyContext never marks Telegram available,
    // and resolveChannels drops it however the user's preference reads.
    // Nothing half-works — the failure mode this avoids is a user who
    // connects a chat id, sees "connected", and never receives anything.
    //
    // Discord needs NO server-side key at all: the credential is the
    // webhook URL, which each user supplies and which is stored encrypted
    // per user.
    name: "TELEGRAM_BOT_TOKEN",
    level: "optional",
    what: "Sends notifications to Telegram. Without it the Telegram channel is disabled and says so",
    fallback: "Telegram is offered nowhere in Settings; every other channel is unaffected",
  },
  // Annual billing. OPTIONAL, and the fallback is the whole design: with
  // any of the four missing, annualBillingAvailable() is false, /pricing
  // renders no Monthly/Annual toggle, ?billing=annual does nothing, and
  // the product sells exactly as it did before annual existed. Nothing
  // breaks and nothing half-works — the failure mode of a partially
  // configured toggle would be a buy button that 500s on a price id
  // that does not exist.
  { name: "STRIPE_PRICE_STARTER_ANNUAL", level: "optional", what: "Starter billed yearly (€200 — ten months)", fallback: "annual billing is not offered at all" },
  { name: "STRIPE_PRICE_GROWTH_ANNUAL", level: "optional", what: "Growth billed yearly (€500 — ten months)", fallback: "annual billing is not offered at all" },
  { name: "STRIPE_PRICE_PROFESSIONAL_ANNUAL", level: "optional", what: "Professional billed yearly (€1,000 — ten months)", fallback: "annual billing is not offered at all" },
  { name: "STRIPE_PRICE_ULTIMATE_ANNUAL", level: "optional", what: "Ultimate billed yearly (€2,000 — ten months)", fallback: "annual billing is not offered at all" },
  {
    // V4 #2 (voice). OPTIONAL and cleanly absent: transcribeAvailable() is
    // false, the microphone button renders nothing at all rather than a
    // control that fails on press, and /api/voice/transcribe answers with
    // "OPENAI_API_KEY is not set on this deployment". Listed here because
    // the ABSENCE is otherwise invisible to the owner: a deployment with
    // no key looks identical to one where the feature was never built.
    name: "OPENAI_API_KEY",
    level: "optional",
    what: "Speech-to-text (Whisper). Voice INPUT everywhere: chat, module forms, the agent builder",
    fallback: "the microphone button is not rendered; every text path is unaffected",
    secret: true,
  },
  // THE TWO FAILOVER PROVIDERS, WHICH THIS LIST DID NOT KNOW ABOUT.
  //
  // lib/ai/providers/registry.ts reads GOOGLE_API_KEY and GROQ_API_KEY by
  // name and computes, for each, `disabledReason: "<VAR> is not set"`.
  // That reason went to the failover chain, which used it to pick the
  // next provider and said nothing to anybody. Neither variable was in
  // this array, so the boot check never mentioned them either — two
  // providers wired into the reliability path and invisible from both
  // ends. scripts/tests/capability-visibility.test.mjs is what found it:
  // it cross-checks PROVIDER_KEY_ENV_VARS against this list.
  //
  // OPTIONAL is the honest level. Nothing breaks without them: the chain
  // is one provider shorter. What is lost is the thing failover exists
  // for — when Anthropic is unreachable, an AI call fails instead of
  // being served by somebody else — and losing that silently is exactly
  // the shape being fixed.
  {
    name: "GOOGLE_API_KEY",
    level: "optional",
    what: "Gemini as a FAILOVER provider for AI calls (lib/ai/providers/registry.ts), and the Image tool's pictures (lib/images/gemini-image.ts, behind the switch image-studio)",
    fallback: "the provider is skipped; if Anthropic is unreachable the call fails rather than failing over. The Image tool says it is not set up yet and charges nothing",
    secret: true,
  },
  {
    name: "GROQ_API_KEY",
    level: "optional",
    what: "Groq as a FAILOVER provider for AI calls (lib/ai/providers/registry.ts)",
    fallback: "the provider is skipped; if Anthropic is unreachable the call fails rather than failing over",
    secret: true,
  },
  // THE ONLY EU-RESIDENT PROVIDER (agent/mistral, 2026-11-07). Without
  // this key, «Μόνο Ευρώπη» (user_credits.eu_only_ai, dashboard/settings)
  // is a setting an account can turn on that then refuses every AI call
  // it makes — there is no other EU provider in the catalog to route to
  // (lib/ai/providers/eu-only.ts). Listed here for the same reason
  // GOOGLE_API_KEY and GROQ_API_KEY are above it: a provider the registry
  // reads but this list does not know about is invisible to the owner.
  {
    name: "MISTRAL_API_KEY",
    level: "optional",
    what: "Mistral AI, the only EU-resident provider in the chain (lib/ai/providers/registry.ts) — what «Μόνο Ευρώπη» accounts route to",
    fallback: "the provider is skipped. For an account with «Μόνο Ευρώπη» on, every AI call is refused (eu_only_blocked) rather than routed outside the EU; other accounts are unaffected",
    secret: true,
  },
  // THE KEYS NOTHING READS YET (src/lib/ai/providers/key-inventory.ts).
  // Listed so the screen says so instead of a set key looking like a
  // working feature: the only reader is the key check itself.
  {
    name: "GEMINI_API_KEY",
    level: "optional",
    what: "Accepted in place of GOOGLE_API_KEY by the key check, scripts/cinematic-media.mjs and the Image tool (lib/images/gemini-image.ts); the failover chain reads GOOGLE_API_KEY only",
    fallback: "nothing changes; set GOOGLE_API_KEY for Gemini failover. The Image tool reads either name",
    secret: true,
  },
  {
    name: "DEEPGRAM_API_KEY",
    level: "optional",
    what: "Deepgram transcription — NO FEATURE READS THIS YET; only the key check on this page",
    fallback: "nothing changes: transcription uses OPENAI_API_KEY (Whisper)",
    secret: true,
  },
  {
    name: "BFL_API_KEY",
    level: "optional",
    what: "Black Forest Labs (FLUX 3) pictures: the Image tool on the approved screen (image-stage), drafts and changes, and everything when there is no Google key; the drafts and the clips of Video and Films (video-stage, film-stage)",
    fallback: "the Image tool uses Google alone (GEMINI_API_KEY or GOOGLE_API_KEY); with neither it makes designs and no photos",
    secret: true,
  },
  {
    name: "IDEOGRAM_API_KEY",
    level: "optional",
    what: "Ideogram images with text — NO FEATURE READS THIS YET, and the provider has no free call to test it",
    fallback: "nothing changes: the Image tool uses Gemini (GEMINI_API_KEY or GOOGLE_API_KEY)",
    secret: true,
  },
  {
    name: "RUNWAYML_API_SECRET",
    level: "optional",
    what: "Runway video — NOT TO BE WIRED (owner, 2026-10-03: video through Gemini only); only the key check reads it",
    fallback: "nothing changes",
    secret: true,
  },
  {
    name: "ELEVENLABS_API_KEY",
    level: "optional",
    what: "Text-to-speech. Voice OUTPUT: reading an agent run or a chat reply aloud, and the hands-free loop",
    fallback: "the speaker button is not rendered, and the hands-free conversation cannot be started",
    secret: true,
  },
  {
    // NOT "extra admins with a hardcoded fallback", which is what this row
    // said until 2026-10-08: the owner's address left the code on
    // 2026-10-04 (src/lib/auth/admin-emails.ts), and since then an unset
    // variable means NO admin and no owner alert at all. The row is read by
    // /dashboard/system-health, so it said the opposite of the truth to the
    // one person who can fix it.
    name: "ADMIN_EMAILS",
    level: "recommended",
    what: "Who the owner is, comma-separated: the admin pages, and where error, cost, margin and failed sign-in alerts are emailed",
    fallback: "nobody is an admin: the admin pages answer 404, and no alert is sent to anyone",
  },
  {
    // The address /contact offers when the mailer is not configured.
    //
    // OPTIONAL, AND DELIBERATELY NOT DEFAULTED TO ADMIN_EMAILS[0]. That
    // value is the owner's personal mailbox, and /contact is linked from
    // the landing footer — defaulting would publish it to every scraper
    // that reads the page, as a side effect of a variable nobody set.
    name: "SUPPORT_EMAIL",
    level: "optional",
    what: "The address shown on /contact when the contact form cannot send",
    fallback: "no address is shown; the page points at the help centre instead",
  },
  {
    name: "UNSPLASH_ACCESS_KEY",
    level: "optional",
    what: "Real photos in generated websites",
    fallback: "photo placeholders are REMOVED and the site SAYS SO — a generation note tells the owner how many pictures were asked for and that the photo library is not set up, rather than handing them a site that is quietly short of images",
  },
  {
    // Raising this on the free Demo tier does not buy more photos: it
    // spends the hour's 50 requests on one generation and 403s the next
    // three.
    name: "UNSPLASH_REQUESTS_PER_GENERATION",
    level: "optional",
    what: "Unsplash searches one website generation may spend — raise only with a production Unsplash app (5000/hour)",
    fallback: "12 (sized for the free Demo tier's 50/hour)",
    suspicious: numberIn(1, 500),
  },
  { name: "LARGE_ACTION_CONFIRM_THRESHOLD", level: "optional", what: "Credits above which an action asks for confirmation", fallback: "50" },
  { name: "RESERVE_BUFFER_PERCENT", level: "optional", what: "Headroom added to a reservation", fallback: "10" },
  // Autonomous Agents fair use. Optional, because every one of them has a
  // real default from plans.ts — but listed so the owner can SEE, on the
  // system-health page, which of them are being overridden. A limit that
  // silently differs from the pricing page is the kind of thing nobody
  // finds until a customer asks why they cannot add an agent.
  {
    name: "AGENT_LIMIT_STARTER",
    level: "optional",
    what: "Agents a Starter account may own",
    fallback: "2",
    suspicious: numberIn(0, 1000),
  },
  {
    name: "AGENT_LIMIT_GROWTH",
    level: "optional",
    what: "Agents a Growth account may own",
    fallback: "5",
    suspicious: numberIn(0, 1000),
  },
  {
    name: "AGENT_LIMIT_PROFESSIONAL",
    level: "optional",
    what: "Agents a Professional account may own",
    fallback: "15",
    suspicious: numberIn(0, 1000),
  },
  {
    name: "AGENT_LIMIT_ULTIMATE",
    level: "optional",
    what: "Agents an Ultimate account may own",
    fallback: "50",
    suspicious: numberIn(0, 1000),
  },
  // Integrations (V3 Task 3). All "optional": the feature is off unless
  // they are set, and a deployment that never wanted Gmail/Slack must not
  // be told it is misconfigured. INTEGRATION_ENCRYPTION_KEY is listed
  // first because without it the connect route refuses to run at all —
  // which is the correct behaviour, and worth being able to SEE on the
  // system-health page rather than discovering from a 503.
  {
    name: "INTEGRATION_ENCRYPTION_KEY",
    level: "optional",
    what:
      "Encrypts stored third-party OAuth tokens and Telegram/Discord delivery credentials. " +
      "Without it, integrations and those two channels refuse to connect",
    fallback: "integrations and Telegram/Discord delivery disabled",
    secret: true,
    // A key of the wrong LENGTH is rejected at every save with "secure
    // storage is not configured on the server" — which reads as "not set"
    // and sends whoever set it looking in the wrong place. The same
    // parser lib/integrations/crypto.ts uses, restated as a shape check
    // so the health page can say "set, but wrong" instead of nothing.
    suspicious: (value) => {
      const hex = /^[0-9a-fA-F]{64}$/.test(value);
      const b64 = /^[A-Za-z0-9+/]{43}=$/.test(value);
      const b64url = /^[A-Za-z0-9_-]{43}$/.test(value);
      return hex || b64 || b64url
        ? null
        : "not a 32-byte key — must be 64 hex characters or 32 bytes of base64 (openssl rand -hex 32). Integrations and Telegram/Discord delivery will refuse to connect";
    },
  },
  {
    name: "GOOGLE_OAUTH_CLIENT_ID",
    level: "optional",
    what: "Gmail and Google Drive integrations",
    fallback: "those providers are hidden",
  },
  {
    name: "GOOGLE_OAUTH_CLIENT_SECRET",
    level: "optional",
    what: "Gmail and Google Drive token exchange",
    fallback: "those providers are hidden",
  },
  {
    name: "SLACK_CLIENT_ID",
    level: "optional",
    what: "Slack integration and Slack agent delivery",
    fallback: "Slack is hidden",
  },
  {
    name: "SLACK_CLIENT_SECRET",
    level: "optional",
    what: "Slack token exchange",
    fallback: "Slack is hidden",
  },
  {
    name: "INTEGRATION_MAX_READS_PER_HOUR",
    level: "optional",
    what: "Reads of connected accounts one user can cause per hour",
    fallback: "60",
    suspicious: numberIn(1, 1000),
  },
  {
    name: "AGENT_MAX_RUNS_PER_HOUR",
    level: "optional",
    what: "Agent executions one account can cause per hour",
    fallback: "20",
    suspicious: numberIn(1, 500),
  },
];

export type EnvReport = {
  missingRequired: string[];
  missingRecommended: string[];
  suspicious: { name: string; value: string; reason: string }[];
};

/** Pure, so it can be tested against hand-written environments. */
export function checkEnv(env: Record<string, string | undefined>): EnvReport {
  const report: EnvReport = { missingRequired: [], missingRecommended: [], suspicious: [] };
  for (const req of ENV_REQUIREMENTS) {
    const raw = env[req.name];
    if (raw === undefined || raw.trim() === "") {
      if (req.level === "required") report.missingRequired.push(req.name);
      else if (req.level === "recommended") report.missingRecommended.push(req.name);
      continue;
    }
    const reason = req.suspicious?.(raw.trim());
    // The VALUE is never echoed for anything that could be a secret —
    // only for the small set of numeric knobs, where the value is the
    // whole point of the warning. `secret: true` requirements carry an
    // empty value here, so a caller that renders the report without
    // consulting formatEnvReport still cannot leak one.
    if (reason) report.suspicious.push({ name: req.name, value: req.secret ? "" : raw.trim(), reason });
  }
  return report;
}

export function formatEnvReport(report: EnvReport): string[] {
  const lines: string[] = [];
  for (const name of report.missingRequired) {
    const req = ENV_REQUIREMENTS.find((r) => r.name === name)!;
    lines.push(`[env] MISSING REQUIRED ${name} — ${req.what}`);
  }
  for (const name of report.missingRecommended) {
    const req = ENV_REQUIREMENTS.find((r) => r.name === name)!;
    lines.push(
      `[env] missing ${name} — ${req.what}${req.fallback ? ` (falling back to ${req.fallback})` : ""}`
    );
  }
  for (const s of report.suspicious) {
    const req = ENV_REQUIREMENTS.find((r) => r.name === s.name);
    // The value is printed only for the numeric knobs, where the value IS
    // the warning ("0.80 is below the floor"). Anything marked secret
    // reports the complaint alone.
    lines.push(
      req?.secret
        ? `[env] SUSPICIOUS ${s.name} — ${s.reason}`
        : `[env] SUSPICIOUS ${s.name}="${s.value}" — ${s.reason}`
    );
  }
  return lines;
}

let reported = false;

/**
 * Logs the report once per process. Safe to call from anywhere; does
 * nothing after the first call.
 */
export function reportEnvOnce(env: Record<string, string | undefined> = process.env): EnvReport {
  const report = checkEnv(env);
  if (reported) return report;
  reported = true;
  const lines = formatEnvReport(report);
  if (lines.length === 0) {
    // eslint-disable-next-line no-console
    console.log("[env] all required and recommended variables are set");
    return report;
  }
  for (const line of lines) {
    // eslint-disable-next-line no-console
    if (line.includes("MISSING REQUIRED") || line.includes("SUSPICIOUS")) console.error(line);
    // eslint-disable-next-line no-console
    else console.warn(line);
  }
  return report;
}

// =====================================================================
// THE PROBLEMS NO SINGLE VARIABLE HAS
// =====================================================================
//
// Everything above is a question about ONE variable: is it set, and does
// its value look sane. The worst configuration failures in this product
// are not of that shape. They are PAIRS, where each half is individually
// present and reasonable and the combination is broken — and a screen
// built from a per-variable list shows two green rows and no problem.
//
// The one that made this necessary: RESEND_API_KEY set, RESEND_FROM_EMAIL
// unset. Both rows read as fine (the second has a documented fallback).
// The fallback is Resend's shared test address, which delivers ONLY to
// the Resend account owner. So the operator's own mail arrives, every
// customer's is refused one API call at a time, and the deployment looks
// configured from the only seat that would have noticed.
//
// NOT A THROW AND NOT A BUILD FAILURE, for the same reason as everything
// else in this file: environment validation that can break a deploy is
// worse than the problem it solves. These are rendered, red, on
// /dashboard/system-health.

export type EnvWarning = {
  /** Stable id, so a screen can key on it without matching prose. */
  key: string;
  /** critical: something the product does today is silently not working. */
  severity: "critical" | "warning";
  title: string;
  detail: string;
  /** The variables involved, so the reader knows what to go and set. */
  variables: string[];
};

/** Set, and not just whitespace. */
function has(env: NodeJS.ProcessEnv, name: string): boolean {
  return typeof env[name] === "string" && (env[name] as string).trim().length > 0;
}

/** One of a pair without the other. */
function halfPair(env: NodeJS.ProcessEnv, a: string, b: string): boolean {
  return has(env, a) !== has(env, b);
}

export function environmentWarnings(env: NodeJS.ProcessEnv = process.env): EnvWarning[] {
  const out: EnvWarning[] = [];

  // A VALUE THAT WAS REFUSED IS NOT A VALUE THAT WAS APPLIED, and until
  // 2026-09-23 the only place that said so was a server log.
  //
  // THE INCIDENT. CREDIT_MARGIN_MULTIPLIER read "2" on the hosting
  // dashboard for months. The parser rejects anything outside 4-10 and
  // uses the default instead, writing one warning per process to stderr
  // — so the margin in force was never 2, and nobody could know that
  // from any screen. The owner planned a pricing change around a number
  // the code had been ignoring since the day it was set.
  //
  // It is the same shape as the pairs below and worse in one way: a half
  // pair is two rows that each look fine, and this is ONE row that looks
  // fine while the value beside it is inert. `checkEnv` already computes
  // it; it simply had no way onto a page.
  //
  // CRITICAL, not a warning: every one of these variables decides what a
  // customer is charged or how long a function may run, and being wrong
  // about them is expensive in a direction nobody notices.
  for (const bad of checkEnv(env).suspicious) {
    out.push({
      key: `refused_value_${bad.name.toLowerCase()}`,
      severity: "critical",
      title: `${bad.name} is set to a value the code refuses`,
      detail:
        `${bad.reason} The value on the hosting dashboard is NOT the value in force — ` +
        `the default is being used instead, and the only other place that says so is a ` +
        `server log written once per process. Set it to something inside the allowed ` +
        `range, or accept the default deliberately by clearing the variable.`,
      variables: [bad.name],
    });
  }

  // THE WORST DEFAULT IN THE PRODUCT.
  if (has(env, "RESEND_API_KEY")) {
    const from = (env.RESEND_FROM_EMAIL ?? "").trim();
    if (!from || /@resend\.dev>?$/.test(from)) {
      out.push({
        key: "email_test_sender",
        severity: "critical",
        title: "Email reaches nobody but you",
        detail:
          "RESEND_API_KEY is set and RESEND_FROM_EMAIL is not, so mail is sent from Resend's shared test address. Resend delivers that only to the Resend account owner and refuses every other recipient. Welcome emails, agent results, team invites and password-adjacent mail are all accepted by the API and reach no customer. Verify a domain in Resend, then set RESEND_FROM_EMAIL to an address on it.",
        variables: ["RESEND_FROM_EMAIL", "RESEND_API_KEY"],
      });
    }
  }

  // EITHER HALF ALONE IS A CHECKOUT THAT TAKES MONEY AND GRANTS NOTHING.
  if (halfPair(env, "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET")) {
    out.push({
      key: "stripe_half_configured",
      severity: "critical",
      title: "Stripe is half configured",
      detail: has(env, "STRIPE_SECRET_KEY")
        ? "Checkout can take a payment and the webhook that grants the plan is unverifiable, so every webhook is rejected: the customer pays, Stripe reports success, and nothing is granted."
        : "The webhook secret is set but there is no secret key, so no Checkout session can be created at all.",
      variables: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"],
    });
  }

  // A KEY PAIR IS NOT A PAIR WITH ONE HALF.
  if (halfPair(env, "NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY")) {
    out.push({
      key: "vapid_half_configured",
      severity: "warning",
      title: "Web Push has one half of its key pair",
      detail:
        "Both halves are required: the browser needs the public key to create a subscription at all, and the server needs the private key to sign the JWT every push service demands. With one, nothing is ever delivered.",
      variables: ["NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"],
    });
  }

  for (const [a, b, what] of [
    ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "Gmail and Google Drive"],
    ["SLACK_CLIENT_ID", "SLACK_CLIENT_SECRET", "Slack"],
  ] as const) {
    if (halfPair(env, a, b)) {
      out.push({
        key: `oauth_half_${a.toLowerCase()}`,
        severity: "warning",
        title: `${what} has one half of its OAuth credentials`,
        detail: `The provider stays hidden from the integrations list until both are set, so this reads as "not built" rather than "not configured".`,
        variables: [a, b],
      });
    }
  }

  // A PROVIDER OFFERED THAT CANNOT STORE ITS OWN TOKEN.
  const anyOauth =
    has(env, "GOOGLE_OAUTH_CLIENT_ID") || has(env, "SLACK_CLIENT_ID") || has(env, "TELEGRAM_BOT_TOKEN");
  if (anyOauth && !has(env, "INTEGRATION_ENCRYPTION_KEY")) {
    out.push({
      key: "integrations_without_encryption_key",
      severity: "warning",
      title: "An integration is configured with nowhere safe to put its token",
      detail:
        "INTEGRATION_ENCRYPTION_KEY encrypts every stored third-party token. Without it the connect flow refuses rather than storing one in the clear — which is the right refusal, and it makes the provider look broken. Generate one with: openssl rand -hex 32",
      variables: ["INTEGRATION_ENCRYPTION_KEY"],
    });
  }

  // FAILOVER TURNED ON WITH NOBODY TO FAIL OVER TO.
  if (
    (env.AI_FAILOVER_ENABLED ?? "").trim().toLowerCase() === "true" &&
    !has(env, "GOOGLE_API_KEY") &&
    !has(env, "GROQ_API_KEY") &&
    !has(env, "OPENAI_API_KEY")
  ) {
    out.push({
      key: "failover_without_a_second_provider",
      severity: "warning",
      title: "Failover is on and there is only one provider",
      detail:
        "AI_FAILOVER_ENABLED is true but no key is set for any provider other than Anthropic, so the chain is one long. An Anthropic incident stops every AI feature rather than degrading it.",
      variables: ["GOOGLE_API_KEY", "GROQ_API_KEY", "OPENAI_API_KEY"],
    });
  }

  return out;
}
