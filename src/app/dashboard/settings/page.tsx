import { Suspense } from "react";
import Link from "next/link";
import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Settings as SettingsIcon } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/dashboard/page-header";
import { CheckoutNotice } from "@/components/billing/checkout-notice";
import { PasswordChangeForm } from "@/components/settings/password-change-form";
import { SecondStep } from "@/components/settings/second-step";
import { secondFactor } from "@/lib/auth/second-step";
import { ChatMemorySettings } from "@/components/settings/chat-memory-settings";
import { EuOnlySettings } from "@/components/settings/eu-only-settings";
import { AccessibilitySettings } from "@/components/settings/accessibility-settings";
import { LanguageSettings } from "@/components/settings/language-settings";
import { SampleDataSettings } from "@/components/settings/sample-data-settings";
import { findSampleImport } from "@/lib/sample-data/apply";
import { LoginActivity, type KnownDevice } from "@/components/settings/login-activity";
import { ExportDataButton } from "@/components/settings/export-data-button";
import { isFeatureOn } from "@/lib/flags/flags";
import { MorningSettings } from "@/components/settings/morning-settings";
import { EveningSettings } from "@/components/settings/evening-settings";
import { WeekSettings } from "@/components/settings/week-settings";
import { getSiteUrl } from "@/lib/site-url";
import { ApiKeys } from "@/components/settings/api-keys";
import { mayHaveKeys } from "@/lib/api/keys-store";
import { WaitingNumber } from "@/components/waiting/waiting-number";
import { DangerZone } from "@/components/settings/danger-zone";
import { PaymentProblem } from "@/components/billing/payment-problem";
import { BillingSummary } from "@/components/settings/billing-summary";
import { BuyCredits } from "@/components/settings/buy-credits";
import { OverageSettings } from "@/components/settings/overage-settings";
import { AddonsSettings } from "@/components/settings/addons-settings";
import { CreditHistory, type CreditTransaction } from "@/components/settings/credit-history";
import { AiUsageSettings } from "@/components/settings/ai-usage-settings";
import { VoiceSettings } from "@/components/settings/voice-settings";
import { Reveal } from "@/components/ui/reveal";
import { MarginReport } from "@/components/settings/margin-report";
import { AiPersonaSettings } from "@/components/settings/ai-persona-settings";
import { DisplayNameSettings } from "@/components/settings/display-name-settings";
import { EmailNotificationSettings } from "@/components/settings/email-notification-settings";
import { PushNotificationSettings } from "@/components/settings/push-notification-settings";
import { InstallSection } from "@/components/pwa/install-section";
import { NotificationSettings } from "@/components/settings/notification-settings";
import { AchievementsSection } from "@/components/settings/achievements-section";
import { loadUnlockedAchievements } from "@/lib/achievements";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { isBetaTester, getBetaDaysRemaining } from "@/lib/beta";
import { resolveEffectivePlanSlug } from "@/lib/billing/credits";
import { loadSubscriptionState } from "@/lib/billing/subscription-state";
import { CLASSIFIER_MODULES } from "@/lib/classifier-modules";
import { BUILD_MODULES } from "@/lib/build-modules";
import { LEGAL_AND_SUPPORT_LINKS } from "@/lib/footer-links";
import { getPlan } from "@/lib/billing/plans";
import { BUSINESS_ICON, SKILLS_ICON } from "@/lib/module-icons";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("sidebar.items.settings");
}

