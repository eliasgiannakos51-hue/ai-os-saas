// ALL TOOLS, THE FINAL GRID — EVERY SQUARE (the owner's message "ALL TOOLS:
// ΟΛΑ ΤΑ ΤΕΤΡΑΓΩΝΑ", 2026-10-24): 24 big tiles in 5 groups, in this order,
// plus a 6th group (Learn) that carries only small ready-made jobs — no big
// tile of its own. A 25th tile, 3D, joined the "make" group 2026-10-31
// (owner's "23. 3D: ΝΕΟ ΕΡΓΑΛΕΙΟ", right after Image). Replaces the
// 17-tile round of 2026-10-23
// ("ALL TOOLS: ΤΟ ΤΕΛΙΚΟ GRID"): the 12 that worked then stay exactly as
// they were (same hrefs, same names), and 12 more join — some because they
// already worked end to end and only needed a switch removed (Meetings,
// Slides, Posts, Games), one newly built (Translate), and the rest as
// Coming Soon tiles (§3 below) because they are not built yet.
//
// A TOOL THAT DOES NOT WORK STILL GETS A TILE NOW — the one rule this round
// changes from 2026-10-23's "a tool that does not work does not appear".
// `ready: false` no longer hides the tile; it switches its own page from
// the real tool to components/tools/coming-soon-shell.tsx (a small
// «Σύντομα» mark, the same design, field disabled, a Notify-me button —
// never a provider call, never a charge). `waitingFor` is read by nobody
// in the UI any more — it stays as the honest record of what blocks it,
// for `docs/NEEDS-FROM-ELIAS.md` and for whoever reads this file next.
//
// Pure, and imports nothing from lib/flags/flags.ts (that reads the
// database) because the browser loads this file.
// scripts/tests/all-tools.test.mjs holds the registry both ways against
// the sidebar's tools and against the pages that exist.

export type AllToolsGroupKey = "record" | "ask" | "make" | "runAlone" | "organise" | "learn";

export type AllToolsNameKey =
  | "myStuff" | "connect" | "meetings" | "analyze" | "research" | "translate"
  | "rebuild" | "site" | "apps" | "games" | "document" | "slides" | "posts"
  | "image" | "threeD" | "video" | "films" | "editing" | "avatars" | "audio" | "coding"
  | "agents" | "automations" | "notes" | "iowork" | "projects" | "sheets"
  | "learn" | "contracts" | "whiteboard" | "dashboards" | "assistant" | "business"
  // Kept so other screens can still read a name/line that is no longer a
  // tile of its own (components/analyze/analyze-shell.tsx reads
  // names.files for its work pane's title).
  | "files" | "goals" | "library" | "memory" | "finances" | "sales" | "trading";

/** Something outside the code a tool cannot work without. */
export type AllToolsNeed = "imageKey";
/** The switches a tile may follow — each a key of FLAGS in lib/flags/flags.ts,
 *  spelled out here because this file reaches the browser and flags.ts does
 *  not (scripts/tests/all-tools.test.mjs checks each is a declared switch). */
export type AllToolsSwitch = "user-notes" | "translate-tool" | "apps-tool" | "sheets-tool" | "audio-tool" | "video-tool" | "3d-tool" | "editing-tool" | "learn-tool" | "contracts-tool" | "whiteboard-tool" | "dashboards-tool" | "avatars-tool" | "assistant-tool" | "films-tool" | "iowork-tool" | "business-profile";

