/**
 * WHICH SLICE OF THE MESSAGE CATALOGUE EACH AREA OF THE APP NEEDS.
 *
 * ANALYSIS, NOT A SWITCH. Nothing reads this to trim anything today, and
 * the reason is written in app/layout.tsx: trimming shipped for one
 * deploy and broke every dashboard page, because the ROOT layout is
 * shared. In the App Router it renders once and is reused across
 * client-side navigations beneath it — so the slice chosen for /login was
 * still in force after signing in, and the sidebar rendered
 * `sidebar.items.home` at 188 client components' worth of scale.
 *
 * WHAT THE MEASUREMENT STILL SAYS. On the live home page the catalogue is
 * 72% of the document; in Greek, the primary market, the same page is
 * 303,706 characters against English's 210,565. Public pages use five
 * namespaces of the forty. That saving is real and still unclaimed.
 *
 * WHAT WOULD MAKE IT CLAIMABLE, in order:
 *
 *   1. A layout per route group, each with its own
 *      NextIntlClientProvider, so the slice is chosen where the group is
 *      — not in a component that never re-runs when the path changes.
 *   2. The group being trimmed must contain NO component that can reach
 *      an unbounded key: useTranslations() with no namespace,
 *      useMessages(), or t() with a computed key. The dashboard has
 *      twenty such components; `canTrim` below is that rule, and it is
 *      why only the marketing group is eligible.
 *
 * Until both hold, app/layout.tsx sends everything to everyone and the
 * gate asserts that it does.
 */

/**
 * The namespaces every client component reachable from a public route
 * asks for. Derived, not guessed: scripts/tests/message-slices.test.mjs
 * walks the import graph from all 15 public entry points, finds the 18
 * client components among the 79 files, and fails if any of them names a
 * namespace that is not here — or if one here is used by none of them.
 */
export const MARKETING_NAMESPACES = [
  "auth",
  "common",
  // The public contact form, which is a client component on a public
  // route — the one place somebody who cannot sign in reaches a person.
  "contact",
  "cookies",
  "language",
  "pricing",
] as const;

/**
 * Route prefixes that require a session. Pages under these get the whole
 * catalogue, because their components use most of it and because a
 * missing string behind a login is still a bug.
 */
export const APP_ROUTE_PREFIXES = ["/dashboard", "/onboarding"] as const;

/**
 * Every area of the app, and what its client components ask for.
 *
 * EVERY GROUP, NOT ONLY THE PUBLIC ONE. The first version of this file
 * described the marketing routes and nothing else, and that omission is
 * exactly what shipped a broken dashboard: a list of what one area needs
 * says nothing about what the others lose. Each entry is derived by
 * scripts/tests/message-slices.test.mjs from the real import graph and
 * fails the build when it drifts.
 *
 * `namespaces` is what the group's client components name. `unbounded` is
 * how many of them ask in a way no list can bound — and one is enough to
 * disqualify the whole group from ever being trimmed.
 */
export type RouteGroup = {
  name: string;
  /** Path prefixes, or [] for "everything not claimed by another group". */
  prefixes: readonly string[];
  namespaces: readonly string[];
  /** Client components reachable from this group that can reach any key. */
  unbounded: number;
};

