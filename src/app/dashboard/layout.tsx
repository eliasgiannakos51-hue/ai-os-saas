import { Suspense } from "react";
import { MobileTabBar } from "@/components/dashboard/mobile-tab-bar";
import { redirect } from "next/navigation";
import { PwaProvider } from "@/components/pwa/pwa-provider";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Sidebar } from "@/components/dashboard/sidebar";
import { SidebarProvider } from "@/components/dashboard/sidebar-context";
import { ToastProvider } from "@/components/toast/toast-context";
import { ToastContainer } from "@/components/toast/toast-container";
import { OfflineBanner } from "@/components/network/offline-banner";
import { CommandPalette } from "@/components/dashboard/command-palette";
import { CommandPaletteProvider } from "@/components/dashboard/command-palette-context";
import { CreditsProvider } from "@/components/credits/credits-context";
import { VoiceAvailabilityProvider } from "@/components/voice/voice-availability";
import { speechConfigured, transcriptionConfigured } from "@/lib/voice/voice-providers";
import { voiceMinutesForPlan } from "@/lib/voice/voice-pricing";
import { TopNav } from "@/components/dashboard/top-nav";
import { acceptPendingTeamInvite } from "@/lib/team/accept-pending-invite";
import { getOrInitCredits, resolveEffectivePlan, packCreditPriceEurFromRow } from "@/lib/billing/credits";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { isSuspended } from "@/lib/auth/suspension";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { EditorShellProvider } from "@/components/shell/editor-shell-context";
import { PaymentProblem } from "@/components/billing/payment-problem";
import { SampleDataBanner } from "@/components/sample-data/sample-data-banner";
import { findSampleImport } from "@/lib/sample-data/apply";
import { AchievementUnlockBridge } from "@/components/achievements/achievement-unlock-bridge";
import { NavTracker } from "@/components/dashboard/nav-tracker";
import { PageTransition } from "@/components/page-transition";
import { MAIN_SIDEBAR_GROUPS, sidebarGroups } from "@/lib/sidebar-nav";
import {
  NEVER_RECENT,
  RECENT_WINDOW_DAYS,
  completionEvents,
  readRecentPrefs,
  recentTools,
  savedEvents,
  type RecentTool,
} from "@/lib/nav/recent-tools";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();

  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  // The middleware answers this first (src/proxy.ts); kept as the page's
  // own fallback, read through the same rule (lib/auth/suspension.ts).
  if (isSuspended(user)) {
    redirect("/suspended");
  }

  // Fire-and-forget: if this email has a pending team invite, join it now.
  // Any effect lands on the user's *next* request (this one already fetched
  // `user` above), which is fine for a low-frequency, best-effort check.
  void acceptPendingTeamInvite(user.id, user.email ?? "");

  const plan = await resolveEffectivePlan(user);
  const isAdmin = isAdminEmail(user.email);

  // getOrInitCredits creates a service-role Supabase client under the hood
  // (see lib/supabase/admin.ts), which throws synchronously if
  // SUPABASE_SERVICE_ROLE_KEY (or the Supabase URL) isn't set in this
  // environment — and since this layout wraps every dashboard route, an
  // unhandled throw here takes down the entire dashboard, not just one
  // page, and does it before dashboard/error.tsx's boundary can catch it
  // (a layout can't be caught by its own segment's error boundary). Degrade
  // to a zero balance instead so the shell still renders; admins are
  // unaffected since CreditsProvider treats isAdmin as unlimited regardless
  // of the numeric balance.
  //
  // ONE READ, NOT TWO. The credit price shown in the header needs the same
  // user_credits row as the balance — min_pack_credit_price_eur lives on
  // it — and it used to be fetched by a second call, awaited inside the
  // JSX below, which put it AFTER the balance in the chain rather than
  // beside it. Every dashboard navigation paid for that round trip.
  let credits: {
    credits_remaining: number;
    credits_total: number;
    min_pack_credit_price_eur?: number | string | null;
  };
  try {
    credits = await getOrInitCredits(user.id, plan);
  } catch (err) {
    logApiError("/dashboard (layout)", err, { stage: "get_or_init_credits", userId: user.id });
    credits = { credits_remaining: 0, credits_total: 0, min_pack_credit_price_eur: null };
  }
  const packCreditPriceEur = packCreditPriceEurFromRow(credits);

  // ON EVERY PAGE, NOT JUST HOME — V4.6 #6 asks for the marker to be
  // visible continuously. The sample shows up in the finance charts, in
  // the leads list and in what the chat answers with, and any of those is
  // somewhere a person can land without passing Home. One indexed read
  // (user_imports has user_created_idx) against a table with at most a
  // handful of rows per account.
  //
  // THE EDITOR LAYOUT'S SWITCH ("editor-shell", src/lib/flags/flags.ts),
  // read HERE, once, beside the sample read rather than after it — this
  // layout's awaits are counted (navigation-cost.test.mjs holds them to
  // three) and the two reads do not depend on each other. Every tool that
  // draws components/shell/tool-shell.tsx follows it through
  // components/shell/editor-shell-context.tsx, so no page reads it.
  const [sampleImport, editorShell] = await Promise.all([findSampleImport(supabase, user.id), isFeatureOn("editor-shell", user)]);

  // RECENT TOOLS, ON THE ACCOUNT (lib/nav/recent-tools.ts): finished
  // work only — this person's settled actions (ai_cost_log) and the
  // things they saved (search_index), last 30 days, through their own
  // session. Opening a page is not a use. Computed here, once per full
  // load, so the sidebar does not change while somebody moves between
  // pages — the design's "δεν αλλάζει ποτέ από σελίδα σε σελίδα". A
  // failed read is an empty list, which is also what a new account sees.
  let recent: RecentTool[] = [];
  // NO CONVERSATIONS AND NO PROJECTS ARE READ HERE ANY MORE. They fed
  // the sidebar's seventh row and the «Μεταφορά σε Έργο» inside it;
  // the owner had that row taken out on 2026-10-16, so this layout —
  // which runs on EVERY dashboard page — stopped making both queries.
  // The Chats page reads what it needs for itself
  // (app/dashboard/chats/page.tsx).
  try {
    const since = new Date(Date.now() - RECENT_WINDOW_DAYS * 86_400_000).toISOString();
    const [settled, saved] = await Promise.all([
      // THE SERVER'S READ: the account cannot read ai_cost_log itself
      // (20261012000000_cost_log_server_reads.sql). Two columns, its own rows.
      createAdminClient()
        .from("ai_cost_log")
        .select("feature, created_at")
        .eq("user_id", user.id)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(2000),
      supabase
        .from("search_index")
        .select("href, created_at")
        .eq("user_id", user.id)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(2000),
    ]);
    if (settled.error) throw settled.error;
    if (saved.error) throw saved.error;
    const events = [...completionEvents(settled.data ?? []), ...savedEvents(saved.data ?? [])];
    const toolHrefs = sidebarGroups(MAIN_SIDEBAR_GROUPS, isAdmin)
      .flatMap((g) => g.items.map((i) => i.href))
      .filter((h) => !NEVER_RECENT.includes(h));
    recent = recentTools({ events, toolHrefs, prefs: readRecentPrefs(user.user_metadata), now: new Date() });
  } catch (err) {
    logApiError("/dashboard (layout)", err, { stage: "recent_tools" });
  }


  return (
    <ToastProvider>
      <SidebarProvider>
        <CommandPaletteProvider>
          <CreditsProvider
            initialCredits={credits.credits_remaining}
            initialTotal={credits.credits_total}
            initialCreditPriceEur={effectiveCreditPriceEurForAccount(
              plan,
              packCreditPriceEur,
              resolvePricingConfig()
            )}
            initialPlanSlug={plan.slug}
            isAdmin={isAdmin}
            returns={await isFeatureOn("fair-credits", user)}
          >
            {/* WHETHER VOICE EXISTS HERE AT ALL — one read, shared by
                every microphone button and every "Listen" button below
                it. Two provider keys are optional to a deployment and
                mandatory to the feature, so the controls have to know
                before they render whether pressing them could work; a
                fetch per button would be a fetch per button. Mounted
                inside CreditsProvider because the voice controls show a
                price and refresh the balance after spending it. */}
            <VoiceAvailabilityProvider first={{ transcribe: transcriptionConfigured(), speak: speechConfigured(), minutes: voiceMinutesForPlan(plan.slug) }}>
            {/* The editor layout's switch, read above, for every tool shell
                below (components/shell/editor-shell-context.tsx). */}
            <EditorShellProvider on={editorShell}>
            {/* WHAT A PAGE SAYS WHEN IT CANNOT REACH THE SERVER.
                Mounted once, above the whole dashboard, because the
                service worker will happily serve the last version of any
                page from cache — which is right, and is exactly why the
                user has to be told that what they are reading stopped
                updating. Renders nothing while the connection is fine. */}
            <OfflineBanner />
            <div className="relative z-10 flex min-h-screen">
              <Sidebar
                email={user.email ?? ""}
                planName={plan.name}
                isOwner={isAdmin}
                recent={recent}
                waiting={await isFeatureOn("waiting-list", user)}
              />
              <div className="flex min-w-0 flex-1 flex-col">
                <TopNav email={user.email ?? ""} help={await isFeatureOn("help-desk", user)} />
                {/* Below the top bar and ABOVE the page transition, so it
                    does not fade in and out on every navigation: a
                    warning that flickers reads as a notification rather
                    than as a standing fact about the account. */}
                {/* It waits for nothing else on the page, and nothing waits for it. */}
                <Suspense fallback={null}><PaymentProblem userId={user.id} /></Suspense>
                {sampleImport && <SampleDataBanner />}
                {/* Wraps only the page body, not the Sidebar/TopNav —
                    the chrome must stay visually fixed while the content
                    beneath it fades/slides in on each navigation. */}
                {/* THE <main> LANDMARK, HERE AND ONLY HERE.
                    The dashboard had none. Four components rendered one
                    each — route-skeleton, build-module-page (twice) and
                    document-editor — so a module page had a landmark and
                    a bespoke page did not, and /dashboard/coding was
                    measured with zero. A screen reader's "skip to main"
                    had nothing to land on, and so did the page's own
                    outline.
                    Putting it in the layout is what makes it true for all
                    79 pages instead of 8, and the four components below
                    COUNT: 79 /page\.tsx$/ in src/app/dashboard/
                    became plain <div>s in the same change: a <main>
                    inside a <main> is invalid, and two landmarks are
                    worse than one in the wrong place. */}
                {/* WHY THE HISTORY OF THAT NUMBER IS IN ITS OWN BLOCK, and
                    not up there with the marker. The count moved on
                    2026-11-04 when /dashboard/admin landed (οδηγία 42
                    Κομμάτι 1, a day after the marker was last set). The
                    first fix wrote the before-and-after INSIDE the block
                    above — and that silently disarmed
                    count-claims.mutation.mjs, whose mutant changes the
                    sentence's number and expects "every marker's number is
                    also written in the sentence it vouches for" to fire.
                    It did not fire: the old number was still sitting in the
                    explanation, so the block still contained a matching
                    digit string and the gate stayed green. The mutation
                    suite reported it as a HOLE.
                    So the rule for this block: the vouched block holds the
                    sentence and the marker and NOTHING ELSE that carries a
                    count. Prose about the count goes here, where mutating
                    the sentence above cannot be rescued by it. */}
                {/* pb-16 below md: the phone's bottom bar
                    (components/dashboard/mobile-tab-bar.tsx) sits over the
                    last 64px, and content must not end underneath it. */}
                <main id="main-content" className="flex-1 pb-16 md:pb-0">
                  <PageTransition>{children}</PageTransition>
                </main>
              </div>
            </div>
            <MobileTabBar />
            <ToastContainer />
            {/* ONE ROW PER SCREEN CHANGE, for every dashboard page.
                Mounted HERE and nowhere else: this layout is what
                survives a client-side navigation, so usePathname()
                inside it reports each change. A tracker inside a page
                would fire on arrival and be destroyed before the
                departure, which records half of every journey. Renders
                nothing; the writing is app/api/nav/track and the
                reading is the two views in the nav_events migration. */}
            <NavTracker />
            <AchievementUnlockBridge />
            <CommandPalette isOwner={isAdmin} />
            </EditorShellProvider>
            </VoiceAvailabilityProvider>
          </CreditsProvider>
          {/* Service worker + add-to-home-screen prompt. Mounted here, not
              in the root layout, so the offline shell and push are
              features of the signed-in app only. */}
          <PwaProvider />
        </CommandPaletteProvider>
      </SidebarProvider>
    </ToastProvider>
  );
}