export type AllToolsEntry = {
  name: AllToolsNameKey;
  group: AllToolsGroupKey;
  /** Where the tool opens. For a `ready: false` entry this is a NEW
   *  address when an old, unrelated feature already used the natural one
   *  (Apps, Video — see the note below each), so nothing existing is
   *  overwritten. */
  href: string;
  /** Drawn as the real tool. False draws the SAME tile with a «Σύντομα»
   *  mark, and the address renders components/tools/coming-soon-shell.tsx
   *  instead — never hidden, never a provider call, never a charge. */
  ready: boolean;
  /** Drawn only when the server finds this present (Image: the key). */
  needs?: AllToolsNeed;
  /** Live only while this switch (lib/flags/flags.ts) is open for the
   *  person looking: the same question the tool's own page asks before it
   *  draws the tool or the Coming Soon screen, so the tile and the page
   *  never disagree. The owner opens and closes it on
   *  /dashboard/system-health, with no deploy (2026-12-19). */
  switch?: AllToolsSwitch;
  /** True = hide from All Tools entirely. CONTEXT.md §5: "ό,τι δεν είναι
   *  λειτουργικό δεν εμφανίζεται στο All tools μέχρι να γίνει." */
  hidden?: boolean;
  /** Why it is not ready (a sentence) — read by nobody in the UI; kept
   *  for docs/NEEDS-FROM-ELIAS.md and for whoever builds it next. */
  waitingFor?: string;
};