export const ROUTE_GROUPS: readonly RouteGroup[] = [
  {
    name: "dashboard",
    prefixes: ["/dashboard"],
    // MEASURED, AND MY FIRST WRITING OF THIS LIST WAS WRONG TWICE: it
    // included "auth", which no dashboard client component asks for, and
    // omitted "language", which the language selector in the top bar
    // does. The gate caught both, which is the only reason they are right
    // here.
    namespaces: [
      "answerBlocks",
      "achievements",
      // What worked, offered to others (2027-01-02), and the second code of the sign-in, which Settings turns on and off.
      "offer",
      "secondStep",
      // Directive 42's admin dashboard: every tab (users/costs/revenue/
      // auditLog) and its three modals (credit-adjust, refund, suspend)
      // calls useTranslations("adminDashboard.<tab>") — one root, several
      // dotted sub-namespaces, same shape as "settings" below.
      "adminDashboard",
      // Universal Memory: /dashboard/ai-memory, the page that lists what
      // the chat has kept about you. Its own namespace rather than a
      // corner of `settings`, because the on/off switch is a setting and
      // the content is not — which is the same distinction that gave it a
      // page instead of a tab.
      "aiMemory",
      // The three worked examples every AI surface offers, and the one
      // honest line under them. Already reachable from the dashboard
      // through <ExamplePrompts> on six screens; added here when Agents
      // moved into the tool shell (2026-10-31) and began drawing the same
      // three strings as the shell landing's own examples, which is a
      // direct useTranslations("aiExamples.agents") rather than a call
      // inside the shared component.
      "aiExamples",
      // «Η επιχείρησή μου» (2027-01-01) and the card drawn beside it.
      "business",
      // The desk of a card, on «Η επιχείρησή μου», and a booking that waits (2027-01-01).
      "cardDesk",
      // A receipt by photograph, on Finances (2027-01-01).
      "receipt",
      // A link for the customer: the panel in four tools' bars (2027-01-01).
      "clientLink",
      // A month of posts and the versions of one (2027-01-02).
      "postsMonth",
      // What a meeting decided and left open, and a word inside all of them (2027-01-02).
      "meetingOutcome",
      // Sales as a board (2027-01-02).
      "salesBoard",
      // The next three months, on Finances and on Predictions (2027-01-02).
      "nextMonths",
      // A file of a bank, a broker or a customer list, on Finances, Sales and Trading (2027-01-02).
      "importFile",
      // The log of the trading journal (2027-01-02).
      "tradeLog",
      // The number of a goal (2027-01-02).
      "goalMeasure",
      // «Σήμερα» on top of Goals (2027-01-01).
      "goalsToday",
      "financeMonth",
      "dashboardLive",
      "boardOut",
      "privateChat",
      "backtest",
      "businessToday",
      "teamSpace",
      "teamTalk",
      "teamWrite",
      "goalDates",
      "salesMessage",
      "chatApps",
      "readScan",
      "evening",
      // «Η εβδομάδα σου» in Settings (2027-01-02).
      "week",
      // A meeting tells the contact (2027-01-01).
      "meetingContact",
      // Helpers of one's own: their page, the Chat's column and the name beside a talk (2027-01-01).
      "helpers",
      // The morning note, in Settings (components/settings/morning-settings.tsx, 2027-01-01).
      "morning",
      // Keys to the Ionexa API, in Settings (components/settings/api-keys.tsx, 2027-01-02).
      "apiKeys",
      // What waits for a yes: its page, and the number beside Settings (2027-01-01).
      "waiting",
      // «Πρόβλημα;», and what was wrong with an answer (2027-01-01).
      "reports",
      // Why something is not made (components/safety/use-not-allowed.ts, 2027-01-01).
      "notAllowed",
      "aiSteps", "askAi", "coding", "common", "credits",
      "dashboard", "dataAnalysis", "entityLinks", "errors", "favorites",
      "finance", "language", "module",
      // V5 #21: the presentations workspace, under Make.
      "presentations",
      // V5 #22: the post generator, under Make.
      "posts",
      "projects",
      "promise", "publishing", "pwa",
      // The sample-account banner and its load button (V4.6 #6). The
      // banner renders from dashboard/layout.tsx, so this namespace is
      // reachable from every dashboard route rather than from one page.
      "sampleData",
      "security", "settings", "sidebar", "voice",
      // Ionexa Payments (2026-11-11): the payments-dashboard.tsx component
      // uses useTranslations("payments") for the entire Payments page.
      "payments",
    ],
    // SIXTY-FOUR — sixty-one before the first screen merged in,
    // overview/first-screen-examples.tsx was the sixty-second, and
    // 2026-09-05 added two more: create/next-step-suggestion.tsx and
    // transitions/transition-button.tsx, both of which take a full dotted
    // key from a data file and therefore cannot declare a namespace.
    // Not the twenty I first wrote. Twenty call useTranslations() with no
    // namespace; the rest reach a key through a template literal or a
    // variable, which is just as unpredictable.
    // Counting only the first shape is how a number becomes comfortable.
    // SIXTY-FIVE since V5 #21: presentations/presentations-workspace.tsx
    // reaches `limits.<id>` and `result.layout.<layout>` through template
    // literals, the same shape as the coding workspace.
    // SIXTY-SIX since V5 #22: posts/posts-workspace.tsx reaches its four
    // absences the same way.
    //
    // THIS IS A CENSUS, NOT A RATCHET: it records how many components the
    // slicer cannot bound, and `canTrim` is false while it is above zero.
    // A wrong number here does not loosen anything — it makes the gate
    // disagree with the tree, which is what the check reports.
    // SEVENTY-ONE since V6 #2: memory/ai-memory-list.tsx reaches
    // `surfaces.<id>` through a template literal, because the row of
    // switches is rendered from MEMORY_SURFACES rather than written out
    // six times — which is the same choice that keeps the list in step
    // with the database's own check constraint.
    // SEVENTY on 2026-10-04: the theme toggle went with the light theme
    // (ΣΥΣΤΗΜΑ DESIGN, one theme), and with it one unbounded component.
    // SIXTY-NINE on 2026-10-04 (design D.4): the Home examples strip
    // (overview/first-screen-examples.tsx) went with the cards.
    // SEVENTY on 2026-10-22 («Τα δικά μου»): my-stuff/my-stuff-shell.tsx
    // reaches `kinds.<kind>` through a template literal — a citation's
    // fallback label when the record itself has no title — the same
    // shape presentations/posts already use above.
    // SEVENTY-ONE, same day: my-stuff/my-stuff-browse.tsx is its own
    // file (tool-shell.test.mjs's reason, in its own header comment)
    // and reaches `kinds.<kind>` the same way, for its filter chips and
    // result rows.
    // SIXTY-NINE on 2026-10-23: two components with an unbounded key left
    // the dashboard group when the legacy branches behind the removed
    // switches (tool-shell, image-studio, document-writer) stopped being
    // reachable from any page. The count fell because code stopped being
    // drawn, not because a reader was bounded; it is re-measured, not guessed.
    // SEVENTY on 2026-10-28 («1. MY STUFF: ΝΕΑ ΟΘΟΝΗ», Κομμάτι 1):
    // my-stuff-shell.tsx and my-stuff-browse.tsx (the two SEVENTY/
    // SEVENTY-ONE above) are both gone, replaced by three files that
    // split their one job three ways and each still reaches `kinds.<kind>`
    // the same unbounded way — my-stuff-list.tsx (the left column's rows),
    // my-stuff-details.tsx (the right column) and my-stuff-workspace.tsx
    // (the failed-kinds line and the history drawer's citation chips).
    // Two files became three; the count moved by one, not two.
    // SEVENTY-ONE, same day, Κομμάτι 3 (filters): my-stuff-filters.tsx is
    // a fourth new file, and its chip() helper reaches `t(b)` with `b`
    // the bucket literal (TOP_BUCKETS/MORE_BUCKETS.map) — the exact same
    // computed-key shape the other three already have, for the bucket
    // labels instead of a kind's.
    // SEVENTY-TWO on 2026-10-28, «2. PROJECTS: ΝΕΑ ΟΘΟΝΗ» Κομμάτι 6
    // ("κάτω πεδίο που φτιάχνει μέσα στο project"): the new
    // project-flow-field.tsx calls `useTranslations()` with NO namespace
    // (`tKey`, reused across this file the way project-detail.tsx's own
    // already does) to reach `dashboard.createAnything.send` — one key
    // from a namespace this component otherwise has no reason to declare,
    // the same unbounded shape as every entry above it.
    // 72 -> 73 on 2026-11-07, agent/discord: discord-shell.tsx reaches
    // `t(\`flash.${flash}\`)` — a template-literal key, the exact shape
    // already named for affiliate-dashboard.tsx and agents-shell.tsx
    // above, for the connect/callback flow's own flash status.
    // 73 -> 74 on 2026-11-09, "πόσα σου απομένουν" (docs/QUEUE.md item
    // 1.7): cost-estimate.tsx's CostEstimateHint now picks between
    // "approx" and "approxWithRemaining" at runtime (creditsHintKey,
    // credits-hint.ts) and reaches `t(key, {...})` with that variable —
    // the same computed-key shape as delivery-picker.tsx's `t()` with a
    // variable key, above.
    // 74 -> 75 on 2026-11-11: achievement-unlock-bridge.tsx's
    // useTranslations() with no namespace — same shape as above.
    // 75 -> 76 on 2026-11-11: payments-dashboard.tsx's `t()` with a
    // template-literal key for error messages (`errors.${data.error}`).
    // 76 -> 78 on 2026-11-27: the n8n canvas (2026-11-26) —
    // flow-canvas.tsx reaches `t(\`sources.${key}\`)` and `t(\`actions.${key}\`)`
    // (the source and action names of the fifty-one box kinds) and
    // automation-shell.tsx a template-literal key of its own, the way
    // sidebar.tsx's is over its sections. Measured with
    // node scripts/tests/message-slices.test.mjs; a literal-key map of the
    // names would bound them and is the way to bring this back down.
    // 78 -> 80 on 2026-12-02: pilot-shell.tsx reaches `t(\`steps.${step}\`)` and
    // `t(\`apps.${app}\`)` (the PilotStepKey / PilotApp unions of
    // lib/pilot/intent.ts) and `t(k)` over its three suggestion and three
    // permission keys — two entries, one file.
    // 80 -> 83 on 2027-01-01: My Stuff and Projects on their approved screens name a
    // filter, an order and a fact by its id (`filters.${b}`), each out of a fixed list.
    // 83 -> 84 on 2027-01-01: waiting-list.tsx says what a yes does by its kind (`yes.${item.kind}`).
    unbounded: 85,
  },
  {
    name: "onboarding",
    prefixes: ["/onboarding"],
    // "promise" is here because the one sentence (lib/i18n/one-sentence.ts)
    // opens the first onboarding step as well as the first screen after
    // signing in. It is one key, and it is still declared: a namespace
    // that reaches a group without appearing here is exactly the drift
    // that shipped a dashboard of raw keys.
    // "errors" since 2026-10-14: a refused step of the first minutes is
    // said from its code (components/onboarding/onboarding-flow.tsx,
    // lib/errors/use-error-text.ts), not in the route's English — and its
    // keys are reached as `codes.<code>` (lib/errors/failure-text.ts), the
    // fourth unbounded component here.
    namespaces: ["common", "dashboard", "errors", "promise"],
    unbounded: 4,
  },
  {
    // An app at its public address (numbers 169 and 172 of the owner's
    // list, 2026-12-20): app/app/[slug]/page.tsx draws the owner's own
    // form and list components (components/app-builder/app-runner.tsx) for
    // a stranger, and their words live under dashboard.appBuilder.
    name: "app",
    prefixes: ["/app"],
    namespaces: ["dashboard"],
    unbounded: 0,
  },
  {
    name: "marketing",
    prefixes: [],
    // "contact" is the public contact form (V3 Task 15, landed 2026-09-02).
    // Its keys are all literal — see the switch in contact-form.tsx —
    // which is what keeps `unbounded` at zero and this group the only
    // trimmable one in the app.
    // "landing" arrived with the deleted-account banner: the confirmation
    // a person sees on the public landing page after their account is gone
    // — one sentence, the last thing the product ever says to them, and it
    // was English in all ten locales. This list is why that is a one-line
    // addition rather than a raw key on the screen: the marketing group is
    // the only trimmable one, so a namespace used and not declared here is
    // not a missing translation, it is `landing.accountDeleted` rendered
    // literally.
    // "suspended" is the full-screen notice a suspended account sees
    // instead of the dashboard (directive 42 Κ4) — rendered outside the
    // dashboard group's own layout, so it is marketing's to declare.
    // "clientLink" and "presentations" are a result on its customer's page
    // (src/app/c/[token]/page.tsx) and the slide drawn there by the tool's own component (2027-01-01);
    // "reports" is the form of src/app/report/page.tsx.
    // "answerBlocks" is a drawing or a card in a talk somebody was given to read (2027-01-01);
    // "secondStep" is the second code of a sign-in, src/app/second-step/page.tsx (2027-01-02);
    namespaces: ["answerBlocks", "auth", "cardDesk", "clientLink", "common", "contact", "cookies", "landing", "language", "presentations", "pricing", "reports", "secondStep", "suspended"],
    unbounded: 0,
  },
];

