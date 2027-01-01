import { MODULES } from "@/lib/modules";

/**
 * WHAT A NAVIGATION IS ALLOWED TO SAY ABOUT ITSELF.
 *
 * nav_events answers "which screens are opened, how often, and what does
 * one person actually use" — see the migration
 * 20260915000000_nav_events.sql for why the table exists at all. This file
 * is the half that decides what may be written into it, and it runs
 * SERVER-SIDE, in app/api/nav/track/route.ts, on a value that arrived from
 * a browser. A client that posts anything else gets its value replaced or
 * dropped, not stored.
 *
 * THREE THINGS ARE REMOVED, and each is removed for its own reason:
 *
 *   THE QUERY STRING. `/dashboard/finance?record=<uuid>` is the deep link
 *   the whole of scripts/tests/deep-links.test.mjs exists to protect, and
 *   `record` is the id of a row this person wrote. A navigation log that
 *   kept it would be a second index of their content, held under looser
 *   rules than the content itself.
 *
 *   IDENTIFIERS IN THE PATH. `/dashboard/documents/<uuid>` collapses to
 *   `/dashboard/documents/:id`. Same reason, plus a second one that is
 *   purely practical: `path` is the GROUP BY of both analysis views. Left
 *   unbounded it would turn a thirty-nine-row answer into one row per
 *   document in the product, which is not an answer.
 *
 *   ANYTHING THAT IS NOT A ROUTE. A URL under /dashboard that matches no
 *   page in this app becomes the single constant '/dashboard/:unknown'.
 *   That keeps dead links visible as one countable bucket instead of
 *   letting arbitrary text reach the column.
 *
 * AND ONE THING IS NOT: the route list below is not a copy of the app's
 * routes, it is a claim about them. scripts/tests/nav-events.test.mjs
 * reads src/app/dashboard/ and fails if this list has drifted in either
 * direction — a screen added and never tracked, or a screen deleted and
 * still listed. The module half is not even a list: it is read straight
 * out of MODULES, so a thirteenth module is tracked the day it exists.
 */

/** Every URL under /dashboard that matches no page in the app. */
export const NAV_UNKNOWN_PATH = "/dashboard/:unknown";

/** Days of history kept. The migration's prune_nav_events() default. */
export const NAV_RETENTION_DAYS = 90;

/**
 * Literal first segments under /dashboard with a page.tsx of their own.
 *
 * NOT INCLUDING the twelve records modules: those share the single
 * /dashboard/[module] route and come from MODULES below, so that adding a
 * module needs no edit here. `/dashboard` itself is the Ideas list —
 * lib/classifier-modules.ts's moduleHref maps the "ideas" slug to the
 * bare path — which is why the root is a tracked screen and not a
 * redirect.
 */
