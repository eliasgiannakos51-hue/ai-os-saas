import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Gamepad2,
  Bot,
  Brain,
  CalendarClock,
  Code2,
  Database,
  DollarSign,
  FileText,
  Flag,
  FolderOpen,
  GitBranch,
  Gauge,
  LayoutDashboard,
  Globe,
  GraduationCap,
  History,
  Home,
  Image as ImageIcon,
  Inbox,
  Layout,
  LayoutGrid,
  LifeBuoy,
  Lightbulb,
  LineChart,
  ListChecks,
  IdCard,
  ReceiptText,
  ContactRound,
  ListTodo,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Package,
  PenTool,
  Plug,
  Presentation,
  Radio,
  Rocket,
  Search,
  Settings,
  Share2,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Target,
  Telescope,
  TrendingUp,
  Users,
  Video,
  Zap,
  Coins,
  Split,
  Activity,
  NotebookPen,
  AudioLines,
  Compass,
  FolderKanban,
  Music,
  Monitor,
  Mic,
  AppWindow,
  CircleDashed,
  Boxes,
  MousePointer2,
} from "lucide-react";

// Single source of truth for module iconography, keyed by module slug (see
// lib/modules.ts MODULES / lib/classifier-modules.ts). Shared by the
// sidebar, module page headers, and the home page's quick-action cards so
// the same module always gets the same icon everywhere.
export const MODULE_ICONS: Record<string, LucideIcon> = {
  ideas: Lightbulb,
  competitors: Target,
  research: Search,
  finance: DollarSign,
  learning: GraduationCap,
  trading: TrendingUp,
  decisions: GitBranch,
  products: Package,
  content: PenTool,
  sales: Users,
  feedback: MessageSquare,
  analytics: BarChart3,
  automation: Zap,
  agents: Bot,
  websites: Globe,
  apps: Smartphone,
  images: ImageIcon,
  videos: Video,
  coding: Code2,
  "data-analysis": Database,
  documents: FileText,
  presentations: Presentation,
  campaigns: Megaphone,
};

export const OVERVIEW_ICON: LucideIcon = Home;
// The cards Home used to carry, on their own page since 2026-10-04.
export const ACTIVITY_ICON: LucideIcon = LayoutDashboard;
export const CREATE_ICON: LucideIcon = Sparkles;
export const CHAT_ICON: LucideIcon = MessageCircle;
export const SETTINGS_ICON: LucideIcon = Settings;
export const MARKETPLACE_ICON: LucideIcon = Store;
export const TEAM_ICON: LucideIcon = Users;
// TWO THINGS WERE CALLED "MEMORY" AND SHARED ONE ICON. RECORD_SEARCH_ICON
// is the page that searches your own records (/dashboard/search);
// MEMORY_ICON is what the chat has remembered about you
// (/dashboard/ai-memory). A magnifying glass and a brain, so the sidebar
// does not present them as two doors to the same room.
// THE FOUR THAT HOLD A POSITION BEFORE THEY HOLD A PAGE. Declared here
// rather than at the moment each feature ships, because the sidebar's
// `notBuilt` rows carry an icon like any other row — the position, the
// name and the mark are the promise, and inventing the mark on the day
// the feature lands is how a row ends up looking like an afterthought.
export const MUSIC_ICON: LucideIcon = Music;
export const BROWSER_ICON: LucideIcon = AppWindow;
export const COMPUTER_ICON: LucideIcon = Monitor;
export const MEETINGS_ICON: LucideIcon = Mic;

