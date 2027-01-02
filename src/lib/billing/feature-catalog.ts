import {
  PLANS,
  TEAM_SEAT_PRICE,
  type Plan,
  type PlanSlug,
} from "@/lib/billing/plans";
import { freeChatAllowance } from "@/lib/billing/free-chat";
import { maxAgentsForPlan, maxAgentRunsPerHour } from "@/lib/agents/agent-limits";
import {
  maxFilesForPlan,
  maxResearchRunsForPlan,
  maxStorageBytesForPlan,
  maxUploadsPerHour,
  maxFileQuestionsPerHour,
} from "@/lib/files/limits";
import { maxIntegrationsForPlan, maxIntegrationReadsPerHour } from "@/lib/integrations/limits";
import {
  maxPublishedSitesForPlan,
  MAX_LIVE_EDITS_PER_SITE_PER_DAY,
  MAX_SITE_VERSIONS,
} from "@/lib/publishing/publish-limits";
import { pinLimitFor } from "@/lib/chat/pin-limits";
import { voiceMinutesForPlan, MAX_CLIP_SECONDS } from "@/lib/voice/voice-pricing";
import { RECORD_CAP } from "@/lib/record-cap";
import { maxProjectsForPlan } from "@/lib/projects/project-limits";
import { maxSeatsForPlan } from "@/lib/team/seat-limits";
import { STORAGE_LIMIT_BYTES } from "@/lib/websites/storage-quota";

/**
 * EVERY CAPABILITY THIS PRODUCT SELLS, WITH THE TIER IT BELONGS TO AND
 * THE CODE THAT ENFORCES IT.
 *
 * WHAT THIS EXISTS BECAUSE OF, counted on 2026-09-12 and re-derivable by
 * `node scripts/tests/feature-catalog.test.mjs`, which prints the same
 * figures it asserts:
 *
 *   136 API routes. 32 of them spend credits. THREE — api/chat,
 *   api/modules/create and api/team/invite — read a plan capability at
 *   all. 44 pages under /dashboard. EIGHT are plan-aware.
 *
 *   PlanCapabilities had six fields. Two of them (maxAiAgents,
 *   chatMemoryLimit) are the two the owner already knew about. The other
 *   four are real, and three of the four gate exactly one page each.
 *
 *   SIX per-plan ceilings lived OUTSIDE PlanCapabilities entirely —
 *   agents, files, storage, Deep Research runs, integrations, published
 *   sites — plus TWO the pricing page had never mentioned in any
 *   language: voice minutes (lib/voice/voice-pricing.ts) and pinned
 *   conversations (lib/chat/pin-limits.ts). Both are enforced. Both were
 *   invisible to a buyer, which makes them the exact shape of the thing
 *   the owner said he would not ship: a limit the customer discovers at
 *   the worst moment.
 *
 * THE RULE THIS FILE MAKES MECHANICAL. A feature that does not appear
 * here fails the build. Not "should appear" — `scripts/tests/
 * feature-catalog.test.mjs` derives the three surfaces a capability can
 * arrive through (a sidebar row, a page under /dashboard, a route that
 * charges credits) and requires every one of them to be named by an
 * entry below. Adding a page without a tier is a red build, which is the
 * difference between this and the comment that used to sit in plans.ts
 * saying features were all real.
 *
 * WHAT AN ENTRY IS NOT. It is not a promise that the feature is good, or
 * even finished — `pricing-truth.test.mjs` already holds the line that a
 * claim names code that exists. It is a declaration of WHO MAY USE IT
 * and WHAT BOUNDS IT, and those two are what a pricing page is.
 */

/**
 * The seven sections of the comparison table.
 *
 * THE SAME SIX VERBS AS THE SIDEBAR, plus two the sidebar has no reason
 * to have: the numbers, and what happens when you need help. A buyer who
 * has seen the product recognises the shape — lib/sidebar-nav.ts's
 * headings are Make / Ask / Run / See / Organise / Settings, and
 * `scripts/tests/feature-catalog.test.mjs` fails if the first five stop
 * matching it.
 */
export const FEATURE_GROUPS = [
  "make",
  "ask",
  "run",
  "see",
  "organise",
  "limits",
  "support",
] as const;
export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

/** The sidebar headings the first five groups mirror, in order. */
export const SIDEBAR_HEADING_FOR_GROUP: Partial<Record<FeatureGroup, string>> = {
  make: "Make",
  ask: "Ask",
  run: "Run",
  see: "See",
  organise: "Organise",
};

/** What one plan's cell in the comparison table says. */
export type FeatureCell =
  | { type: "check" }
  | { type: "cross" }
  | { type: "value"; text: string }
  | { type: "unlimited" };

/** The words that appear inside cells, passed in so the builders stay
 *  pure and translatable — the same contract the old inline table had. */
export type CellWords = {
  unlimited: string;
  included: string;
  custom: string;
  perSeat: string;
  perHour: string;
  perDay: string;
  minutesPerMonth: string;
};

/**
 * WHY AN "UNLIMITED" CELL HAS TO CARRY A PROOF.
 *
 * "Απεριόριστο" που έχει κρυφό όριο είναι ψέμα που το ανακαλύπτει ο
 * πελάτης στη χειρότερη στιγμή. Three accessors in this product really
 * do return Infinity for some plan — files, integrations, published
 * sites — and one of the three is bounded by something else anyway:
 * an Ultimate account may create any number of files and still cannot
 * exceed 50 GB.
 *
 * So the word is allowed only with this object attached, and the gate
 * requires every id in `alsoBoundedBy` to be a row IN THE SAME TABLE
 * whose value for that plan is finite. The buyer therefore never reads
 * "Unlimited" without the real ceiling being visible on the same screen.
 *
 * `routes` is the second half: every route that enforces this resource,
 * scanned by the gate for a numeric ceiling the catalog does not know
 * about. A cap added there and not declared here is a red build.
 */
export type UnlimitedProof = {
  enforcedIn: string;
  alsoBoundedBy: string[];
  routes: string[];
};

export type FeatureEntry = {
  /** Stable id. Also the i18n key at `pricing.rows.<id>` in all ten
   *  locales, and the anchor `pricing-truth.test.mjs` matches on. */
  id: string;
  group: FeatureGroup;
  /**
   * THE LOWEST PLAN THAT MAY USE THIS AT ALL.
   *
   * "free" is a real answer and most entries have it — that is the
   * finding, not an oversight. It means: this capability is not what
   * separates the tiers, the NUMBER beside it is, or nothing is.
   */
  minPlan: PlanSlug;
  /** Sidebar hrefs this entry accounts for. The gate requires every row
   *  in lib/sidebar-nav.ts to be claimed by exactly one entry. */
  sidebar?: string[];
  /** Pages under /dashboard this entry accounts for, without the
   *  /dashboard prefix. "" is the overview itself. */
  pages?: string[];
  /** API routes this entry accounts for, as their path under api/. */
  routes?: string[];
  /** True when using it spends credits. The gate cross-checks this
   *  against which routes actually call reserveCredits/settleReservation
   *  — a `false` here over a charging route is a red build. */
  charges: boolean;
  /** The module that enforces the limit or capability, for the reader
   *  who wants to check. Must exist and must contain `enforcedSymbol`. */
  enforcedIn?: string;
  enforcedSymbol?: string;
  /** What this plan's cell says. */
  cell: (plan: Plan, locale: string, words: CellWords) => FeatureCell;
  /** Required whenever `cell` can return `{ type: "unlimited" }`. */
  unlimitedProof?: UnlimitedProof;
  /**
   * Kept out of the published comparison table, with the reason.
   * Owner-only screens are the only legitimate use: they are not sold, so
   * a row for them would be a row no buyer can ever buy. A tool behind a
   * switch that admits only the owner and the test account is one of
   * them until the switch opens (imageStudio, below).
   */
  notSold?: string;
  /**
   * A TIER DECIDED FOR SOMETHING THAT DOES NOT EXIST YET.
   *
   * THE SIDEBAR'S RULE, ONE LAYER DOWN. `notBuilt` on a nav row holds a
   * POSITION; `notBuilt` here holds a TIER. Both exist so the decision
   * is made cold, in the open, rather than on the day somebody is
   * thinking about the feature rather than about the nav or the price
   * list — which is how "Images" ended up under a heading that promises
   * generation while it opened a notes form.
   *
   * The row is not drawn on the pricing page. The capability it names
   * must be read by NOTHING outside plans.ts and this file:
   * scripts/tests/plan-enforcement.test.mjs fails the build the moment
   * something enforces it, because a capability that is enforced is a
   * capability customers are being refused for and cannot see the price
   * of. The flag comes off and the row goes on in the same commit.
   *
   * The value is the reason it is not built, in words, checked for
   * length so "todo" does not pass for one.
   */
  notBuilt?: string;
  /** The PlanCapabilities field this entry is the published face of.
   *  plan-enforcement.test.mjs walks the type and requires every field
   *  to be claimed here exactly once. */
  capability?: string;
};

// ---------------------------------------------------------------------
// Cell builders
// ---------------------------------------------------------------------

function formatStorage(bytes: number, locale: string): string {
  const MB = 1024 * 1024;
  const GB = 1024 * MB;
  return bytes >= GB
    ? `${formatCount(Math.round(bytes / GB), locale)} GB`
    : `${formatCount(Math.round(bytes / MB), locale)} MB`;
}

/**
 * Locale-aware digit grouping.
 *
 * Not `lib/format-number.ts`'s helper imported here on purpose — this
 * module is loaded by a gate through `load-ts.mjs`, and that loader
 * resolves `@/` imports itself. Keeping the dependency list to modules
 * the gate already loads is what lets the gate EXECUTE these builders
 * instead of reading them as text.
 */
function formatCount(n: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(n);
}

/** A count, where 0 means the plan does not have it at all and Infinity
 *  means unbounded — and the word for unbounded is only reachable with a
 *  proof attached (see UnlimitedProof). */
function countCell(n: number, locale: string): FeatureCell {
  if (!Number.isFinite(n)) return { type: "unlimited" };
  if (n <= 0) return { type: "cross" };
  return { type: "value", text: formatCount(n, locale) };
}

function boolCell(on: boolean): FeatureCell {
  return on ? { type: "check" } : { type: "cross" };
}

/**
 * A number with a UNIT after it — "30 min/month", "20 /hour".
 *
 * WHY THIS EXISTS RATHER THAN A TEMPLATE AT EACH CALL SITE. `countCell`
 * turns Infinity into `{ type: "unlimited" }`, which is what makes the
 * gate demand a proof; a cell that formatted the number itself skipped
 * that entirely and rendered the string "∞ min/month". Found by
 * scripts/tests/feature-catalog.mutation.mjs: setting Ultimate's voice
 * minutes to Infinity left the gate GREEN, because the word "unlimited"
 * was never produced — the page just showed a symbol. Every numeric
 * cell with a unit goes through here so there is one path to the word
 * and one path to the proof.
 */