export const NAV_STATIC_SEGMENTS: readonly string[] = [
  "assistant",
  "admin",
  "affiliate",
  "agents",
  // Universal Memory. `ai-memory` is what the chat has kept about you;
  // `search` is the record search, which used to be called `memory` and
  // still answers there with a permanent redirect. Two segments because
  // they are two screens, which was the whole finding.
  "ai-memory",
  "apps",
  // The final All tools grid's Coming Soon tiles (2026-10-24): new
  // addresses, distinct from the older trackers at /dashboard/apps and
  // /dashboard/videos (see src/lib/nav/all-tools.ts HIDDEN_FROM_ALL_TOOLS).
  "app-builder",
  "audio",
  // Helpers of one's own (2027-01-01), behind "own-helpers".
  "helpers",
  // What waits for a yes (2027-01-01), behind "waiting-list".
  "waiting",
  // Where the credits went (2027-01-01), behind "fair-credits".
  "usage",
  // «Η επιχείρησή μου» (2027-01-01), behind "business-profile".
  "my-business",
  // Learn and Contracts (2026-12-20): two new tiles for the parts of the
  // owner's list of 510 that fitted no other square.
  "contracts",
  "learn",
  // Whiteboard and Dashboards (2026-12-23): the owner's specifications 50 and 49.
  "whiteboard",
  "dashboards",
  "avatars",
  // 3D (the owner's "23. 3D: ΝΕΟ ΕΡΓΑΛΕΙΟ", 2026-10-31): the 25th tile's
  // own address, new in that round — a brand new tool, not a rename of
  // an older tracker.
  "3d",
  "editing",
  "films",
  "iowork",
  "translate",
  "video-studio",
  "business-health",
  "campaigns",
  "chat",
  "chats",
  "coding",
  "costs",
  "create",
  "data-analysis",
  "deep-research",
  // DISCORD (the owner's Discord directive, 2026-11-05): behind the switch
  // "discord-bot", notFound() for anyone it is not open to, like "sheets".
  "discord",
  "documents",
  "favorites",
  "games",
  "files",
  "form-submissions",
  "images",
  "integrations",
  // V6 #1. A screen on disk that is not here is a screen the nav path
  // parser reads as a module slug, so its rows land under the wrong
  // heading and its analytics under the wrong name.
  "meetings",
  "search",
  "marketplace",
  "memory",
  "mission",
  // «Τα δικά μου» (2026-10-22).
  "my-stuff",
  // Rebuild (2026-10-27).
  "rebuild",
  "overview",
  "activity",
  // Notes (2026-12-03): the person's own notes, behind "user-notes".
  "notes",
  "payments",
  // IONEXA Pilot (2026-12-01): since 2026-12-03 a redirect to /dashboard/iowork, where Pilot now lives.
  "pilot",
  "predictions",
  "presentations",
  "posts",
  "projects",
  "product-workflow",
  "published",
  "records",
  "reflection",
  "routing",
  "settings",
  // SHEETS (the owner's «28. SHEETS: ΠΙΝΑΚΕΣ ΜΕ ΠΡΑΓΜΑΤΙΚΟΥΣ ΤΥΠΟΥΣ»,
  // 2026-10-31): a brand new tool's own address, behind the switch
  // "sheets-tool" and notFound() for anyone it is not open to. It is
  // tracked like every other screen even though only the owner and the
  // test account can open it — a screen nobody can measure is a screen
  // nobody can tell is being used when it does open.
  "sheets",
  // SKILLS (the owner's «29. SKILLS: ΤΟ ΜΑΘΑΙΝΕΙΣ ΜΙΑ ΦΟΡΑ», 2026-10-31):
  // a hidden sidebar row (lib/sidebar-nav.ts), same shape as Affiliate —
  // in the palette, not drawn in the list — behind the switch
  // "skills-tool", notFound() for anyone it is not open to.
  "skills",
  "system-health",
  "team",
  "timeline",
  // The All tools grid the rail links to (2026-10-02).
  "tools",
  "trading-journal",
  "trading-workflow",
  "videos",
  "voice",
  "website-builder",
  "websites",
];

/**
 * First segments whose CHILD is a dynamic parameter, i.e. every route in
 * the app that is three segments deep. There is exactly one today
 * (/dashboard/documents/[id]); the gate fails if a second appears and is
 * not named here, rather than silently filing it under :unknown.
 */
export const NAV_NESTED_DYNAMIC: readonly string[] = [
  "documents",
  // /dashboard/projects/[id] — the project itself (redesign phase 2).
  "projects",
  // /dashboard/app-builder/[id] — one app, running (2026-12-19).
  "app-builder",
];

/** The twelve records modules, read from the config the app itself uses. */
export function navModuleSegments(): string[] {
  return MODULES.map((m) => m.slug);
}

/**
 * A pathname as it may be stored, or null for "do not store this".
 *
 * Null — not a throw and not a placeholder row — for anything outside
 * /dashboard. Marketing pages, /login and /pricing are not what this
 * instrument is for, and a row saying "somebody went somewhere else"
 * would dilute every percentage the views compute.
 */
export function normaliseNavPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // A cap before any parsing: the longest legal input is a route plus a
  // query string, and anything past 2KB is not a navigation.
  if (raw.length === 0 || raw.length > 2048) return null;

  const bare = raw.split("?")[0].split("#")[0];
  const segments = bare.split("/").filter(Boolean);
  if (segments[0] !== "dashboard") return null;
  if (segments.length === 1) return "/dashboard";

  const first = segments[1];
  const known =
    NAV_STATIC_SEGMENTS.includes(first) || navModuleSegments().includes(first);
  if (!known) return NAV_UNKNOWN_PATH;
  if (segments.length === 2) return `/dashboard/${first}`;
  if (segments.length === 3 && NAV_NESTED_DYNAMIC.includes(first)) {
    return `/dashboard/${first}/:id`;
  }
  return NAV_UNKNOWN_PATH;
}

/**
 * The screen BEFORE this one — the column that makes a flow readable
 * rather than a pile of counts.
 *
 * NOT document.referrer, which for a client-side navigation is whatever
 * page first loaded the tab and for an external arrival is somebody
 * else's URL. The client sends either the in-app pathname it came from,
 * or the literal 'external'. Anything else becomes null: an unrecognised
 * referrer is a missing answer, and a missing answer is a null, never a
 * guess written into a column that reads as measured.
 */
export function normaliseNavReferrer(raw: unknown): string | null {
  if (raw === "external") return "external";
  return normaliseNavPath(raw);
}