export const ALL_TOOLS: readonly AllToolsEntry[] = [
  // 1. ΚΑΤΑΓΡΑΨΕ
  { name: "myStuff", group: "record", href: "/dashboard/my-stuff", ready: true },
  // MY BUSINESS (2027-01-01, docs/MASTER.md Part 18 §6: «με τετράγωνο «Business» στο All tools»):
  // what every other tool writes with, so it stands beside what they made. Behind "business-profile".
  { name: "business", group: "record", href: "/dashboard/my-business", ready: true, switch: "business-profile" },
  // NOTES (2026-12-03, owner: «κάνε νέα καρτέλα, ονόμασέ τη σημειώσεις»):
  // the person's own notes, and where Pilot writes what it was asked to
  // keep. The 27th tile; shaped like Pilot and 3D — its page reads the
  // switch "user-notes", and `ready` flips when the owner opens it to all.
  // NOTES, TRANSLATE, APPS, SHEETS: built (2026-12-19). Each tile is live
  // for whoever its switch is open to, and its page asks the same switch,
  // so a customer sees «Σύντομα» on both until the owner opens it
  // (20261221000000_open_510_switches.sql does it in one paste).
  { name: "notes", group: "record", href: "/dashboard/notes", ready: true, switch: "user-notes" },
  // CONNECT, built whole 2026-10-26: an app is connected by its address (MCP
  // over HTTPS) with an optional token, needing nothing from the owner; the
  // Google and Slack cards on the same page appear only where their OAuth
  // apps are set up. Chat does not use these apps yet.
  { name: "connect", group: "record", href: "/dashboard/integrations", ready: true },
  // MEETINGS: already built (MASTER 16, package 17) — recording to
  // transcript, summary and actions; only `meeting-goal` (actions become a
  // goal's steps) was ever behind its own switch, which stays, as a
  // sub-feature, not a reason to hide the tile.
  { name: "meetings", group: "record", href: "/dashboard/meetings", ready: true },
  // 2. ΡΩΤΑ
  { name: "analyze", group: "ask", href: "/dashboard/data-analysis", ready: true },
  // DASHBOARDS (2026-12-23, the owner's specification 49): big numbers and
  // charts from the person's own data; it answers «how are we doing», so it
  // sits beside Analyze. Behind "dashboards-tool".
  { name: "dashboards", group: "ask", href: "/dashboard/dashboards", ready: true, switch: "dashboards-tool" },
  { name: "research", group: "ask", href: "/dashboard/deep-research", ready: true },
  // TRANSLATE: not a tool of its own yet — the `translate` switch still
  // gates the Translate button embedded inside Documents and the Site
  // builder, and that is the only place it lives. /dashboard/translate is
  // a new address (nothing existing used it) carrying the Coming Soon
  // screen until a free-standing paste-text-pick-a-language tool is built.
  { name: "translate", group: "ask", href: "/dashboard/translate", ready: true, switch: "translate-tool" },
  // CONTRACTS (2026-12-20, the owner's list of 510, 301-310): reading,
  // comparing and checking contracts sat half in Document and half in
  // Chat; a tile of its own, behind "contracts-tool".
  { name: "contracts", group: "ask", href: "/dashboard/contracts", ready: true, switch: "contracts-tool" },
  // 3. ΦΤΙΑΞΕ
  { name: "rebuild", group: "make", href: "/dashboard/rebuild", ready: true },
  { name: "site", group: "make", href: "/dashboard/website-builder", ready: true },
  // APPS: an app that saves data, from a description — planned, approved,
  // then run at /dashboard/app-builder/[id] (2026-12-19). /dashboard/apps
  // ALREADY EXISTS as a different, older feature (a hidden sidebar row, a
  // manually-typed tracker of app ideas — src/lib/modules.ts,
  // BuildModulePage) with its own rows in the database; giving this new
  // tile that same address would silently replace a reachable feature's
  // screen with Coming Soon. So this tile's address is new
  // (/dashboard/app-builder) and /dashboard/apps is untouched, still
  // reachable, listed in HIDDEN_FROM_ALL_TOOLS below.
  { name: "apps", group: "make", href: "/dashboard/app-builder", ready: true, switch: "apps-tool" },
  // GAMES: already built (MASTER 16, package 26); only the switch `games`
  // (owner+test-account only) stood between it and everyone, removed
  // 2026-10-24.
  { name: "games", group: "make", href: "/dashboard/games", ready: true },
  // DOCUMENT: line changed from "Documents, slides and sheets" to
  // "Documents and sheets" — Slides is its own tile now.
  { name: "document", group: "make", href: "/dashboard/documents", ready: true },
  // SHEETS: its own square (the owner, 2026-12-17: «kane ayto poy leei» to
  // a new «Φύλλα» tile, after Documents). Behind "sheets-tool"; saved as
  // you work since 2026-12-19 (api/sheets).
  { name: "sheets", group: "make", href: "/dashboard/sheets", ready: true, switch: "sheets-tool" },
  // SLIDES: already built (the "presentations" page, MASTER 16 package 13
  // and earlier); only the switch `tool-shell` stood in front of it
  // (removed 2026-10-23 along with the other nine).
  { name: "slides", group: "make", href: "/dashboard/presentations", ready: true },
  // POSTS: already built, same reason as Slides.
  { name: "posts", group: "make", href: "/dashboard/posts", ready: true },
  // No key needed since 2026-12-19: without the image key the tool opens on
  // DESIGN (logos, posters, infographics drawn as SVG, lib/images/image-design.ts);
  // photos still need the key and say so inside.
  { name: "image", group: "make", href: "/dashboard/images", ready: true },
  // 3D: brand new tool (the owner's "23. 3D: ΝΕΟ ΕΡΓΑΛΕΙΟ", 2026-10-31) —
  // the 25th tile, the owner's own piece 8 ("Τετράγωνο «3D» στο All
  // tools, στην ομάδα «Φτιάξε», μετά το Image"), added as a Σύντομα tile
  // now (same bootstrap every other half-built tool on this list gets)
  // so it is registered and reachable at all; it flips to `ready: true`
  // only once every piece of the directive passes.
  // 3D (2026-12-19): models from words, built from shapes and exported as
  // GLB / USDZ / STL in the browser; a model from photos still needs a provider.
  { name: "threeD", group: "make", href: "/dashboard/3d", ready: true, switch: "3d-tool" },
  // VIDEO: same reasoning as Apps — /dashboard/videos already exists as
  // the older manually-typed tracker (hidden sidebar row), so this tile's
  // address is new (/dashboard/video-studio) rather than overwriting it.
  // VIDEO (2026-12-19): motion graphics drawn and recorded in the browser,
  // without a video provider; filmed footage still needs one.
  { name: "video", group: "make", href: "/dashboard/video-studio", ready: true, switch: "video-tool" },
  // FILMS: no longer Σύντομα (the owner, 2026-12-30). ready:true drops the
  // grid mark; the "films-tool" switch still gates the page, so customers get
  // Coming Soon on tap until the owner opens it (pieces 5-9 still need
  // Video/Audio/Editing's own generators — docs/FILMS-HONESTY.md).
  { name: "films", group: "make", href: "/dashboard/films", ready: true, switch: "films-tool" },
  // EDITING (2026-12-19): the person's video cut into clips on the device —
  // vertical for Shorts, a look, a caption; the AI edit plan is not built.
  { name: "editing", group: "make", href: "/dashboard/editing", ready: true, switch: "editing-tool" },
  // AVATARS (2026-12-23): a drawn presenter speaking with a real sound,
  // recorded on the device; a photographic avatar still needs a provider.
  { name: "avatars", group: "make", href: "/dashboard/avatars", ready: true, switch: "avatars-tool" },
  // AUDIO (2026-12-19): music, effects, reading aloud and clean-up without
  // an audio provider; songs with a voice still need one.
  { name: "audio", group: "make", href: "/dashboard/audio", ready: true, switch: "audio-tool" },
  // CODING: its line stays "Write and fix code" rather than naming GitHub
  // (the owner's explicit instruction) until the GitHub App is set up
  // (NEEDS 11) and the connect/repository picker is visible to everyone.
  { name: "coding", group: "make", href: "/dashboard/coding", ready: true },
  // 4. ΤΡΕΞΕ ΜΟΝΟ ΤΟΥ
  { name: "agents", group: "runAlone", href: "/dashboard/agents", ready: true },
  { name: "automations", group: "runAlone", href: "/dashboard/automation", ready: true },
  // IOWORK, WITH PILOT INSIDE IT (the owner, 2026-12-03: «βγάλε το
  // τετραγωνάκι του pilot, κράτα του iowork, σε design σαν το pilot»). The
  // Pilot tile of 2026-12-01 is gone; its screen is this tile's page, and
  // /dashboard/pilot redirects here (lib/nav/early-redirects.ts).
  // IOWORK: no longer Σύντομα (the owner, 2026-12-30). ready:true drops the
  // grid mark and gives the owner and the test account the real tool; the
  // "iowork-tool" switch STAYS staff-only (not opened to everyone) and
  // apps-public stays closed, because no unsigned desktop build goes to
  // customers (docs/IOWORK-SECURITY-PLAN.md §9) — so a customer still gets
  // Coming Soon on tap until the owner opens it himself.
  { name: "iowork", group: "runAlone", href: "/dashboard/iowork", ready: true, switch: "iowork-tool" },
  // ASSISTANT (2026-12-29, the owner after the «Jarvis» videos): speak to
  // it and it opens, makes, searches and works on the computer through
  // IOWork's own chain. Runs on its own once called, so it sits here.
  { name: "assistant", group: "runAlone", href: "/dashboard/assistant", ready: true, switch: "assistant-tool" },
  // 5. ΟΡΓΑΝΩΣΕ
  { name: "projects", group: "organise", href: "/dashboard/projects", ready: true },
  // WHITEBOARD (2026-12-23, the owner's specification 50): a board of
  // notes, shapes and arrows drawn from words and arranged by hand; it
  // organises ideas, so it sits beside Projects. Behind "whiteboard-tool".
  { name: "whiteboard", group: "organise", href: "/dashboard/whiteboard", ready: true, switch: "whiteboard-tool" },
  // 6. ΜΑΘΕ
  // LEARN (2026-12-20, the owner's list of 510, 206-225, 390, 501): the
  // personal teacher, tests, flashcards and study plans fitted neither
  // Chat nor Games; the first big tile of this heading, behind "learn-tool".
  { name: "learn", group: "learn", href: "/dashboard/learn", ready: true, switch: "learn-tool" },
];