function unitCell(n: number, locale: string, unit: string): FeatureCell {
  const base = countCell(n, locale);
  if (base.type !== "value") return base;
  return { type: "value", text: `${base.text} ${unit}` };
}

// ---------------------------------------------------------------------
// The catalog
// ---------------------------------------------------------------------

export const FEATURE_CATALOG: FeatureEntry[] = [
  // === MAKE ==========================================================
  {
    id: "createStudio",
    group: "make",
    minPlan: "free",
    sidebar: ["/dashboard/create"],
    pages: ["create"],
    routes: ["create", "create/top-modules", "create-studio/detect", "text-actions"],
    charges: true,
    enforcedIn: "src/app/api/create/route.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "check" }),
  },
  {
    id: "websiteBuilder",
    group: "make",
    minPlan: "starter",
    sidebar: ["/dashboard/website-builder", "/dashboard/websites"],
    pages: ["website-builder", "websites"],
    routes: [
      "websites/generate",
      "websites/generate/process",
      "websites/edit",
      "websites/status",
      "websites/[id]/cancel",
      "websites/[id]/regenerate",
      "websites/[id]/undo",
      "websites/[id]/motion",
      "websites/[id]/preview-link",
    ],
    charges: true,
    // WRONG UNTIL 2026-09-13, AND THIS FILE SAID SO CONFIDENTLY. It named
    // lib/build-modules.ts / minPlanSlug — which gates /dashboard/websites,
    // the hand-typed TRACKER, and has nothing to do with the builder. The
    // gate passed because that symbol really is in that file; what it
    // could not see is that the pair described a different feature. The
    // builder was enforced NOWHERE, and the row drew a ✕ for Free
    // regardless. scripts/tests/plan-enforcement.test.mjs is the check
    // that could not have been fooled by it: it requires the named file
    // to read the capability AND to refuse.
    capability: "websiteBuilder",
    enforcedIn: "src/app/api/websites/generate/route.ts",
    enforcedSymbol: 'accountHasCapability(gatePlanSlug, "websiteBuilder"',
    cell: (p) => boolCell(p.capabilities.websiteBuilder),
  },
  {
    id: "publishedSites",
    group: "make",
    minPlan: "starter",
    sidebar: ["/dashboard/published", "/dashboard/form-submissions"],
    pages: ["published", "form-submissions"],
    routes: [
      "websites/[id]/publish",
      "published/[id]/rollback",
      "publishing/badge",
      "websites/[id]/submit-form",
    ],
    charges: true,
    enforcedIn: "src/lib/publishing/publish-limits.ts",
    enforcedSymbol: "maxPublishedSitesForPlan",
    cell: (p, locale) => countCell(maxPublishedSitesForPlan(p.slug), locale),
    unlimitedProof: {
      enforcedIn: "src/lib/publishing/publish-limits.ts",
      // Enterprise alone is unbounded, and nothing else caps the COUNT
      // of live sites — the two other ceilings in that module bound
      // edits per day and versions per site, both of which are their own
      // rows below.
      alsoBoundedBy: [],
      routes: ["src/app/api/websites/[id]/publish/route.ts"],
    },
  },
  {
    id: "documents",
    group: "make",
    minPlan: "free",
    sidebar: ["/dashboard/documents"],
    pages: ["documents", "documents/[id]"],
    // The Word download (package 14) is a file of what is already the
    // person's, as the PDF is: free, bounded by lib/export-guard.ts.
    // "translate" (package 28) is the PDF's translation made a copy: it
    // charges as that does, on every plan; its SITE half also asks for the
    // plan that includes the Site (websiteBuilder), in the route itself.
    routes: ["documents", "documents/[id]", "documents/[id]/pdf", "documents/[id]/pdf-estimate", "documents/[id]/docx", "documents/image", "versions", "translate"],
    charges: true,
    enforcedIn: "src/app/api/documents/[id]/pdf/route.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "check" }),
  },
  {
    id: "coding",
    group: "make",
    minPlan: "free",
    sidebar: ["/dashboard/coding"],
    pages: ["coding"],
    routes: ["coding/run", "coding/change", "coding/helpers", "coding/sessions/[id]", "github/branches", "github/callback", "github/commit", "github/connect", "github/create-branch", "github/disconnect", "github/files", "github/merge", "github/pr-status", "github/repos", "github/status"],
    charges: true,
    enforcedIn: "src/app/api/coding/run/route.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "check" }),
  },
  {
    id: "presentations",
    group: "make",
    // FREE UNTIL 2026-09-13, like everything V5 shipped.
    minPlan: "starter",
    capability: "presentations",
    sidebar: ["/dashboard/presentations"],
    pages: ["presentations"],
    // THE EDIT ROUTE IS THE SAME FEATURE AND THE SAME TIER (2026-09-27).
    // "Make it more formal" is a deck you already own becoming a
    // slightly different deck; asking a higher plan for it than for
    // making the deck would price the correction above the thing being
    // corrected. It charges on its own `presentationEdit` profile —
    // an edit sends the whole deck back up, which a generation does not
    // — and enforces the same capability at the same point in the
    // pipeline.
    routes: [
      "presentations/generate",
      "presentations/[id]/edit",
      // By hand: order, words, colours. No model, no charge.
      "presentations/[id]",
      "presentations/[id]/pdf",
      "presentations/[id]/pptx",
    ],
    charges: true,
    enforcedIn: "src/app/api/presentations/generate/route.ts",
    enforcedSymbol: 'accountHasCapability(await resolveEffectivePlanSlug(user), "presentations"',
    cell: (p) => boolCell(p.capabilities.presentations),
  },
  {
    id: "posts",
    group: "make",
    minPlan: "starter",
    capability: "posts",
    sidebar: ["/dashboard/posts"],
    pages: ["posts"],
    // "posts/[id]" is the plan by hand (words, hours, approval): free. Its
    // edit asks the model for one post and charges, on the plan that writes them.
    routes: ["posts/generate", "posts/[id]", "posts/[id]/edit", "posts/[id]/image", "posts/month", "posts/[id]/versions"],
    charges: true,
    enforcedIn: "src/app/api/posts/generate/route.ts",
    enforcedSymbol: 'accountHasCapability(await resolveEffectivePlanSlug(user), "posts"',
    cell: (p) => boolCell(p.capabilities.posts),
  },
  {
    // V6 #1. THE SAME METER AS VOICE, ON PURPOSE — the same Whisper
    // seconds at the same price, so `enforcedIn` names the same function.
    // A second monthly allowance for meetings would be a second uncapped
    // way to spend the owner's money on one API, and the consequence of
    // sharing is stated rather than hidden: Starter's 30 minutes is one
    // long meeting or two short ones.
    id: "meetings",
    group: "make",
    minPlan: "starter",
    sidebar: ["/dashboard/meetings"],
    pages: ["meetings"],
    routes: [
      "meetings/transcribe",
      "meetings/[id]",
      "meetings/[id]/analyse",
      "meetings/[id]/actions",
      // A goal from the meeting's actions (package 17): no model, no charge.
      "meetings/[id]/goal", "meetings/[id]/contact",
      // Κομμάτι 4, "Remind me": no model, no charge — a time the person
      // picked, and the cron that sends it (same shape as cron/lead-reminders).
      "meetings/[id]/actions/[actionId]/remind",
      // The approved screen (2027-01-06): an action ticked, and the minutes as a
      // document of the person's own. No model, no charge.
      "meetings/[id]/actions/[actionId]",
      "meetings/[id]/document",
      "meetings/search",
      "cron/meeting-action-reminders",
      // Κομμάτι 6, a question about one meeting: settles under the same
      // feature the meeting's own analysis does (lib/billing/margin-policy.ts).
      "meetings/[id]/ask",
    ],
    charges: true,
    enforcedIn: "src/lib/voice/voice-pricing.ts",
    enforcedSymbol: "voiceMinutesForPlan",
    // A CHECK OR A CROSS, not the minute count — the row above already
    // says how many minutes a plan gets, and printing the same number
    // twice is two places for it to drift.
    cell: (p) => (voiceMinutesForPlan(p.slug) > 0 ? { type: "check" } : { type: "cross" }),
  },
  {
    id: "voiceMinutes",
    group: "make",
    minPlan: "starter",
    sidebar: ["/dashboard/voice"],
    pages: ["voice"],
    routes: ["voice/transcribe", "voice/speak", "voice/usage", "voice/live/start", "voice/live/tick", "voice/live/end", "cron/voice-live-sweep"],
    charges: true,
    enforcedIn: "src/lib/voice/voice-pricing.ts",
    enforcedSymbol: "voiceMinutesForPlan",
    // THE FIRST OF THE TWO THE PRICING PAGE HAD NEVER MENTIONED.
    // api/voice/transcribe refuses with `not_included` at 0 minutes and
    // `out_of_minutes` at the cap; neither sentence had a number a buyer
    // could have read beforehand.
    cell: (p, locale, words) =>
      unitCell(voiceMinutesForPlan(p.slug), locale, words.minutesPerMonth),
  },

  // === ASK ===========================================================
  {
    id: "aiChat",
    group: "ask",
    minPlan: "free",
    sidebar: ["/dashboard/chat"],
    // `chats` (the list of every conversation) and
    // `conversations/search` (the half of its search that has to ask the
    // server, because the messages are not on the page) belong to Chat
    // and to no plan of their own: reading and tidying what you already
    // said is not a feature anybody is sold. minPlan stays `free` and
    // `charges` stays about the MESSAGES, which is what costs.
    pages: ["chat", "chats"],
    routes: ["chat", "chat/app", "chat/private", "chat/keep", "chat/messages/[id]/rating", "conversations/[id]", "conversations/search"],
    charges: true,
    enforcedIn: "src/app/api/chat/route.ts",
    enforcedSymbol: "resolveEffectivePlan",
    cell: () => ({ type: "check" }),
  },
  {
    id: "freeChatMessages",
    group: "ask",
    minPlan: "free",
    charges: false,
    enforcedIn: "src/lib/billing/free-chat.ts",
    enforcedSymbol: "freeChatAllowance",
    cell: (p, locale) => countCell(freeChatAllowance(p.slug), locale),
  },
  {
    id: "chatMemory",
    group: "ask",
    minPlan: "free",
    charges: false,
    capability: "chatMemoryLimit",
    enforcedIn: "src/app/api/chat/route.ts",
    enforcedSymbol: "plan.capabilities.chatMemoryLimit",
    cell: (p, locale) => countCell(p.capabilities.chatMemoryLimit, locale),
  },
  {
    id: "chatPins",
    group: "ask",
    minPlan: "free",
    charges: false,
    enforcedIn: "src/lib/chat/pin-limits.ts",
    enforcedSymbol: "pinLimitFor",
    // THE SECOND ONE THE PRICING PAGE HAD NEVER MENTIONED. Enforced in
    // api/conversations/[id] since it was written.
    cell: (p, locale) => countCell(pinLimitFor(p.slug), locale),
  },
  {
    id: "deepResearch",
    group: "ask",
    minPlan: "starter",
    sidebar: ["/dashboard/deep-research", "/dashboard/research"],
    pages: ["deep-research"],
    routes: [
      "research",
      "research/[id]",
      "research/[id]/run",
      "research/[id]/cancel",
      "research/[id]/continue",
      "research/[id]/pdf",
      // One section changed with words: no new search, charged by what is sent.
      "research/[id]/edit",
      // The report as a document, and which of its sources still open: free.
      "research/[id]/document",
      "research/[id]/links",
    ],
    charges: true,
    enforcedIn: "src/lib/files/limits.ts",
    enforcedSymbol: "maxResearchRunsForPlan",
    cell: (p, locale) => countCell(maxResearchRunsForPlan(p.slug), locale),
  },
  {
    id: "predictions",
    group: "ask",
    minPlan: "growth",
    capability: "predictions",
    sidebar: ["/dashboard/predictions"],
    pages: ["predictions"],
    routes: ["insights", "insights/[id]", "insights/generate"],
    charges: true,
    enforcedIn: "src/app/api/insights/generate/route.ts",
    enforcedSymbol: 'accountHasCapability(await resolveEffectivePlanSlug(user), "predictions"',
    cell: (p) => boolCell(p.capabilities.predictions),
  },
  {
    id: "askYourData",
    group: "ask",
    minPlan: "free",
    sidebar: ["/dashboard/data-analysis"],
    pages: ["data-analysis"],
    routes: [
      "records/ask",
      "files/ask", "files/[id]/scan",
      "data-analysis/upload",
      "data-analysis/[id]/analyse",
      // What the analysis will hold, quoted before (a flow's step, package 36).
      "data-analysis/[id]/price",
      "data-analysis/[id]/ask",
      "data-analysis/[id]/export",
      // The answers as a file, a document or a deck: nothing is asked again.
      "data-analysis/[id]/report",
      "import/csv/analyse",
      "import/csv/apply",
      "import/paste",
      "import/file",
      "search",
      "entity-links/suggest",
    ],
    charges: true,
    enforcedIn: "src/app/api/records/ask/route.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "check" }),
  },
  {
    id: "customAiPersona",
    group: "ask",
    minPlan: "ultimate",
    charges: false,
    capability: "customAiPersona",
    enforcedIn: "src/app/api/chat/route.ts",
    enforcedSymbol: "plan.capabilities.customAiPersona",
    cell: (p) => boolCell(p.capabilities.customAiPersona),
  },

  // === RUN ===========================================================
  {
    id: "aiAgents",
    group: "run",
    minPlan: "starter",
    sidebar: ["/dashboard/agents", "/dashboard/marketplace"],
    pages: ["agents", "marketplace"],
    routes: [
      "agents",
      "agents/[id]",
      "agents/[id]/run",
      "agents/build",
      "agents/templates",
      "agents/templates/adopt",
      "agents/templates/share",
      "agents/approvals",
      "agents/tools",
      "cron/agent-runs",
      "cron/agent-batches",
      "cron/scheduled-runs",
    ],
    charges: true,
    capability: "maxAiAgents",
    enforcedIn: "src/lib/agents/agent-limits.ts",
    enforcedSymbol: "capabilities.maxAiAgents",
    cell: (p, locale) => countCell(maxAgentsForPlan(p.slug), locale),
  },
  {
    id: "automation",
    group: "run",
    minPlan: "free",
    sidebar: ["/dashboard/automation"],
    charges: true,
    routes: [
      "automations/create",
      "delivery-channels",
      "transitions/detect",
      "transitions/record",
      // Automations as boxes (package 30): the same feature, charged the
      // same way, drawn in the shell.
      "automations/flows",
      // Ready-made automations (package 31, 2026-11-05): one press writes
      // the rows, no model call and nothing held — the route's own
      // comment says so (src/app/api/automations/templates/route.ts).
      "automations/templates",
      // What worked for somebody, given to others with their yes and the owner's (2027-01-02, docs/QUEUE.md E.8).
      "templates/offer",
      "automations/flows/[id]",
      "automations/flows/[id]/change",
      "automations/flows/[id]/undo",
      "automations/flows/[id]/active",
      "automations/flows/[id]/run",
      "automations/flows/[id]/runs",
      "automations/runs/[runId]/approve",
      "automations/runs/[runId]/cancel",
      "automations/events",
      "cron/automation-flows",
    ],
    enforcedIn: "src/app/api/automations/create/route.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "check" }),
  },
  {
    id: "notes",
    group: "organise",
    minPlan: "free",
    sidebar: [],
    pages: ["notes"],
    charges: false,
    routes: ["notes", "notes/[id]"],
    enforcedIn: "src/app/dashboard/notes/page.tsx",
    enforcedSymbol: "isFeatureOn",
    cell: () => ({ type: "check" }),
  },
  {
    id: "pilot",
    group: "run",
    minPlan: "free",
    // The sidebar's Pilot row opens IOWork, where Pilot lives since 2026-12-03.
    sidebar: ["/dashboard/iowork"],
    pages: ["pilot"],
    // What the rules know is free; the fallback that asks a model for an
    // address (api/pilot/plan) reserves and settles like text-actions.
    charges: true,
    routes: ["pilot/plan"],
    enforcedIn: "src/lib/pilot/plan-words.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "check" }),
  },
  {
    id: "backgroundJobs",
    group: "run",
    minPlan: "free",
    charges: false,
    routes: ["jobs", "jobs/[id]", "jobs/[id]/cancel", "jobs/[id]/consume", "jobs/[id]/continue", "work/stop"],
    enforcedIn: "src/app/api/jobs/route.ts",
    enforcedSymbol: "export",
    cell: () => ({ type: "check" }),
  },

  // === SEE ===========================================================
  {
    id: "businessLogs",
    group: "see",
    minPlan: "free",
    sidebar: [
      "/dashboard",
      "/dashboard/overview",
      "/dashboard/activity",
      "/dashboard/records",
      "/dashboard/timeline",
      "/dashboard/content",
      "/dashboard/products",
      "/dashboard/learning",
      "/dashboard/competitors",
      "/dashboard/decisions",
      "/dashboard/feedback",
      "/dashboard/finance",
      "/dashboard/sales",
      "/dashboard/trading",
      "/dashboard/analytics",
      "/dashboard/trading-journal",
      "/dashboard/product-workflow",
      "/dashboard/trading-workflow",
      "/dashboard/campaigns",
      "/dashboard/favorites",
    ],
    pages: [
      "",
      "[module]",
      "overview",
      // What Home carried until the design of 2026-10-04 made it one block.
      "activity",
      // The full tool list, drawn as a grid since the rail replaced the
      // sidebar's 26 rows (2026-10-02) — a map of the product, free on
      // every plan like the overview that leads to it.
      "tools",
      "records",
      "timeline",
      "trading-journal",
      "product-workflow",
      "trading-workflow",
      "campaigns",
      "favorites",
    ],
    routes: [
      "modules/create",
      "favorites/toggle",
      "home/seen",
      "achievements/check",
      "trading/rules",
      "trading/guardian",
      "trading/[id]",
      "templates/apply",
      "sample-data",
      "nav/track",
      "nav/recent-tools",
      "cron/nav-retention",
      // Finances and Sales (package 18): a sentence read by code, a stage
      // moved, a reminder sent. No model, no charge.
      "finance/quick",
      "finance/month",
      "finance/month/export",
      "finance/ahead",
      "sales/[id]",
      "sales/[id]/stage",
      "sales/[id]/message",
      "cron/lead-reminders",
    ],
    charges: true,
    enforcedIn: "src/lib/modules.ts",
    enforcedSymbol: "minPlanSlug",
    cell: () => ({ type: "check" }),
  },
  {
    id: "buildLogs",
    group: "see",
    minPlan: "starter",
    // THE TRACKING LOGS WITH A REAL PAYWALL ON THEM, and the paywall is
    // the reason this is not folded into businessLogs above: websites,
    // images and videos are Starter+ and apps is Growth+, enforced in
    // components/modules/build-module-page.tsx via minPlanSlug. Four
    // pages nobody had ever listed as a paid thing.
    sidebar: ["/dashboard/images", "/dashboard/videos", "/dashboard/apps"],
    pages: ["images", "videos", "apps"],
    charges: false,
    enforcedIn: "src/lib/build-modules.ts",
    enforcedSymbol: "minPlanSlug",
    cell: (p) => boolCell(p.slug !== "free"),
  },
  {
    id: "aiMemory",
    group: "see",
    minPlan: "starter",
    // TWO PAGES, ONE OF THEM A GRAVESTONE. /dashboard/memory is now a
    // permanent redirect — the name moved when the two features that
    // shared it were split — and it is claimed here so the gate does not
    // report an unclaimed page for a route that exists only to keep a
    // bookmark working.
    sidebar: ["/dashboard/ai-memory"],
    pages: ["ai-memory", "memory"],
    // THE SWITCHES BELONG TO THE SCREEN THEY ARE ON — V6 #2. One route,
    // which writes memory_disabled_surfaces onto the user. It charges
    // nothing and reaches no provider: it is a preference, and it is
    // claimed here rather than given a row of its own because a buyer
    // comparing plans is choosing whether the product remembers, not
    // whether it has a settings endpoint.
    // Same reasoning again for memory/contacts (the 2026-11-07 market
    // round, docs/QUEUE.md «ΤΟ MOAT»): it reads business_contacts,
    // charges nothing and reaches no provider, behind its own switch
    // "business-contact-memory" — a buyer is choosing whether the
    // product remembers, not comparing read endpoints.
    // memory/import (2026-12-22, behind "memory-import") is the one that
    // charges: reading a memory brought from another assistant is a model
    // call, priced before like every other; saving the ticked lines is free.
    routes: ["memory/surfaces", "memory/contacts", "memory/import"],
    charges: true,
    capability: "aiMemory",
    enforcedIn: "src/app/dashboard/ai-memory/page.tsx",
    enforcedSymbol: 'accountHasCapability(planSlug, "aiMemory"',
    cell: (p) => boolCell(p.capabilities.aiMemory),
  },
  {
    id: "recordSearch",
    group: "see",
    minPlan: "starter",
    capability: "recordSearch",
    // SPLIT FROM aiMemory, and the split is why it needs its own row:
    // this searches the account's OWN RECORDS across every module, and
    // AI Memory is what the chat has remembered about the person. They
    // shared a URL and a name until main separated them; sharing a
    // capability afterwards would mean moving one tier silently moved
    // the other.
    sidebar: ["/dashboard/search"],
    pages: ["search"],
    charges: false,
    enforcedIn: "src/app/dashboard/search/page.tsx",
    enforcedSymbol: 'accountHasCapability(planSlug, "recordSearch"',
    cell: (p) => boolCell(p.capabilities.recordSearch),
  },
  {
    id: "files",
    group: "see",
    minPlan: "free",
    sidebar: ["/dashboard/files"],
    pages: ["files"],
    routes: [
      "files",
      "files/upload",
      "files/register",
      "files/[id]",
      "files/[id]/download",
      "files/[id]/view",
      "files/collections",
      "files/collections/[id]",
    ],
    charges: false,
    // NOT A CHARGING FEATURE. Uploading and reading a file spends no
    // credits — asking a QUESTION about one does, and that route belongs
    // to `askYourData`. The gate measures this rather than believing it.
    enforcedIn: "src/lib/files/limits.ts",
    enforcedSymbol: "maxFilesForPlan",
    cell: (p, locale) => countCell(maxFilesForPlan(p.slug), locale),
    unlimitedProof: {
      enforcedIn: "src/lib/files/limits.ts",
      // AN UNLIMITED COUNT INSIDE A FINITE SPACE. Ultimate and Enterprise
      // may create any number of files and still cannot exceed the
      // storage row, which is 50 GB for both — so the word is only
      // allowed here because `storage` is a row in the same table.
      alsoBoundedBy: ["storage"],
      // THE ROUTES DELEGATE. api/files/upload and api/files/register both
      // hand off to lib/files/ingest.ts, which is where the cap is read
      // and refused; naming the routes here made the gate report a
      // missing accessor that was one call away. Named at the place that
      // enforces, not at the place that is asked.
      routes: ["src/lib/files/ingest.ts"],
    },
  },
  {
    id: "storage",
    group: "see",
    minPlan: "free",
    charges: false,
    enforcedIn: "src/lib/files/limits.ts",
    enforcedSymbol: "maxStorageBytesForPlan",
    // NEVER "unlimited": storage is the one resource that bills every
    // month whether anybody reads it or not, and DEFAULT_STORAGE_LIMITS
    // says so in its own comment.
    cell: (p, locale) => ({ type: "value", text: formatStorage(maxStorageBytesForPlan(p.slug), locale) }),
  },

  // === ORGANISE ======================================================
  {
    id: "projects",
    group: "organise",
    minPlan: "free",
    sidebar: ["/dashboard/projects"],
    pages: ["projects", "projects/[id]"],
    // Flows (package 36) make the project and file each result in it, under
    // the same project cap; each step is charged by its own tool.
    // projects/[id] (2026-10-22): name, goal, status and the two colours —
    // no credit cost, no plan gate, the same free routes as the rest.
    // projects/[id]/share (Κομμάτι 7, 2026-10-28): the read-only link and
    // its revoke — also free, no plan gate, same reason: this is the
    // project the account already owns, not a new thing being sold.
    routes: ["projects", "projects/[id]", "projects/[id]/members", "projects/[id]/share", "flows", "flows/[id]/steps"],
    charges: false,
    enforcedIn: "src/app/api/projects/route.ts",
    enforcedSymbol: "maxProjectsForPlan",
    cell: (p, locale) => countCell(maxProjectsForPlan(p.slug), locale),
    unlimitedProof: {
      enforcedIn: "src/lib/projects/project-limits.ts",
      // Professional up is genuinely unbounded: a project is a row and a
      // set of entity_links edges, and nothing else in the product caps
      // how many an account may own. The list PAGE stops at 500 rows and
      // says so, which is `listRowsShown` — a display cap, not a
      // ceiling on creation, so it is not named as a bound here.
      alsoBoundedBy: [],
      routes: ["src/app/api/projects/route.ts"],
    },
  },
  {
    id: "missionControl",
    group: "organise",
    minPlan: "free",
    sidebar: ["/dashboard/mission", "/dashboard/reflection"],
    pages: ["mission", "reflection"],
    routes: [
      "goals/today",
      "goals/plan",
      "goals/month",
      "goals/measure",
      "mission/plan",
      "mission/review",
      "mission/schedule-step",
      "mission/[id]",
      "mission/[id]/steps",
      "mission/[id]/pdf",
      "reflection/generate",
      "weekly-digest",
    ],
    charges: true,
    enforcedIn: "src/app/api/mission/plan/route.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "check" }),
  },
  {
    id: "teamCollaboration",
    group: "organise",
    minPlan: "professional",
    sidebar: ["/dashboard/team"],
    pages: ["team"],
    routes: ["team/invite", "team/remove", "team/space", "team/join", "team/copy", "team/picture", "team/comments", "team/write", "team/thing"],
    charges: false,
    capability: "teamCollaboration",
    enforcedIn: "src/app/api/team/invite/route.ts",
    enforcedSymbol: "capabilities.teamCollaboration",
    cell: (p) => boolCell(p.capabilities.teamCollaboration),
  },
  {
    id: "teamMembers",
    group: "organise",
    minPlan: "professional",
    charges: false,
    enforcedIn: "src/app/api/team/invite/route.ts",
    enforcedSymbol: "maxSeatsForPlan",
    // THE PLAN'S CEILING, which did not exist until 2026-09-13: a
    // Professional account could buy twenty seats and have twenty
    // members, so Professional and Ultimate were the same feature at
    // two prices. Five and unbounded now, refused in the route.
    cell: (p, locale) => countCell(maxSeatsForPlan(p.slug), locale),
    unlimitedProof: {
      enforcedIn: "src/lib/team/seat-limits.ts",
      // Ultimate and Enterprise are unbounded AND included — there is no
      // second ceiling, because there is no per-seat charge to run out
      // of. On Professional the paid seat count bounds it and that is
      // the row below.
      alsoBoundedBy: [],
      routes: ["src/app/api/team/invite/route.ts"],
    },
  },
  {
    id: "teamSeatsAddOn",
    group: "organise",
    minPlan: "professional",
    charges: false,
    enforcedIn: "src/lib/billing/plans.ts",
    enforcedSymbol: "TEAM_SEAT_PRICE",
    cell: (p, _locale, words) => {
      if (!p.hasTeamSeats) return { type: "cross" };
      if (p.teamSeatsIncluded) return { type: "value", text: words.included };
      return { type: "value", text: words.perSeat };
    },
  },
  {
    id: "integrations",
    group: "organise",
    minPlan: "starter",
    sidebar: ["/dashboard/integrations"],
    pages: ["integrations"],
    routes: [
      "integrations/[provider]",
      "integrations/[provider]/connect",
      "integrations/[provider]/callback",
      // Telegram is a connection on this same screen but not an OAuth
      // provider (src/components/integrations/telegram-connect.tsx says
      // why it is not in PROVIDERS). It charges nothing: connecting a chat
      // and disconnecting it are both free.
      "telegram/link",
      // What is written to the bot arrives here; an answer is a Chat message and is
      // charged as one, by lib/telegram/answer.ts.
      "telegram/webhook",
    ],
    charges: false,
    enforcedIn: "src/lib/integrations/limits.ts",
    enforcedSymbol: "maxIntegrationsForPlan",
    cell: (p, locale) => countCell(maxIntegrationsForPlan(p.slug), locale),
    unlimitedProof: {
      enforcedIn: "src/lib/integrations/limits.ts",
      // The per-hour READ ceiling is a separate resource and its own row.
      alsoBoundedBy: ["integrationReadsPerHour"],
      routes: ["src/app/api/integrations/[provider]/connect/route.ts"],
    },
  },
  // «Τα δικά μου» (2026-10-22, the owner's message after #332): a
  // read-only aggregator over the account's own rows across every
  // tool — Library's 7 sources plus chat, coding, finance, sales and
  // trading. Browsing, reading a selected row's own details (Κομμάτι 4,
  // 2026-10-28) and deleting its own sessions cost nothing; only asking a
  // question in words reserves credits, the same shape as
  // Coding's own "coding/run" above. No sidebar row; its square is the
  // first of the final All tools grid (lib/nav/all-tools.ts), open to
  // everyone since 2026-10-23, and not sold as a plan row yet, the same
  // reason Games below is not sold yet either.
  {
    id: "myStuff",
    group: "organise",
    minPlan: "free",
    notSold:
      "open to everyone since 2026-10-23 (no switch); the plan tier is the owner's to confirm, " +
      "so it is published as a row when he does",
    pages: ["my-stuff"],
    routes: ["my-stuff/ask", "my-stuff/browse", "my-stuff/sessions/[id]", "my-stuff/details", "my-stuff/preview", "origin"],
    charges: true,
    enforcedIn: "src/app/api/my-stuff/ask/route.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "check" }),
  },
  // REBUILD (Phase 2 of the final All tools grid, 2026-10-27): describe an
  // app, or point at a public page of one you like, and get your own
  // working version — planned in boxes, written as one file, changed with
  // words, every version kept, downloaded as a file. Planning, writing and
  // changing reserve credits (lib/rebuild/charge.ts); choosing a version
  // back and downloading cost nothing. Open to every plan — the Free plan
  // can keep one app (lib/rebuild/limits.ts) — and NOT SOLD AS A ROW YET:
  // the allowance per plan is a number the owner has not confirmed, and a
  // row he has not confirmed is the lie this file exists to stop.
  {
    id: "rebuild",
    group: "make",
    minPlan: "free",
    notSold:
      "open to everyone since 2026-10-27 (no switch; a Free account may keep one app); the allowance " +
      "per plan is the owner's to confirm, so it is published as a row when he does",
    pages: ["rebuild"],
    routes: ["rebuild", "rebuild/features", "rebuild/[id]", "rebuild/[id]/download"],
    charges: true,
    enforcedIn: "src/lib/rebuild/charge.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "check" }),
  },
  // CONNECT BY ADDRESS (Phase 2 of the final All tools grid, 2026-10-26): an
  // app that speaks MCP over HTTPS, connected by its address with an optional
  // token. Connecting, listing, refreshing and removing cost nothing; only
  // turning a request into a tool call reserves credits (the model call —
  // the app's own call is free), the same shape as My Stuff's ask. Open to
  // every plan (a Free account may connect one, lib/mcp/limits.ts) and NOT
  // SOLD AS A ROW YET: the allowance per plan is a number the owner has not
  // confirmed, and a row he has not confirmed is the lie this file exists
  // to stop.
  {
    id: "mcpApps",
    group: "organise",
    minPlan: "free",
    notSold:
      "open to every plan since 2026-10-26 (a Free account may connect one app, src/lib/mcp/limits.ts); " +
      "the per-plan allowance is published as a row when the owner confirms the numbers",
    routes: ["mcp", "mcp/[id]", "mcp/[id]/refresh", "mcp/[id]/run", "mcp/[id]/call", "mcp/oauth/start", "mcp/oauth/callback", "mcp/oauth/client"],
    charges: true,
    enforcedIn: "src/app/api/mcp/[id]/run/route.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "check" }),
  },
  {
    id: "notifications",
    group: "organise",
    minPlan: "free",
    charges: false,
    routes: ["notifications", "notifications/channels", "push/subscribe", "n/[id]"],
    enforcedIn: "src/app/api/notifications/route.ts",
    enforcedSymbol: "export",
    cell: () => ({ type: "check" }),
  },

  // === PAYMENTS (Ionexa Payments, 2026-11-11) =======================
  {
    id: "ionexaPayments",
    group: "organise",
    minPlan: "starter",
    sidebar: ["/dashboard/payments"],
    pages: ["payments"],
    routes: [
      "payments/connect",
      "payments/products",
      "payments/balance",
      "payments/payout",
      "payments/subscriptions",
      "payments/analytics",
      "payments/invoices",
      "payments/coupons",
      "payments/payment-links",
      "payments/portal",
      "payments/checkout",
      "payments/dashboard-link",
      "pay/[productId]",
    ],
    charges: false,
    enforcedIn: "src/lib/payments/connect.ts",
    enforcedSymbol: "paymentsConfigured",
    cell: (p) => (p.slug === "free" ? { type: "cross" } : { type: "check" }),
  },

  // === LIMITS ========================================================
  {
    id: "creditsPerMonth",
    group: "limits",
    minPlan: "free",
    charges: false,
    routes: [
      "credits/balance",
      "credits/transactions",
      "credits/checkout",
      "cron/monthly-credits",
      "cron/reset-credits",
      "cron/billing-retries",
      "billing/overage",
      "billing/addons",
      "billing/business-inputs",
      "billing/cancel",
      "billing/resume",
      "billing-portal",
      "checkout",
      "webhooks/stripe",
      "affiliate",
      "affiliate/connect",
      "cron/affiliate-payouts",
    ],
    pages: ["affiliate"],
    sidebar: ["/dashboard/affiliate"],
    enforcedIn: "src/lib/billing/credits.ts",
    enforcedSymbol: "grantCredits",
    cell: (p, locale, words) => ({
      type: "value",
      text: p.monthlyCredits === "custom" ? words.custom : formatCount(p.monthlyCredits, locale),
    }),
  },
  {
    id: "listRowsShown",
    group: "limits",
    minPlan: "free",
    charges: false,
    enforcedIn: "src/lib/record-cap.ts",
    enforcedSymbol: "RECORD_CAP",
    // THE SAME NUMBER ON EVERY PLAN, and a row rather than a footnote
    // because a list that stops at 500 is a thing a customer meets.
    cell: (_p, locale) => countCell(RECORD_CAP, locale),
  },
  {
    id: "agentRunsPerHour",
    group: "limits",
    minPlan: "starter",
    charges: false,
    enforcedIn: "src/lib/agents/agent-limits.ts",
    enforcedSymbol: "maxAgentRunsPerHour",
    cell: (p, locale, words) => {
      if (maxAgentsForPlan(p.slug) <= 0) return { type: "cross" };
      return unitCell(maxAgentRunsPerHour(), locale, words.perHour);
    },
  },
  {
    id: "fileUploadsPerHour",
    group: "limits",
    minPlan: "free",
    charges: false,
    enforcedIn: "src/lib/files/limits.ts",
    enforcedSymbol: "maxUploadsPerHour",
    cell: (_p, locale, words) => unitCell(maxUploadsPerHour(), locale, words.perHour),
  },
  {
    id: "fileQuestionsPerHour",
    group: "limits",
    minPlan: "free",
    charges: false,
    enforcedIn: "src/lib/files/limits.ts",
    enforcedSymbol: "maxFileQuestionsPerHour",
    cell: (_p, locale, words) => unitCell(maxFileQuestionsPerHour(), locale, words.perHour),
  },
  {
    id: "integrationReadsPerHour",
    group: "limits",
    minPlan: "starter",
    charges: false,
    enforcedIn: "src/lib/integrations/limits.ts",
    enforcedSymbol: "maxIntegrationReadsPerHour",
    cell: (p, locale, words) => {
      if (maxIntegrationsForPlan(p.slug) <= 0) return { type: "cross" };
      return unitCell(maxIntegrationReadsPerHour(), locale, words.perHour);
    },
  },
  {
    id: "siteEditsPerDay",
    group: "limits",
    minPlan: "starter",
    charges: false,
    enforcedIn: "src/lib/publishing/publish-limits.ts",
    enforcedSymbol: "MAX_LIVE_EDITS_PER_SITE_PER_DAY",
    cell: (p, locale, words) => {
      if (maxPublishedSitesForPlan(p.slug) <= 0) return { type: "cross" };
      return unitCell(MAX_LIVE_EDITS_PER_SITE_PER_DAY, locale, words.perDay);
    },
  },
  {
    id: "siteVersionsKept",
    group: "limits",
    minPlan: "starter",
    charges: false,
    enforcedIn: "src/lib/publishing/publish-limits.ts",
    enforcedSymbol: "MAX_SITE_VERSIONS",
    cell: (p, locale) => {
      if (maxPublishedSitesForPlan(p.slug) <= 0) return { type: "cross" };
      return countCell(MAX_SITE_VERSIONS, locale);
    },
  },
  {
    id: "websiteImageStorage",
    group: "limits",
    minPlan: "starter",
    charges: false,
    routes: ["websites/storage-usage", "cron/website-storage-cleanup"],
    enforcedIn: "src/lib/websites/storage-quota.ts",
    enforcedSymbol: "storageLimitBytes",
    // A SEPARATE ALLOWANCE FROM `storage` ABOVE, and the third per-plan
    // ceiling that had never appeared on the pricing page in any
    // language: 50 MB on Free up to 100 GB on Enterprise, for the
    // reference photographs a site is generated from.
    //
    // HOW STRONGLY IT IS ENFORCED, stated rather than implied, because
    // the honest answer is "weakly": the browser asks
    // /api/websites/storage-usage and refuses the batch before
    // uploading (website-builder-workspace.tsx, which calls it ADVISORY
    // in its own comment), storage RLS still lets a determined user
    // write into their own folder, and what bounds growth for real is
    // api/cron/website-storage-cleanup. Published as the capacity an
    // account is given, which is true, and not as a wall.
    cell: (p, locale) => {
      if (!p.capabilities.websiteBuilder) return { type: "cross" };
      return { type: "value", text: formatStorage(STORAGE_LIMIT_BYTES[p.slug] ?? 0, locale) };
    },
  },
  {
    id: "voiceClipLength",
    group: "limits",
    minPlan: "starter",
    charges: false,
    enforcedIn: "src/lib/voice/voice-pricing.ts",
    enforcedSymbol: "MAX_CLIP_SECONDS",
    // TWO MINUTES PER RECORDING, and it is here because it is the limit
    // a person meets first: the monthly minutes above say how much voice
    // a month holds, this says how long one press of the button may be.
    // DERIVED FROM THE CEILING, not typed as "2". MAX_CLIP_SECONDS is
    // 120 today; a row that says 2 and a recorder that stops at 90
    // seconds is the shape this whole file exists to make impossible.
    cell: (p, locale) => {
      if (voiceMinutesForPlan(p.slug) <= 0) return { type: "cross" };
      return countCell(Math.round(MAX_CLIP_SECONDS / 60), locale);
    },
  },

  // === SUPPORT =======================================================
  {
    id: "helpCentre",
    group: "support",
    minPlan: "free",
    sidebar: ["/help"],
    charges: false,
    enforcedIn: "src/app/help/page.tsx",
    enforcedSymbol: "export default",
    // EVERY PLAN, AND THAT IS THE WHOLE SUPPORT STORY. Four per-plan
    // support tiers were sold once with no support channel behind any of
    // them; pricing-truth.test.mjs keeps all four deleted. This row is
    // what the product actually has, on every plan, so the absence is
    // stated rather than left as a gap somebody fills with a promise.
    cell: () => ({ type: "check" }),
  },
  {
    id: "contactSupport",
    group: "support",
    minPlan: "free",
    charges: false,
    routes: ["contact", "client-error", "security-check-log", "pwa/telemetry"],
    enforcedIn: "src/app/api/contact/route.ts",
    enforcedSymbol: "export async function POST",
    cell: () => ({ type: "check" }),
  },
  {
    id: "accountAndPrivacy",
    group: "support",
    minPlan: "free",
    sidebar: ["/dashboard/settings"],
    pages: ["settings"],
    routes: [
      "account/export",
      "delete-account/request",
      "delete-account/confirm",
      // Deferred deletion (switch "deferred-deletion"): Settings' status
      // and cancel, the emailed cancel link, and the daily cron that
      // carries out a deletion once its grace period has ended.
      "delete-account/status",
      "delete-account/cancel",
      "cron/execute-deletions",
      "onboarding",
      "signup",
      "auth/login",
      "auth/device-check",
      // A second code at the sign-in, for whoever turns it on (2027-01-02, docs/QUEUE.md SA3). In every plan: safety is not sold.
      "account/second-step",
      "auth/resend-confirmation",
      "health",
      // «Μόνο Ευρώπη» (agent/mistral, 2026-11-07): a privacy-shaped
      // account setting — which region may serve this account's AI
      // calls — same free, no-charge shape as every other row here.
      "settings/eu-only",
    ],
    charges: false,
    enforcedIn: "src/app/api/account/export/route.ts",
    enforcedSymbol: "export",
    cell: () => ({ type: "check" }),
  },

  // === DECLARED, NOT BUILT ===========================================
  //
  // A TIER DECIDED NOW, A ROW WITHHELD UNTIL IT WORKS. None of these
  // four exists: there is no custom_domain column and no certificate
  // issuance, no api_keys table and no key-authenticated route, no
  // private listing flag on the marketplace, and no support channel
  // with a clock on it. The tier is written down so that the day one
  // lands the decision is already made and made cold.
  //
  // scripts/tests/plan-enforcement.test.mjs holds both halves: the row
  // is not on the pricing page, and NOTHING may read the capability.
  // The second half is what makes the flag come off — enforce it and
  // the build goes red until the row is published.
  // THE IMAGE TOOL (MASTER 16, package 19). Starter and up — the tier the
  // Images page already carries (buildLogs above, lib/build-modules.ts) —
  // enforced in every image route before anything is spent. NOT A ROW YET,
  // and not `notBuilt` either, because it is built (pricing-truth holds a
  // held tier with routes to publishing it): open to everyone since
  // 2026-10-23 (no switch), but no picture is made without the provider's
  // key (NEEDS 5) and its square on All tools is drawn only when the key is
  // there. A row a buyer cannot have is the lie this file exists to stop,
  // so it is published when the owner has the key in and confirms the tier
  // (docs/NEEDS-FROM-ELIAS.md, 38).
  {
    id: "imageStudio",
    group: "make",
    minPlan: "starter",
    routes: ["images/generate", "images/design", "images/[id]/edit", "images/[id]/full", "images/[id]/download", "images/[id]", "images/pictures", "images/[id]/change", "images/brand"],
    charges: true,
    notSold:
      "open to everyone since 2026-10-23 but no picture is made until the image provider's key " +
      "is set (NEEDS 5); published as a row when the key is in and the owner confirms the tier",
    enforcedIn: "src/lib/images/image-access.ts",
    enforcedSymbol: "planMeetsMinimum(plan?.slug ?? \"free\", IMAGE_MIN_PLAN)",
    cell: (p) => boolCell(p.slug !== "free"),
  },
  // THE DOCUMENT WRITER (MASTER 16, package 14): a document from a
  // description, and one paragraph of it changed with words. Starter and
  // up — the tier of Slides and Posts, the other tools that write from a
  // description — enforced in both routes before anything is spent
  // (lib/documents/writer-access.ts). Open to everyone since 2026-10-23
  // (no switch). NOT A ROW YET: the tier is the owner's to confirm, and a
  // row the owner has not confirmed is the lie this file exists to stop.
  // SHEETS FROM WORDS (the owner's «28. SHEETS», 2026-12-17): a table built
  // or changed by description. Behind the "sheets-tool" switch; no plan
  // tier yet — that is the owner's to set when he opens it.
  {
    id: "sheetBuilder",
    group: "make",
    minPlan: "free",
    routes: ["sheets/build", "sheets", "sheets/[id]", "sheets/open"],
    charges: true,
    notSold:
      "behind the sheets-tool switch (src/app/api/sheets/build/route.ts); " +
      "published as a row when the owner opens Sheets and sets its tier",
    enforcedIn: "src/app/api/sheets/build/route.ts",
    enforcedSymbol: "isFeatureOn(\"sheets-tool\", user)",
    cell: () => ({ type: "check" }),
  },
  {
    id: "documentWriter",
    group: "make",
    minPlan: "starter",
    routes: ["documents/generate", "documents/[id]/edit", "team/comments/proposal"],
    charges: true,
    notSold:
      "open to everyone since 2026-10-23 (starter and up is enforced in src/lib/documents/writer-access.ts); " +
      "published as a row when the owner confirms the tier",
    enforcedIn: "src/lib/documents/writer-access.ts",
    enforcedSymbol: "planMeetsMinimum(plan?.slug ?? \"free\", DOCUMENT_WRITER_MIN_PLAN)",
    cell: (p) => boolCell(p.slug !== "free"),
  },
  // GAMES (MASTER 16, package 26): a game from a description, played in
  // the browser and changed with words. The Site's plan — a game is a page
  // of code written from a description, the Site's own work — enforced in
  // every games route before anything is spent (lib/games/game-access.ts).
  // OPEN TO EVERYONE since 2026-10-24 (the final All tools grid, "ALL
  // TOOLS: ΟΛΑ ΤΑ ΤΕΤΡΑΓΩΝΑ"): the switch games is gone, so this is now an
  // ordinary sold row like every other "make" capability.
  {
    id: "games",
    group: "make",
    minPlan: "starter",
    pages: ["games"],
    routes: ["games", "games/[id]", "games/[id]/download", "games/[id]/publish", "games/[id]/art"],
    charges: true,
    enforcedIn: "src/lib/games/game-access.ts",
    enforcedSymbol: 'accountHasCapability(plan?.slug ?? "free", "websiteBuilder", isAdmin)',
    cell: (p) => boolCell(p.capabilities.websiteBuilder),
  },
  // THE SEVEN COMING SOON TILES OF THE FINAL GRID (2026-10-24) and
  // Translate (diagnosed the same day: it is not a tool of its own yet,
  // only the Translate button inside Documents and the Site builder).
  // Each has a real page at its address — components/tools/coming-soon-
  // shell.tsx, field disabled, no provider call, no charge — so each
  // must still be claimed here; `notBuilt` with no `capability` is the
  // shape for exactly this (declared tiers for FUTURE enforcement, never
  // read by anything today — plan-enforcement.test.mjs only requires
  // that of a `notBuilt` entry that also carries `capability`, which
  // none of these do, since none is a PlanCapabilities field).
  {
    id: "apps",
    group: "make",
    minPlan: "starter",
    pages: ["app-builder", "app-builder/[id]"],
    routes: ["apps", "apps/[id]", "apps/[id]/records", "apps/[id]/publish", "apps/[id]/visitors", "app/[slug]/records"],
    charges: true,
    notSold: "Coming Soon (src/lib/nav/all-tools.ts, ready: false): being built piece by piece behind the switch 'apps-tool' (2026-10-24). The planner charges those it is open to, so `charges` is true; the tile stays Coming Soon, and the row unsold, until every piece passes. Published when ready flips to true.",
    enforcedIn: "src/lib/apps/charge.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "cross" }),
  },
  {
    id: "video",
    group: "make",
    minPlan: "starter",
    pages: ["video-studio"],
    routes: ["video/compose", "footage", "footage/[id]", "footage/[id]/change", "footage/[id]/shoot", "footage/[id]/pdf", "webhooks/footage", "cron/footage"],
    charges: true,
    notSold: "Built 2026-12-19 without a video provider (motion graphics from a storyboard, drawn and recorded in the browser), behind the switch 'video-tool'; filmed scene by scene since 2027-01-03 (FLUX 3.1 Video, src/lib/footage), behind 'video-stage'. Kept out of the price table until the owner opens it and decides what the row says.",
    enforcedIn: "src/app/dashboard/video-studio/page.tsx",
    enforcedSymbol: 'isFeatureOn("video-tool", user)',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "films",
    group: "make",
    minPlan: "starter",
    pages: ["films"],
    charges: false,
    notSold: "Built 2027-01-03 on Video's engine (src/lib/footage; its routes are Video's), behind the switches 'films-tool' and 'film-stage'. Kept out of the price table until the owner opens it and decides what the row says.",
    enforcedIn: "src/lib/nav/all-tools.ts",
    enforcedSymbol: 'href: "/dashboard/films", ready: true, switch: "films-tool"',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "editing",
    group: "make",
    minPlan: "starter",
    pages: ["editing"],
    routes: ["editing/watch", "editing/cut", "editing/subtitles"],
    charges: true,
    notSold: "Clips cut on the device built 2026-12-19 (free, nothing uploaded), behind the switch 'editing-tool'; what a video shows, read from its frames, added 2026-12-21 and charged on what it used; a person's background replaced and a 2× upscale, both on the device and free, added the same day. A whole montage on a timeline since 2027-01-05 (src/lib/editing/cut-plan.ts), behind 'edit-stage': by hand free, in words and for subtitles charged, and the file written on the device, so no server has to run ffmpeg. Kept out of the price table until the owner decides what the row says.",
    enforcedIn: "src/app/dashboard/editing/page.tsx",
    enforcedSymbol: 'isFeatureOn("editing-tool", user)',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "avatars",
    group: "make",
    minPlan: "starter",
    pages: ["avatars"],
    charges: false,
    notSold: "Built 2026-12-23 without an avatar provider, behind the switch 'avatars-tool': a drawn presenter whose mouth follows the person's recording, an audio file, or the studio voice (voice/speak, charged there, under the voice row); recorded into a video on the device, free; since 2027-01-04 an invented presenter who is filmed saying each line (FLUX 3.1 Video with the spoken line as its reference, src/lib/footage/make.ts; its routes are Audio's, and charged there), behind 'avatar-stage'. The person's own video in another language still needs a provider (docs/NEEDS-FROM-ELIAS.md). Kept out of the price table until the owner decides what the row says.",
    enforcedIn: "src/app/dashboard/avatars/page.tsx",
    enforcedSymbol: 'isFeatureOn("avatars-tool", user)',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "threeD",
    group: "make",
    minPlan: "starter",
    pages: ["3d"],
    routes: ["3d/compose"],
    charges: true,
    notSold: "Models from words built 2026-12-19 without a 3D provider (shapes, shown and exported as GLB / USDZ / STL in the browser), behind the switch '3d-tool'; parts that move, drawn surfaces, a video of the model and VR on a headset added 2026-12-21, all in the browser and free. Kept out of the price table until the owner decides what the row says — a model from photos still needs a photo-to-3D provider (docs/3D-PROVIDERS.md).",
    enforcedIn: "src/app/dashboard/3d/page.tsx",
    enforcedSymbol: 'isFeatureOn("3d-tool", user)',
    cell: () => ({ type: "cross" }),
  },
  {
    // SHEETS IS THE ONE ROW WHOSE PROOF IS NOT all-tools.ts, because it
    // is the one tool with no tile there: the owner's own «ALL TOOLS:
    // ΟΛΑ ΤΑ ΤΕΤΡΑΓΩΝΑ» message enumerates twenty-five squares and this
    // is not one of them (the question — a twenty-sixth square, or a
    // door inside Document, whose line already says «Έγγραφα και φύλλα»
    // — is his, and is in docs/NEEDS-FROM-ELIAS.md). So what keeps it
    // out of a customer's hands is the switch on its own page, and that
    // is what this row points at.
    id: "sheets",
    group: "make",
    minPlan: "starter",
    pages: ["sheets"],
    charges: false,
    notSold: "Not sold and not reachable: the screen is built behind the switch 'sheets-tool' (the owner's «28. SHEETS: ΠΙΝΑΚΕΣ ΜΕ ΠΡΑΓΜΑΤΙΚΟΥΣ ΤΥΠΟΥΣ», 2026-10-31, Κομμάτι 1) and anyone it is not open to gets the Coming Soon screen, so only the owner and the test account can use it. Its «Φύλλα» tile in All tools came 2026-12-18 (the owner's answer of 2026-12-17); the formula engine is fast-formula-parser, MIT (docs/SHEETS-ENGINE.md). Published when saving sheets is built and he opens the switch.",
    enforcedIn: "src/app/dashboard/sheets/page.tsx",
    enforcedSymbol: 'if (!(await isFeatureOn("sheets-tool", user))) {',
    cell: () => ({ type: "cross" }),
  },
  {
    // SKILLS IS THE SAME SHAPE AS SHEETS ABOVE — a switch, notFound() for
    // anyone it is not open to — but reached from a card on
    // /dashboard/settings rather than from All tools: the owner's own
    // «29. SKILLS» message put it «στις Ρυθμίσεις», not on the grid, and
    // src/lib/sidebar-nav.ts carries it as a hidden row for the same
    // reason Affiliate does (a page with no tile, reachable by its row
    // in the command palette and by the card that links to it).
    id: "skills",
    group: "make",
    minPlan: "starter",
    pages: ["skills"],
    sidebar: ["/dashboard/skills"],
    routes: ["skills", "skills/draft", "skills/[id]", "skills/[id]/share"],
    // A draft (api/skills/draft) is one model call and is charged; keeping, changing by hand, switching and sharing are not.
    charges: true,
    notSold: "Not sold and not reachable: the screen is built behind the switch 'skills-tool' (the owner's «29. SKILLS: ΤΟ ΜΑΘΑΙΝΕΙΣ ΜΙΑ ΦΟΡΑ», 2026-10-31, Κομμάτι 1) and the page is notFound() for anyone it is not open to. Teaching, changing and following one (parts 2 to 7, 2027-01-01) is behind 'skills-stage', which starts with the owner and the test account.",
    enforcedIn: "src/app/dashboard/skills/page.tsx",
    enforcedSymbol: 'if (!stage && !(await isFeatureOn("skills-tool", user))) notFound();',
    cell: () => ({ type: "cross" }),
  },
  {
    // «ΠΡΟΒΛΗΜΑ;», what was wrong with an answer, and reports of published pages (2027-01-01, docs/QUEUE.md H41.3, H41.4, CM43.4). Every plan and nobody at all: a report needs no account.
    id: "helpDesk",
    group: "see",
    minPlan: "free",
    pages: [],
    sidebar: [],
    routes: ["reports", "reports/content", "admin/reports"],
    charges: false,
    notSold: "Not sold and not reachable: the buttons are not drawn and /report answers 404 for anyone the switch 'help-desk' is not open to, which starts with the owner and the test account.",
    enforcedIn: "src/app/api/reports/route.ts",
    enforcedSymbol: 'if (!(await isFeatureOn("help-desk", user)))',
    cell: () => ({ type: "cross" }),
  },
  {
    // A RECEIPT BY PHOTOGRAPH (2027-01-01, docs/MASTER.md Part 18 §5.3): reading one is charged, writing it into the finances is free.
    id: "receiptPhoto",
    group: "make",
    minPlan: "free",
    pages: [],
    sidebar: [],
    routes: ["finance/receipt"],
    charges: true,
    notSold: "Not sold and not reachable: the button is not drawn and the address answers 404 for anyone the switch 'receipt-photo' is not open to, which starts with the owner and the test account.",
    enforcedIn: "src/app/api/finance/receipt/route.ts",
    enforcedSymbol: 'if (!(await isFeatureOn("receipt-photo", user)))',
    cell: () => ({ type: "cross" }),
  },
  {
    // THE DESK OF A CARD (2027-01-01, docs/MASTER.md Part 18 §5.2 and §4.10): bookings cost nothing; an answered question is paid by the card's owner, up to as many a day as they set.
    id: "cardDesk",
    group: "make",
    minPlan: "free",
    pages: [],
    sidebar: [],
    routes: ["business/desk", "business/desk/ask", "business/desk/book", "business/desk/bookings"],
    charges: true,
    notSold: "Not sold and not reachable: nothing is drawn on a card or on its owner's page, and the address answers 404, for anyone the switch 'card-desk' is not open to, which starts with the owner and the test account.",
    enforcedIn: "src/app/api/business/desk/route.ts",
    enforcedSymbol: 'if (!(await isFeatureOn("card-desk", user)))',
    cell: () => ({ type: "cross" }),
  },
  {
    // HELPERS OF ONE'S OWN (2027-01-01, docs/MASTER.md Part 18 §4.6): writing one asks no model; what a talk with it costs, Chat charges.
    id: "ownHelpers",
    group: "ask",
    minPlan: "free",
    pages: ["helpers"],
    sidebar: ["/dashboard/helpers"],
    routes: ["helpers"],
    charges: false,
    notSold: "Not sold and not reachable: the link in the Chat's column is not drawn and the page answers 404 for anyone the switch 'own-helpers' is not open to, which starts with the owner and the test account.",
    enforcedIn: "src/app/api/helpers/route.ts",
    enforcedSymbol: 'if (!(await isFeatureOn("own-helpers", user)))',
    cell: () => ({ type: "cross" }),
  },
  {
    // WHAT WAITS FOR A YES (2027-01-01, docs/MASTER.md Part 18 §4.4): one list of what its own tools already ask. No model and no charge; what a yes costs, the tool charges.
    id: "waitingList",
    group: "see",
    minPlan: "free",
    pages: ["waiting"],
    sidebar: ["/dashboard/waiting"],
    routes: ["waiting"],
    charges: false,
    notSold: "Not sold and not reachable: the number is not drawn and the page answers 404 for anyone the switch 'waiting-list' is not open to, which starts with the owner and the test account.",
    enforcedIn: "src/app/api/waiting/route.ts",
    enforcedSymbol: 'if (!(await isFeatureOn("waiting-list", user)))',
    cell: () => ({ type: "cross" }),
  },
  {
    // THE MORNING NOTE (2027-01-01, docs/MASTER.md Part 18 §5.11): what today has, in a few lines, written by code. No model and no charge; off until somebody turns it on in Settings.
    id: "morningNote",
    group: "see",
    minPlan: "free",
    pages: [],
    sidebar: [],
    routes: ["morning", "evening", "week", "cron/morning"],
    charges: false,
    notSold: "Not sold and not reachable: the setting is not drawn and the address answers 404 for anyone the switch 'morning' is not open to, which starts with the owner and the test account.",
    enforcedIn: "src/app/api/morning/route.ts",
    enforcedSymbol: 'if (!(await isFeatureOn("morning", user)))',
    cell: () => ({ type: "cross" }),
  },
  {
    // A LINK FOR THE CUSTOMER (2027-01-01, docs/MASTER.md Part 18 §5.9): a result opened, commented and approved with no account. No model and no charge; a comment made a change is the tool's own edit, at its own price.
    id: "clientLink",
    group: "make",
    minPlan: "free",
    pages: [],
    sidebar: [],
    routes: ["client-links", "client-links/comments", "client-links/public"],
    charges: false,
    notSold: "Not sold and not reachable: the button is not drawn and the address answers 404 for anyone the switch 'client-link' is not open to, which starts with the owner and the test account.",
    enforcedIn: "src/app/api/client-links/route.ts",
    enforcedSymbol: "if (!(await linkIsOpen(kind, user)))",
    cell: () => ({ type: "cross" }),
  },
  {
    // «ΔΕΝ ΜΟΥ ΚΑΝΕΙ» and where the credits went (2027-01-01, docs/MASTER.md Part 18 §2.1). Every plan has it: the limit is a tenth of the plan's own credits.
    id: "fairCredits",
    group: "see",
    minPlan: "free",
    pages: ["usage"],
    sidebar: ["/dashboard/usage"],
    routes: ["credits/returns"],
    charges: false,
    notSold: "Not sold and not reachable: the page is notFound() for anyone the switch 'fair-credits' is not open to, which starts with the owner and the test account.",
    enforcedIn: "src/app/dashboard/usage/page.tsx",
    enforcedSymbol: 'if (!(await isFeatureOn("fair-credits", user))) notFound();',
    cell: () => ({ type: "cross" }),
  },
  {
    // «Η ΕΠΙΧΕΙΡΗΣΗ ΜΟΥ» (2027-01-01, docs/MASTER.md Part 18 §5.1): what every other tool writes with.
    id: "businessProfile",
    group: "make",
    minPlan: "free",
    pages: ["my-business"],
    sidebar: ["/dashboard/my-business"],
    routes: ["business", "business/read", "business/prices", "business/card", "business/day", "business/translate", "business/sign", "business/today"],
    // Reading one from a photograph, a file or a page (api/business/read) is one model call and is charged; writing it, correcting prices elsewhere and the card are not.
    charges: true,
    notSold: "Not sold and not reachable: the page is the Coming soon screen for anyone the switch 'business-profile' is not open to, which starts with the owner and the test account.",
    enforcedIn: "src/app/dashboard/my-business/page.tsx",
    enforcedSymbol: 'if (!(await isFeatureOn("business-profile", user))) {',
    cell: () => ({ type: "cross" }),
  },
  {
    // DISCORD IS THE SAME SHAPE AS imageStudio AND documentWriter BELOW —
    // it DOES charge (discordPlan and discordAsk settle through the same
    // reserve/estimate/settle path as every other feature, see
    // billing-coverage.test.mjs §1b and ask.ts/planner.ts's ROUTED
    // entries), but it is not SOLD: the page is notFound() for anyone the
    // switch 'discord-bot' is not open to (agent/discord, the owner's
    // Discord directive, 2026-11-05/07), so only the owner and the test
    // account can reach any of its six routes to be charged at all.
    id: "discord",
    group: "make",
    minPlan: "starter",
    pages: ["discord"],
    routes: ["discord", "discord/connect", "discord/callback", "discord/plan", "discord/apply", "discord/interactions"],
    charges: true,
    notSold: "Not sold and not reachable: the screen is built behind the switch 'discord-bot' and the page is notFound() for anyone it is not open to, so only the owner and the test account can connect a server at all. discord/interactions is Discord's own webhook, verified by its Ed25519 signature rather than a session, and still checks the same switch before answering any slash command. Published when the owner opens 'discord-bot' on /dashboard/system-health.",
    enforcedIn: "src/app/dashboard/discord/page.tsx",
    enforcedSymbol: 'if (!(await isFeatureOn("discord-bot", user))) notFound();',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "learn",
    group: "ask",
    minPlan: "starter",
    pages: ["learn"],
    routes: ["learn"],
    charges: true,
    notSold: "Built 2026-12-20 (the owner's list of 510, 206-225, 390, 501): a lesson, a test, flashcards or a study plan written as data, graded on the device, a plan as a calendar file; behind the switch 'learn-tool'. Kept out of the price table until the owner decides what the row says.",
    enforcedIn: "src/app/dashboard/learn/page.tsx",
    enforcedSymbol: 'isFeatureOn("learn-tool", user)',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "whiteboard",
    group: "make",
    minPlan: "starter",
    pages: ["whiteboard"],
    routes: ["whiteboard", "whiteboard/slides", "canvases", "canvases/[id]"],
    charges: true,
    notSold: "Built 2026-12-23 (the owner's specification 50): a board of notes, shapes and arrows drawn from words, changed by words, exported as PNG and SVG, saved in user_canvases; behind the switch 'whiteboard-tool'. Kept out of the price table until the owner decides what the row says.",
    enforcedIn: "src/app/dashboard/whiteboard/page.tsx",
    enforcedSymbol: 'isFeatureOn("whiteboard-tool", user)',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "dashboards",
    group: "ask",
    minPlan: "starter",
    pages: ["dashboards"],
    routes: ["dashboards", "dashboards/read", "dashboards/live", "dashboards/alerts", "cron/dashboard-alerts"],
    charges: true,
    notSold: "Built 2026-12-23 (the owner's specification 49): big numbers and charts from a CSV, an Excel file or a saved sheet; the model chooses the tiles from the columns' profile, every figure is computed on the page; saved in user_canvases through the Whiteboard's routes (canvases, canvases/[id]: one table, the row's kind picks the switch); behind the switch 'dashboards-tool'. Kept out of the price table until the owner decides what the row says.",
    enforcedIn: "src/app/dashboard/dashboards/page.tsx",
    enforcedSymbol: 'isFeatureOn("dashboards-tool", user)',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "contracts",
    group: "ask",
    minPlan: "starter",
    pages: ["contracts"],
    routes: ["contracts/read", "contracts/review"],
    charges: true,
    notSold: "Built 2026-12-20 (the owner's list of 510, 301-310): review, compare or check a contract, every quote checked against the text, the dates as a calendar file; behind the switch 'contracts-tool'. Reading the file is free; the review is charged on what it used. Kept out of the price table until the owner decides what the row says.",
    enforcedIn: "src/app/dashboard/contracts/page.tsx",
    enforcedSymbol: 'isFeatureOn("contracts-tool", user)',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "audio",
    group: "make",
    minPlan: "starter",
    pages: ["audio"],
    routes: ["audio/compose", "speech", "speech/[id]", "speech/[id]/change", "speech/[id]/speak", "speech/voices", "speech/voices/[id]", "speech/[id]/film", "speech/presenters/[id]"],
    charges: true,
    notSold: "Built 2026-12-19 without an audio provider (music and effects as a score rendered in the browser, reading aloud with the device's voices, clean-up on the device), behind the switch 'audio-tool'; voice-overs and podcasts line by line since 2027-01-04 (ElevenLabs' ready-made voices, src/lib/footage/speak.ts), behind 'audio-stage'. Kept out of the price table until the owner decides what the row says — songs with a singing voice still need a music provider.",
    enforcedIn: "src/app/dashboard/audio/page.tsx",
    enforcedSymbol: 'isFeatureOn("audio-tool", user)',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "assistant",
    group: "run",
    minPlan: "starter",
    pages: ["assistant"],
    // Its own: what its panels show, its tasks, the weather, and its team of
    // agents, which is charged (api/assistant/team). Its questions are Chat's
    // and its computer plans IOWork's, charged there.
    // Its reminders ring with the page closed (cron/assistant-reminders).
    routes: ["assistant/state", "assistant/tasks", "assistant/team", "assistant/weather", "cron/assistant-reminders"],
    charges: true,
    notSold: "Built 2026-12-29 and made one application 2026-12-31 (the owner, after the «Jarvis» videos): speak or type, it answers aloud, keeps tasks, puts a team of agents on a goal, looks at a shared screen, opens and fills tools, sends computer jobs through IOWork, and reads both hands from the camera in the browser; behind the switch 'assistant-tool'. Its questions are charged as Chat, its computer plans as IOWork, its team as assistant_team. Kept out of the price table until the owner decides what the row says.",
    enforcedIn: "src/app/dashboard/assistant/page.tsx",
    enforcedSymbol: 'isFeatureOn("assistant-tool", user)',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "iowork",
    group: "run",
    minPlan: "growth",
    pages: ["iowork"],
    routes: ["iowork/devices", "iowork/devices/[id]", "iowork/pair", "iowork/pair/token", "iowork/commands", "iowork/chats", "iowork/chats/[id]", "iowork/pair/nearby", "iowork/device/poll", "iowork/device/result", "iowork/device/step", "iowork/device/research", "iowork/device/make", "iowork/device/ask", "iowork/schedules", "cron/iowork-schedules"],
    // A screen task's steps (api/iowork/device/step) call a model and are charged; connecting a computer and the file/app commands are not.
    charges: true,
    notSold: "Coming Soon (src/lib/nav/all-tools.ts, ready: false). The security plan is approved (docs/IOWORK-SECURITY-PLAN.md, 2026-10-25) and the account's half of pairing is built behind the switch \"iowork-tool\", but there is no desktop app yet and no signing accounts (docs/IOWORK-TECH.md). Connecting a computer and the file/app commands charge nothing; only api/iowork/device/step, one model call per look during a screen task, is charged. Published when ready flips to true, which the owner has said waits for an independent security review.",
    enforcedIn: "src/lib/nav/all-tools.ts",
    enforcedSymbol: 'href: "/dashboard/iowork", ready: true, switch: "iowork-tool"',
    cell: () => ({ type: "cross" }),
  },
  {
    id: "translateTool",
    group: "ask",
    minPlan: "free",
    pages: ["translate"],
    // "translate/text" (the standalone tool's own route, 2026-10-24) is
    // built and charges, piece by piece, behind "translate-tool"
    // (src/lib/flags/flags.ts) — but the tile stays Coming Soon
    // (all-tools.ts, ready: false) until every piece checks out, which is
    // what `notSold` below still names.
    routes: ["tools/notify", "translate/text", "translate/text/edit", "translate/glossary", "translate/pieces", "translate/pieces/edit", "translate/[id]"],
    charges: true,
    notSold: "Coming Soon (src/lib/nav/all-tools.ts, ready: false): the standalone tool is being built piece by piece behind the switch `translate-tool` — see src/app/dashboard/translate/page.tsx. Published when every piece checks out and ready flips to true.",
    enforcedIn: "src/app/api/translate/text/route.ts",
    enforcedSymbol: "reserveCredits",
    cell: () => ({ type: "cross" }),
  },
  {
    id: "customDomain",
    group: "make",
    minPlan: "growth",
    capability: "customDomain",
    charges: false,
    notBuilt:
      "no custom_domain column, no DNS verification and no certificate issuance — " +
      "a published site is only ever reachable at /s/<subdomain>",
    enforcedIn: "src/lib/billing/plans.ts",
    enforcedSymbol: "customDomain",
    cell: (p) => boolCell(p.capabilities.customDomain),
  },
  {
    id: "publicApi",
    group: "run",
    // THE IONEXA API (2027-01-02, docs/QUEUE.md PAR-28): a key in Settings, and a question from a program of one's own, charged as a Chat message is.
    minPlan: "professional",
    capability: "publicApi",
    pages: [],
    sidebar: [],
    routes: ["keys", "v1/ask", "v1/account"],
    charges: true,
    notSold: "Not sold and not reachable: the setting is not drawn, no key is made and no key answers for anyone the switch 'public-api' is not open to, which starts with the owner and the test account.",
    enforcedIn: "src/lib/api/keys-store.ts",
    enforcedSymbol: 'accountHasCapability(plan?.slug, "publicApi", false)',
    cell: (p) => boolCell(p.capabilities.publicApi),
  },
  {
    id: "privateMarketplace",
    group: "run",
    minPlan: "ultimate",
    capability: "privateMarketplace",
    charges: false,
    notBuilt:
      "the marketplace shares agent templates account-wide; there is no visibility " +
      "column and nothing that could scope a listing to one account",
    enforcedIn: "src/lib/billing/plans.ts",
    enforcedSymbol: "privateMarketplace",
    cell: (p) => boolCell(p.capabilities.privateMarketplace),
  },
  {
    id: "slaResponse",
    group: "support",
    minPlan: "ultimate",
    capability: "slaResponse",
    charges: false,
    // THE ONE MOST WORTH WITHHOLDING. pricing-truth.test.mjs keeps four
    // invented support tiers deleted — "community support", "email
    // support", "priority support", "dedicated support" — every one of
    // which was sold with no support channel behind it. A response-time
    // promise needs a channel with a clock on it before it is a row.
    notBuilt:
      "there is no support channel with a measured response time — the contact form " +
      "goes to an inbox and nothing times it",
    enforcedIn: "src/lib/billing/plans.ts",
    enforcedSymbol: "slaResponse",
    cell: (p) => boolCell(p.capabilities.slaResponse),
  },

  // === NOT SOLD ======================================================
  // Owner-only operational screens. They are in the catalog because the
  // gate requires every page under /dashboard to be accounted for, and
  // they are kept out of the table because a row a buyer cannot buy is
  // noise in a document whose whole job is "what do I get".
  {
    id: "ownerOperations",
    group: "support",
    minPlan: "free",
    notSold:
      "owner-only: isAdminEmail() refuses everybody else, so no plan can buy it",
    sidebar: [
      "/dashboard/business-health",
      "/dashboard/costs",
      "/dashboard/routing",
      "/dashboard/system-health",
    ],
    // "admin" (directive 42) joined 2026-11-04: same isAdminEmail() gate,
    // and no sidebar row at all (entry-points.test.mjs EXEMPTs it rather
    // than giving it a hidden one — see that file's reasoning).
    pages: ["business-health", "costs", "routing", "system-health", "admin"],
    routes: [
      "system-health/files", "system-health/flags", "system-health/keys", "system-health/resolve", "system-health/test-alert", "system-health/ready", "system-health/templates", "cron/cost-alerts",
      "admin/users", "admin/users/credits", "admin/costs", "admin/revenue", "admin/suspend", "admin/refund", "admin/payments", "admin/audit-log",
      "admin/debug-plan", "admin/set-owner",
    ],
    charges: false,
    enforcedIn: "src/lib/auth/admin-emails.ts",
    enforcedSymbol: "isAdminEmail",
    cell: () => ({ type: "cross" }),
  },
];