export const RECORD_SEARCH_ICON: LucideIcon = Search;
export const MEMORY_ICON: LucideIcon = Brain;
export const TIMELINE_ICON: LucideIcon = History;
export const FAVORITES_ICON: LucideIcon = Star;
export const MISSION_ICON: LucideIcon = Rocket;
export const REFLECTION_ICON: LucideIcon = CalendarClock;
// Distinct from MODULE_ICONS.trading (TrendingUp) — this is the unified
// Trading Workflow page, not the raw Trading module list.
export const TRADING_WORKFLOW_ICON: LucideIcon = LineChart;
// The owner's own dashboard — MRR, margin, churn, runway. Deliberately
// NOT the module icon: /dashboard/finance is the log a user keeps of
// their own income and expenses, and the two must not read as the same
// thing in a nav that shows both.
export const BUSINESS_HEALTH_ICON: LucideIcon = Gauge;
// Distinct from MODULE_ICONS.websites (Globe) — this is the real AI
// generator (dashboard/website-builder), not the "Websites" Build
// module's plain idea tracker.
export const WEBSITE_BUILDER_ICON: LucideIcon = Layout;
// V5 #22: the post generator (dashboard/posts). Distinct from
// MODULE_ICONS.content (the hand-typed Content log) and from
// MODULE_ICONS.campaigns (Megaphone), which sit in the same nav.
export const POSTS_ICON: LucideIcon = Share2;
// Distinct from MODULE_ICONS.products (Package) and MISSION_ICON (Rocket,
// already used elsewhere in the same sidebar section) — this is the
// unified Product Workflow page, not the raw Products module list.
export const PRODUCT_WORKFLOW_ICON: LucideIcon = Flag;
// Distinct from MODULE_ICONS.websites (Globe, the idea tracker) and from
// WEBSITE_BUILDER_ICON (Layout, the generator) — this is the list of sites
// that are actually LIVE on the public web, which is a third thing.
export const PUBLISHED_SITES_ICON: LucideIcon = Radio;
// Distinct from MODULE_ICONS.automation (Zap) — an integration is a
// connection to somebody else's product, not a rule that runs inside ours.
export const INTEGRATIONS_ICON: LucideIcon = Plug;
// Distinct from MODULE_ICONS.documents (FileText, documents the AI wrote
// FOR you) — these are files the user brought IN for the AI to read.
export const FILES_ICON: LucideIcon = FolderOpen;
// What visitors sent through a form on a published site. An inbox, not a
// letter: the page is a list of arrivals, and the envelope icon already
// means "email" everywhere else in this product.
export const FORM_SUBMISSIONS_ICON: LucideIcon = Inbox;
// Distinct from MODULE_ICONS.research (the Knowledge tracker at
// /dashboard/research, a place to save links and notes by hand) — this is
// the autonomous multi-search job that writes a report. Two different
// things that both answer to the word "research", so they get two
// different icons and two different routes.
export const DEEP_RESEARCH_ICON: LucideIcon = Telescope;

// Help Centre (app/help/page.tsx) — a life ring, not a question mark:
// a "?" reads as "what is this control" and this is "I need help".
export const HELP_ICON: LucideIcon = LifeBuoy;

// Affiliate programme — a share arrow, not a money symbol: the thing the
// user does here is share a link; the money is a consequence.
export const AFFILIATE_ICON: LucideIcon = Share2;

/**
 * The icon for any slug that can appear on a card, including the
 * starrable-but-not-a-module surfaces (lib/favoritable.ts's
 * EXTRA_FAVORITABLE) whose slugs aren't keys of MODULE_ICONS.
 *
 * Without this, a starred Website Builder project or Mission fell through
 * to a generic fallback on the Favorites page while the same record
 * carried its real icon everywhere else.
 */
const EXTRA_ICONS: Record<string, LucideIcon> = {
  websiteBuilder: WEBSITE_BUILDER_ICON,
  missionControl: MISSION_ICON,
  createStudio: CREATE_ICON,
  tradingWorkflow: TRADING_WORKFLOW_ICON,
  productWorkflow: PRODUCT_WORKFLOW_ICON,
};

export function iconForSlug(slug: string, fallback: LucideIcon = Sparkles): LucideIcon {
  return MODULE_ICONS[slug] ?? EXTRA_ICONS[slug] ?? fallback;
}

// The hub at /dashboard/records — one row in place of the nineteen log
// modules the sidebar used to list, so the icon is the "many things,
// one place" one rather than any single module's.
//
// IT SAID /dashboard/business until V5 #13, the same wrong route
// lib/sidebar-nav.ts carried. This one hid for an extra round inside the
// route scanner's own absence rule: "used to list" sits in the same
// comment and made the claim look like a past tense, though it governs
// the nineteen modules rather than the URL. See ROUTE_ABSENCE_RADIUS.
export const MY_BUSINESS_ICON: LucideIcon = LayoutGrid;