/** The six headings, in the order they are drawn. "learn" carries one big
 *  tile, Learn (2026-12-20), and the small ready-made jobs
 *  (lib/nav/quick-jobs.ts) that open Chat. */
export const ALL_TOOLS_GROUP_ORDER: readonly AllToolsGroupKey[] = ["record", "ask", "make", "runAlone", "organise", "learn"];

/** What the server found present, for availableTools. */
export type AllToolsPresence = { imageKey: boolean; switches?: Partial<Record<AllToolsSwitch, boolean>> };

/** The tools whose tile is the REAL tool: ready, and with whatever they
 *  need present. Everything else in ALL_TOOLS is still drawn — as a
 *  Coming Soon tile — so this is "which tile is live", not "which tile
 *  is shown". */
export function availableTools(presence: AllToolsPresence): readonly AllToolsEntry[] {
  return ALL_TOOLS.filter((t) => t.ready && (!t.needs || presence[t.needs]) && (!t.switch || presence.switches?.[t.switch] === true));
}

export const ALL_TOOLS_GROUPS: readonly { key: AllToolsGroupKey; hrefs: readonly string[] }[] = ALL_TOOLS_GROUP_ORDER.map((key) => ({
  key,
  hrefs: ALL_TOOLS.filter((t) => t.group === key).map((t) => t.href),
}));