// ---------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------

/** The entries the comparison table draws, in group order. */
export function soldFeatures(): FeatureEntry[] {
  const order = new Map(FEATURE_GROUPS.map((g, i) => [g, i]));
  return FEATURE_CATALOG.filter((f) => !f.notSold && !f.notBuilt).sort(
    (a, b) => (order.get(a.group) ?? 0) - (order.get(b.group) ?? 0)
  );
}

/** The sold entries of one group, in declaration order within it. */
export function featuresInGroup(group: FeatureGroup): FeatureEntry[] {
  return FEATURE_CATALOG.filter((f) => f.group === group && !f.notSold && !f.notBuilt);
}

export function getFeature(id: string): FeatureEntry | undefined {
  return FEATURE_CATALOG.find((f) => f.id === id);
}

/**
 * The plan a locked feature unlocks on, as the thing an upgrade wall
 * needs: the name to say, the price to say, and the slug to link to.
 *
 * WHY THIS IS DERIVED AND NOT PASSED IN. Four upgrade walls said
 * `planName="Starter"` as a literal — three of them hardcoded, one
 * looked up. A literal is a claim that can outlive the gate it
 * describes: moving AI Memory to Growth would have left three screens
 * telling people to buy Starter for it, and nothing in the build would
 * have noticed.
 */
export function unlockPlanFor(featureId: string): {
  slug: PlanSlug;
  name: string;
  priceEur: number | "custom";
} | null {
  const feature = getFeature(featureId);
  if (!feature) return null;
  const plan = PLANS.find((p) => p.slug === feature.minPlan);
  if (!plan) return null;
  return { slug: plan.slug, name: plan.name, priceEur: plan.price };
}

/**
 * The four props an upgrade wall needs, resolved from one feature id.
 *
 * `featureName` stays a caller's argument rather than another catalog
 * field: the screen already has the feature's name translated (it is in
 * its own page header), and a second copy here would be a second string
 * to keep in ten languages.
 */
export function upgradeWallProps(
  featureId: string,
  featureName: string
): { featureName: string; planName: string; planSlug: PlanSlug; priceEur: number | null } | null {
  const unlock = unlockPlanFor(featureId);
  if (!unlock) return null;
  return {
    featureName,
    planName: unlock.name,
    planSlug: unlock.slug,
    priceEur: typeof unlock.priceEur === "number" ? unlock.priceEur : null,
  };
}

export { TEAM_SEAT_PRICE };