// THE FOUR ROUTES THAT WERE IN NO NAV CONFIG AT ALL — V4.6, round 5.
//
// /dashboard/costs, /dashboard/routing, /dashboard/system-health and
// /dashboard/trading-journal each had a page on disk and no entry in
// lib/sidebar-nav.ts, so they were in no sidebar, no command palette and
// no hub: reachable only by typing the URL. Two of them (routing,
// trading-journal) had no link anywhere in the product at all.
export const COSTS_ICON: LucideIcon = Coins;
export const ROUTING_ICON: LucideIcon = Split;
export const SYSTEM_HEALTH_ICON: LucideIcon = Activity;
export const TRADING_JOURNAL_ICON: LucideIcon = NotebookPen;

// THE TWO ROWS THE 2026-09-05 STRUCTURE ADDED, and both point at a
// feature that already existed with nowhere to stand.
//
// Voice was two API routes (speak, transcribe), a settings panel and a
// microphone inside the chat composer — real, paid, metered, and
// reachable only if you already knew it was there. Predictions were
// computed by lib/insights/detectors.ts and rendered inside the overview
// and the owner's business-health page, so a user could see one and had
// no way back to it.
export const VOICE_ICON: LucideIcon = AudioLines;
// NOT A GREEK LETTER. lucide's `Sigma` icon draws the capital Greek
// sigma, and this product ships in Greek: a Greek reader does not see an
// abstract mark there, they see the letter, which in front of a number
// means "sum" — the one thing this page does not do. Reported from the
// running app as "the picture shows a capital sigma, wrong", and it was:
// a glyph is not an icon in a language that uses that glyph.
//
// CloudSun WAS the first replacement and it was also wrong, reported the
// same way: it reads "weather", not "forecast". A metaphor that needs the
// label to disambiguate it is doing no work — the label was always there.
//
// Compass, of the three proposed. Sparkles is already Create Studio and
// Telescope is already Deep Research, so those two would have moved the
// collision rather than removed it; the command palette flattens every
// group into one list, where a duplicated mark is a duplicated mark. A
// compass answers "which way is this heading", which is what
// lib/insights/detectors.ts computes, and it is not a letter in any
// alphabet this app ships in.
export const PREDICTIONS_ICON: LucideIcon = Compass;

// Redesign phase 2. A board of columns rather than a plain folder: a
// project here is a grouping WITH A GOAL and a state, not a directory,
// and FolderOpen is already the records hub.
export const PROJECTS_ICON: LucideIcon = FolderKanban;

// «Τα δικά μου» (2026-10-22): everything this account has made, in one place.
export const MY_STUFF_ICON: LucideIcon = Boxes;

// Package 26: Games, the page and its square in All tools.
export const GAMES_ICON: LucideIcon = Gamepad2;


// ONE MARK FOR EVERY POSITION THAT IS ONLY A POSITION.
//
// The forty-nine `notBuilt` rows all wear this, and the duplication is
// the honest answer rather than a shortcut. An icon is chosen against
// what a screen DOES, and none of these has a screen: picking forty-nine
// marks today would be forty-nine guesses, each of which has to be
// revisited the day the feature arrives and none of which anybody can
// check in the meantime.
//
// NOBODY EVER SEES IT. `visibleGroups` strips a notBuilt row before the
// sidebar, the command palette and the hub, so a duplicated mark cannot
// collide with anything on screen — the argument that forced
// PREDICTIONS_ICON off Sparkles and Telescope, which WERE on screen
// beside their twins. The day a flag comes off, the row needs a mark of
// its own, and scripts/tests/sidebar-structure.test.mjs is where that is
// required.
//
// A dashed circle, not a solid one: it reads as an outline of something
// rather than a thing.
export const HELD_POSITION_ICON: LucideIcon = CircleDashed;

// A checklist, because what a skill IS is an ordered list of steps
// followed the same way every time (directive 29, 2026-10-31).
export const SKILLS_ICON: LucideIcon = ListChecks;

// A card with a face on it: who the business is (2027-01-01).
export const BUSINESS_ICON: LucideIcon = IdCard;

// A receipt: what was spent, line by line (2027-01-01).
export const USAGE_ICON: LucideIcon = ReceiptText;
/** What waits for a yes (app/dashboard/waiting/page.tsx, 2027-01-01). */
export const WAITING_ICON: LucideIcon = ListTodo;
/** A helper of one's own, to talk to (app/dashboard/helpers/page.tsx, 2027-01-01). */
export const HELPERS_ICON: LucideIcon = ContactRound;

// Pilot — device control agent. The pointer conveys "I act on your screen".
export const PILOT_ICON: LucideIcon = MousePointer2;