/** The group a path belongs to. The prefix-less group is the default. */
export function groupForPath(pathname: string): RouteGroup {
  if (!pathname.startsWith("/")) {
    // NOT A PATH, NOT A GUESS. Anything unrecognisable falls to the group
    // that gets the whole catalogue, which is the only safe direction.
    return ROUTE_GROUPS.find((g) => g.unbounded > 0) ?? ROUTE_GROUPS[0];
  }
  const claimed = ROUTE_GROUPS.find((g) =>
    g.prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`)),
  );
  return claimed ?? ROUTE_GROUPS.find((g) => g.prefixes.length === 0)!;
}

/**
 * Whether a group may be sent less than everything.
 *
 * ONE UNBOUNDED COMPONENT DISQUALIFIES THE GROUP. useTranslations() with
 * no namespace can ask for any key in the catalogue at runtime, and no
 * static list can promise the slice is enough. The dashboard has twenty.
 */
export function canTrim(group: RouteGroup): boolean {
  return group.unbounded === 0 && group.namespaces.length > 0;
}

export function isMarketingPath(pathname: string): boolean {
  if (!pathname.startsWith("/")) return false;
  return !APP_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * The named top-level namespaces, in the order given, skipping any the
 * catalogue does not have.
 *
 * SKIPPING RATHER THAN THROWING is deliberate: this runs in the root
 * layout of every request, and a typo in the list must degrade to "that
 * component falls back to its key" rather than to a blank site. The gate
 * is what turns the typo red, at build time, where it belongs.
 */
export function pickNamespaces(
  messages: Record<string, unknown>,
  names: readonly string[] = MARKETING_NAMESPACES,
): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const name of names) {
    if (name in messages) picked[name] = messages[name];
  }
  return picked;
}