export default async function SettingsPage() {
  const t = await getTranslations("settings");
  const tSide = await getTranslations("sidebar"), tShell = await getTranslations("dashboard.toolShell");
  // Module names are keys on the config; this resolves them in the
  // request's locale, the same way the sidebar does.
  const tKey = await getTranslations();
  const tBilling = await getTranslations("settings.billing");
  const tAddons = await getTranslations("settings.addons");
  const tOverage = await getTranslations("settings.overage");
  // The jump-to-section nav below named three of its four links in
  // hardcoded English while the fourth was already translated — the four
  // chips sat side by side, three in English and one in Greek. Every key
  // already existed; nothing was reaching them.
  const tAchievements = await getTranslations("achievements");
  const tVoice = await getTranslations("voice");
  const supabase = await createClient();

  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const isAdmin = isAdminEmail(user.email);
  // Whether the sample account is loaded — the Sample data card below
  // shows the button that applies. One indexed read on user_imports.
  const sampleLoaded = Boolean(await findSampleImport(supabase, user.id));
  // Mutually exclusive with isAdmin by construction — an admin account is
  // never also flagged is_beta_tester (see lib/beta.ts), but this makes
  // that guarantee explicit here too rather than relying on the flag
  // alone, since this is exactly the display logic the "don't touch admin
  // access" instruction is protecting.
  //
  // betaDaysRemaining is only computed for accounts that were ever granted
  // beta access — null means "never a beta tester" (most accounts), so the
  // badge doesn't show at all. Once the 30-day window closes this goes
  // negative/zero, at which point isBeta below is false and `tier` (via
  // resolveEffectivePlanSlug) has already collapsed back to "free" — the
  // badge simply stops appearing rather than showing a stale "0 days left".
  // ------------------------------------------------------------------
  // ONE WAVE. Settings reads eleven independent things, and it used to
  // await them one line at a time — the beta window, then the plan, then
  // the achievements, then Stripe, then email preferences, then the
  // balance, then the ledger, then the free actions, then the chat-memory
  // count, then the devices. Measured against a database with a 25ms round
  // trip, that queue was the longest serial chain in the app: nine deep,
  // and Settings had the worst time-to-first-byte of any route because of
  // it. None of the eleven needs any of the others.
  //
  // Only the bypass ledger below stays behind, because whether to read it
  // at all depends on the beta window this wave resolves.
  // ------------------------------------------------------------------
  const usageModules = [...CLASSIFIER_MODULES, ...BUILD_MODULES];
  const [
    betaDaysRemaining,
    tier,
    unlockedAchievements,
    subscriptionState,
    { data: emailPrefs },
    { data: creditsRow },
    { data: transactions },
    { data: freeAiActions },
    { count: chatMemoryCount },
    { data: knownDevices },
    { data: usedTransactions },
    moduleUsage,
  ] = await Promise.all([
    !isAdmin && isBetaTester(user) ? getBetaDaysRemaining(user.id) : Promise.resolve(null),
    isAdmin ? Promise.resolve("enterprise" as const) : resolveEffectivePlanSlug(user),
    loadUnlockedAchievements(supabase, user.id),
    // Live from Stripe — cancel_at_period_end is not mirrored locally, so a
    // cancellation made from Stripe's own portal shows here too.
    loadSubscriptionState(user),
    // No row until the user actually toggles something (see the panel's
    // upsert) — an empty object means "all defaults on", the same thing
    // lib/email/email-gate.ts concludes server-side for a missing row.
    supabase.from("user_email_preferences").select("*").eq("user_id", user.id).maybeSingle(),
    // The balance is what the running "balance after" column is derived
    // from, walking backwards through the charges below. Nothing stores a
    // per-row balance, and reconstructing it is exact as long as it only
    // walks rows that actually moved the balance.
    supabase
      .from("user_credits")
      .select("credits_remaining, purchased_credits, eu_only_ai")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("credit_transactions")
      .select("id, amount, action_type, description, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20),
    // AI actions that cost this account NOTHING — an admin/beta bypass, or
    // a free chat message. settle_reservation only writes a
    // credit_transactions row when it actually charges, which is right for
    // a ledger of balance movements and is exactly why this panel read "No
    // credit activity yet" on an account whose ai_cost_log was full: every
    // row was a zero charge. Only credits_charged = 0 is taken from here;
    // rows that DID charge already have a credit_transactions row above,
    // and reading both would show every charge twice.
    //
    // THE SERVER'S READ: the account cannot read ai_cost_log itself
    // (20261012000000_cost_log_server_reads.sql). Its own rows only.
    createAdminClient()
      .from("ai_cost_log")
      .select("id, feature, created_at, metadata")
      .eq("user_id", user.id)
      .eq("credits_charged", 0)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase.from("chat_memory").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    supabase
      .from("known_devices")
      .select("id, user_agent, ip_address, last_seen")
      .eq("user_id", user.id)
      .order("last_seen", { ascending: false }),
    // AI Usage — credits spent lifetime (soft-capped at 5000 rows; a simple
    // sum, not a running ledger balance, good enough for a usage summary)…
    supabase
      .from("credit_transactions")
      .select("amount")
      .eq("user_id", user.id)
      .lt("amount", 0)
      .limit(5000),
    // …plus a per-module entry count across every module with a
    // ModuleConfig (same 23-table union the AI Memory page searches — see
    // dashboard/memory/page.tsx).
    Promise.all(
      usageModules.map(async (module) => {
        const { count } = await supabase
          .from(module.table)
          .select("id", { count: "exact", head: true });
        return { titleKey: module.titleKey, count: count ?? 0 };
      })
    ),
  ]);

  const isBeta = !isAdmin && betaDaysRemaining !== null && betaDaysRemaining > 0;
  const seatCount = (user.user_metadata?.seat_count as number | undefined) ?? 0;
  const hasSubscription = Boolean(user.user_metadata?.stripe_customer_id);
  const hasCustomAiPersona = getPlan(tier)?.capabilities.customAiPersona ?? false;
  const aiPersonaName = (user.user_metadata?.ai_persona_name as string | undefined) ?? "";

  const chatMemoryEnabled = user.user_metadata?.chat_memory_enabled !== false;
  const totalCreditsUsed = (usedTransactions ?? []).reduce(
    (sum, tx) => sum + Math.abs(tx.amount),
    0
  );

  // "0 credits used" on an account that has spent real money.
  //
  // credit_transactions only has rows for credits actually CHARGED, and a
  // bypass account (admin, beta tester) is charged nothing by design. So
  // the tile read 0 while the margin report on the same page showed €2.90
  // of real Anthropic spend — two numbers about the same activity that
  // could not both be right, on the one screen where the owner looks to
  // understand their own costs.
  //
  // settleReservation already records what the charge WOULD have been
  // (metadata.wouldHaveChargedCredits, written precisely so a bypass row
  // is not indistinguishable from broken billing). Nothing ever read it.
  let wouldHaveUsedCredits: number | null = null;
  if (isAdmin || isBeta) {
    const { data: bypassRows } = await createAdminClient()
      .from("ai_cost_log")
      .select("metadata")
      .eq("user_id", user.id)
      .limit(5000);
    wouldHaveUsedCredits = (bypassRows ?? []).reduce((sum, row) => {
      const value = (row.metadata as { wouldHaveChargedCredits?: unknown } | null)
        ?.wouldHaveChargedCredits;
      return sum + (typeof value === "number" && Number.isFinite(value) ? value : 0);
    }, 0);
  }
  const totalEntries = moduleUsage.reduce((sum, m) => sum + m.count, 0);
  const mostActiveModule = moduleUsage.reduce<(typeof moduleUsage)[number] | null>(
    (max, m) => (m.count > (max?.count ?? -1) ? m : max),
    null
  );

  return (
    <div className="min-h-full">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
        <PageHeader helpKey="help.settings" helpArticle="export-data" icon={SettingsIcon} title={t("title")} />

        {/* Every label here is the SAME key as the section heading it jumps
            to, not a second copy of the word. Three of the four used to be
            English literals sitting directly above their own translated
            headings, so a Greek reader got "Accessibility" as the link and
            "Προσβασιμότητα" as the destination. */}
        <nav aria-label={t("jumpToSection")} className="mb-6 flex flex-wrap gap-2 text-xs">
          {[
            { href: "#language", label: t("language.title") },
            { href: "#sample-data", label: t("sampleData.title") },
            { href: "#accessibility", label: t("accessibility.title") },
            { href: "#ai-usage", label: t("aiUsage.title") },
            { href: "#voice", label: tVoice("settings.title") },
            { href: "#buy-credits", label: tBilling("title") },
            { href: "#addons", label: tAddons("title") },
            { href: "#overage", label: tOverage("title") },
            { href: "#achievements", label: tAchievements("title") },
          ].map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="chip-link"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="mb-6 surface">
          <p className="text-xs text-muted">{t("signedInAs")}</p>
          <p className="mt-1 text-sm text-foreground">{user.email}</p>
        </div>

        {/* WHAT LEFT ALL TOOLS LIVES HERE (MASTER 14.1, 2026-10-07):
            Integrations, the Help Centre and Team are not tools, so they
            are not squares on /dashboard/tools; this is where they are
            reached from, and their own pages are unchanged. */}
        <nav aria-label={t("places.title")} className="mb-6 space-y-3 surface">
          <h2 className="text-sm font-semibold text-foreground">{t("places.title")}</h2>
          <div className="flex flex-wrap gap-2">
            {(await isFeatureOn("waiting-list", user)) && <WaitingNumber words />}
            {[
              { href: "/dashboard/integrations", label: tKey("sidebar.items.integrations") },
              { href: "/help", label: tKey("sidebar.items.help") },
              { href: "/dashboard/team", label: tKey("sidebar.items.team") },
            ].map((link) => (
              <Link
                key={link.href}
                href={link.href}
                data-testid="settings-place"
                className="chip-link"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </nav>

        <DisplayNameSettings
          initialName={typeof user.user_metadata?.display_name === "string" ? user.user_metadata.display_name : ""}
        />

        {/* Read BEFORE the summary, because it is about the thing that
            just happened rather than about the account's steady state.
            See the component for why it does not name the plan. */}
        <CheckoutNotice />

        <div id="billing" className="scroll-mt-24"><Suspense fallback={null}><PaymentProblem userId={user.id} full /></Suspense></div>
        <BillingSummary
          tier={tier}
          seatCount={seatCount}
          hasSubscription={hasSubscription}
          isAdmin={isAdmin}
          isBetaTester={isBeta}
          betaDaysRemaining={isBeta ? betaDaysRemaining : null}
        />

        <BuyCredits />

        <AddonsSettings />

        <OverageSettings />

        <CreditHistory
          transactions={(transactions as CreditTransaction[] | null) ?? []}
          freeActions={(freeAiActions ?? []).map((row) => {
            const meta = (row.metadata ?? {}) as { wouldHaveChargedCredits?: unknown };
            return {
              id: String(row.id),
              feature: String(row.feature),
              created_at: String(row.created_at),
              would_have_charged:
                typeof meta.wouldHaveChargedCredits === "number" ? meta.wouldHaveChargedCredits : null,
            };
          })}
          currentBalance={creditsRow?.credits_remaining}
        />

        <PasswordChangeForm />

        {/* A SECOND CODE AT THE SIGN-IN (docs/QUEUE.md SA3). Whoever has it on sees it whatever the switch says: that is where it is turned off. */}
        {(await isFeatureOn("second-step", user)) || secondFactor(user) ? <SecondStep /> : null}

        <div className="mt-6">
          <ChatMemorySettings
            userId={user.id}
            initialEnabled={chatMemoryEnabled}
            initialCount={chatMemoryCount ?? 0}
            // The plan's limit, because 0 is not a bug the user can fix by
            // toggling something — chatMemoryActive() switches the whole
            // feature off when the limit is 0, so the panel has to say so
            // rather than showing an ON switch above a count of nothing.
            planLimit={getPlan(tier)?.capabilities.chatMemoryLimit ?? 0}
          />
        </div>

        <div className="mt-6">
          <EuOnlySettings initialEnabled={creditsRow?.eu_only_ai === true} />
        </div>

        <LoginActivity devices={(knownDevices as KnownDevice[] | null) ?? []} />

        {/* Per TYPE, per CHANNEL (V4 #18) — which of the seven things
            worth interrupting somebody for reach them, and where. It
            sits above the email panel because the email panel is now the
            narrower question: which of OUR emails you want at all. */}
        <NotificationSettings userId={user.id} />

        {(await isFeatureOn("morning", user)) && <MorningSettings />}
        {(await isFeatureOn("evening-note", user)) && <EveningSettings />}
        {(await isFeatureOn("week-note", user)) && <WeekSettings />}

        <EmailNotificationSettings
          userId={user.id}
          initialPrefs={(emailPrefs as Record<string, boolean> | null) ?? {}}
        />

        {/* The VAPID public key is read here, on the server, and passed
            down: it is NEXT_PUBLIC_ (the browser genuinely needs it to
            create a subscription), but reading it in the component would
            hide whether push is configured at all until runtime. */}
        <PushNotificationSettings
          vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null}
        />

        {/* Directly above push, and not by accident: on iPhone the answer
            to "why don't notifications arrive" is "the app is not on the
            Home Screen yet", and the fix should be the next thing on the
            page rather than somewhere else entirely. */}
        <InstallSection />

        {hasCustomAiPersona && <Reveal><AiPersonaSettings initialName={aiPersonaName} /></Reveal>}

        <Reveal><LanguageSettings /></Reveal>
        {/* THE PERMANENT ADDRESS OF "SEE IT WITH SAMPLE DATA" — V4.6. Home
            offers it only to an empty account; everybody else could not
            find it and asked whether it had ever been built. */}
        <Reveal><SampleDataSettings loaded={sampleLoaded} /></Reveal>

        <Reveal><AccessibilitySettings /></Reveal>

        {/* Minutes left this month and what each kind of voice work
            costs — the half of "visible cost" that is not on a button. */}
        <Reveal><VoiceSettings /></Reveal>

        <Reveal>
          <AiUsageSettings
            totalCreditsUsed={totalCreditsUsed}
            wouldHaveUsedCredits={wouldHaveUsedCredits}
            totalEntries={totalEntries}
            mostActiveModuleTitle={
              mostActiveModule && mostActiveModule.count > 0 ? tKey(mostActiveModule.titleKey) : null
            }
            moduleUsage={moduleUsage}
          />
        </Reveal>

        {/* Owner-only: reads platform-wide spend with the service-role
            client, so mounting it for a normal user would leak other
            customers' costs. The isAdmin gate is the access control. */}
        {isAdmin && (
          <Reveal>
            <MarginReport />
          </Reveal>
        )}

        <AchievementsSection unlocked={unlockedAchievements} />

        {(await mayHaveKeys(user)) === "yes" && <ApiKeys site={getSiteUrl()} />}

        <div className="mb-6 space-y-3 surface">
          <h2 className="text-sm font-semibold text-foreground">{t("exportData.title")}</h2>
          {/* What the button downloads, said as it is: with the switch
              `export-all`, one .zip with the files, sites and games beside
              the data (api/account/export/route.ts); without it, the data
              as JSON. It said «13 modules» while the export read every
              table of lib/gdpr/user-data-registry.ts. */}
          <p className="text-xs text-muted">{(await isFeatureOn("export-all", user)) ? t("exportData.descriptionAll") : t("exportData.description")}</p>
          <ExportDataButton />
        </div>

        {/* SKILLS (the owner's «29. SKILLS: ΤΟ ΜΑΘΑΙΝΕΙΣ ΜΙΑ ΦΟΡΑ»,
            2026-10-31): the one card this page draws for it, behind the
            switch, same pattern the export card above already uses —
            `isFeatureOn` decides whether the row even renders, rather
            than rendering a dead link for everyone and gating the page
            underneath it. The page itself still carries its own
            `notFound()` (src/app/dashboard/skills/page.tsx) for anyone
            who types the address directly. */}
        {((await isFeatureOn("skills-tool", user)) || (await isFeatureOn("skills-stage", user))) && (
          <div className="mb-6 space-y-3 surface">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <SKILLS_ICON className="h-4 w-4 text-muted" aria-hidden="true" />
              {t("skills.title")}
            </h2>
            <p className="text-xs text-muted">{t("skills.description")}</p>
            <Link href="/dashboard/skills" className="chip-link">
              {t("skills.open")}
            </Link>
          </div>
        )}

        {/* «Η επιχείρησή μου» (2027-01-01): «μία σελίδα, μέσα στο Settings» (docs/MASTER.md, Part 18 §6). Drawn only where its switch is open, as Skills above. */}
        {(await isFeatureOn("business-profile", user)) && (
          <div className="mb-6 space-y-3 surface">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <BUSINESS_ICON className="h-4 w-4 text-muted" aria-hidden="true" />
              {tSide("items.business")}
            </h2>
            <p className="text-xs text-muted">{tSide("hints.business")}</p>
            <Link href="/dashboard/my-business" className="chip-link">{tShell("open")}</Link>
          </div>
        )}

        {/* THE LEGAL AND SUPPORT LINKS, INSIDE THE APP.
            
            They existed only in the landing footer, which a signed-in
            user has no reason ever to visit again — so the answer to "how
            do I reach a person" and "what does the AI actually do with my
            data" lived one route behind a page you see once, before you
            have an account, and never afterwards. /ai-transparency in
            particular is an EU AI Act Article 50 disclosure; reachable
            only from a marketing page is not reachable.

            FROM lib/footer-links.ts, so this list and the landing
            footer's are the same list. A second hand-kept copy is how the
            footer gained a page the settings page did not have.

            The labels come from the `landing` namespace because that is
            where these five words are already translated — tKey is the
            unscoped translator this file already holds for exactly this
            kind of full dotted path. */}
        <div className="mb-6 space-y-3 surface">
          <h2 className="text-sm font-semibold text-foreground">{t("legalLinks.title")}</h2>
          <p className="text-xs text-muted">{t("legalLinks.description")}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            {LEGAL_AND_SUPPORT_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="chip-link"
              >
                {tKey(`landing.${link.labelKey}`)}
              </Link>
            ))}
          </div>
        </div>

        <DangerZone email={user.email ?? ""} />
      </div>
    </div>
  );
}