/** The name key of each tool, by address. */
export const ALL_TOOLS_NAMES: Readonly<Record<string, AllToolsNameKey>> = Object.fromEntries(ALL_TOOLS.map((t) => [t.href, t.name]));

/**
 * Hidden from All tools, each with the reason. NOTHING HERE IS REMOVED:
 * every one still opens at its own address, from the search (⌘K) and,
 * where it has one, from the sidebar or Settings. The tools of the final
 * grid are not in this table — they are in ALL_TOOLS above.
 */
export const HIDDEN_FROM_ALL_TOOLS: Readonly<Record<string, string>> = {
  "/dashboard/timeline":
    "the Library is not a tile of the final grid (2026-10-23); its data is read by My Stuff, never moved, and the page is unchanged",
  "/dashboard/files":
    "Files merged into Analyze 2026-10-22: one square, at /dashboard/data-analysis, reads both data files and documents (components/analyze/analyze-shell.tsx). This address redirects there (carrying ?record=)",
  "/dashboard/apps":
    "an older, different feature at this same address — a manually-typed tracker of app ideas, not the generator the Apps tile promises (src/lib/modules.ts). It is unchanged and still reachable from the hidden sidebar row and the search; the new tile is /dashboard/app-builder, Coming Soon until it is built",
  "/dashboard/videos":
    "the same situation as /dashboard/apps: the older manually-typed tracker, unchanged, at a different address than the Video tile (/dashboard/video-studio, Coming Soon)",
  "/dashboard/ai-memory":
    "Memory is not a tile of the final grid; it opens from Settings and the search",
  "/dashboard/finance":
    "Finances is not a tile of the final grid; its data is read by My Stuff, never moved, and the page is unchanged",
  "/dashboard/sales":
    "Sales is not a tile of the final grid; its data is read by My Stuff, never moved, and the page is unchanged",
  "/dashboard/trading":
    "Trading is not a tile of the final grid; its data is read by My Stuff, never moved, and the page is unchanged",
  "/dashboard/mission":
    "Goals is inside Projects (2026-10-23: \"οι στόχοι μέσα του\"); the Goals page and address are unchanged",
  "/dashboard/predictions":
    "the name promises forecasts; it finds patterns in the account's own rows, with the sample each rests on, and behind the switch next-months it works out the next three months of Finances; it is not one of the squares of the final grid",
  "/dashboard/chat":
    "Ask me is a row of the sidebar itself (MASTER 14.1), so a square here would be a second door to the same room",
  "/dashboard/voice":
    "Voice is the microphone in every field (MASTER 14.1), not a tool of its own; the page still opens from Settings and the search",
  "/dashboard/search":
    "Search my records is the search itself (⌘K and the field on Home), not a square (MASTER 14.1)",
  "/dashboard/activity":
    "Activity is reached from the search (MASTER 14.1); its page and every card on it still open at its address",
  "/dashboard/reflection":
    "Your week becomes a message inside Goals (MASTER 14.1); until it does, it opens at its own address and from the search",
  "/dashboard/team":
    "Team belongs to Settings (MASTER 14.1), where the plan that includes it is managed; it still opens at its address",
  "/dashboard/business-health":
    "not among the tools in the final grid; it opens at its address and from the search",
};

export function allToolsGroupOf(href: string): AllToolsGroupKey | null {
  return ALL_TOOLS.find((t) => t.href === href)?.group ?? null;
}
