// HOW BIG IS THE SIDEBAR, AND CAN IT GROW BACK?
//
// It was eight groups and forty-five rows. Forty-five links down the left
// edge is not navigation, it is a directory — and nineteen of those rows
// were log modules that all render the same GenericList, i.e. nineteen
// spellings of "a table of your rows". V4.6 #3 made it four groups and
// sixteen rows; the owner's structure of 2026-09-04 made it four groups
// and twenty-one; the structure of 2026-09-05 made it six groups and
// twenty-three, organised by what a person came to do rather than by
// which table a thing lives in.
//
// The brief asked for the gate in the same breath as the change, and for
// the obvious reason: a sidebar is where every new feature wants to add
// one more link, each addition is individually reasonable, and forty-five
// is what "individually reasonable" adds up to over a year. So the limit
// is a build failure rather than a note.
//
// WHAT THIS FILE REFUSES TO DO is check the limit by counting `href:` in
// a string. Whether a row is DRAWN is decided by sidebarGroups(), which
// applies the role filter and then the `hidden` filter — so the count
// that matters is the one that function produces, and this file runs the
// real one out of lib/sidebar-visibility.ts rather than reimplementing
// its rules and then agreeing with itself.
//
// Run: node scripts/tests/sidebar-size.test.mjs
import { readFileSync, existsSync } from "node:fs";
import { loadTs, loadTsLinked } from "./load-ts.mjs";
import { groupBlocks } from "./lib/sidebar-source.mjs";
import { stripComments } from "../check-mutation-markers.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? "\n        " + detail : ""}`);
  }
}

// THE LIMITS, AND WHAT EACH MOVE COST TO ARGUE FOR.
//
// SIX GROUPS SINCE 2026-09-05, up from four. The four were Work · Build ·
// See · Settings, and two of those named a posture rather than an action.
// The six — Make · Ask · Run · See · Organise · Settings — are all verbs,
// and each one answers "what am I here to do". A group is cheap in rows
// and expensive in scroll: six headings cost 264px of the drawer on a
// phone before a single link is drawn, which is why this number moves by
// argument and not by convenience.
const MAX_GROUPS = 6;
// AND THE CEILING IS ABOUT THE SCREEN, WHICH IS NOT WHERE IT WAS BEING
// MEASURED (2026-09-26).
//
// The paragraph above prices a group in pixels — 264px of the drawer on
// a phone before a single link is drawn — and then the check applied
// that price to `groups.length`, the number of groups DECLARED in
// lib/sidebar-nav.ts. Those were the same number for as long as every
// declared group drew rows, and the day they stopped being the same the
// check failed for a sidebar that had not changed by one pixel: the
// declared structure added Connect, Business, Engineering, Verify and
// Personal, in which every row is `notBuilt`, so `visibleGroups` empties
// all five and drops them and nothing reaches the screen.
//
// A DECLARED GROUP COSTS NOTHING UNTIL IT DRAWS. So the pixel ceiling
// moves to the number it was always about — section 3 already measures
// it, for both roles, through the real filter — and the declaration gets
// a ceiling of its own, which is a different argument: not scroll, but
// how many places a person has to consider before deciding where a
// feature lives. Eleven is the owner's structure of 2026-09-26; it moves
// by argument, like the six.
const MAX_DECLARED_GROUPS = 11;
// A CEILING WITH NO FLOOR IS SATISFIED BY ZERO. Both limits in this file
// are "at most", and at most six groups is true of no groups at all — so
// a config that collapsed, or a parse that stopped matching, would read
// as a tidier sidebar rather than as a broken one. The two floors below
// are the "did it collapse" guard.
//
// THEY ARE DELIBERATELY NOT THE AGREED NUMBERS. Six groups and
// twenty-five rows are pinned by name, position and count in
// scripts/tests/sidebar-structure.test.mjs, which is the file to edit
// when the structure changes. Repeating those numbers here would mean
// two files to update for every added row and one of them going stale —
// this repository has been bitten by exactly that twice, both times by a
// number restated instead of derived. These sit below the agreed values
// on purpose: far enough under that ordinary movement never touches
// them, far enough over zero that an emptied config cannot pass.
const MIN_GROUPS = 4;
const MIN_DRAWN_ITEMS = 15;
// TWENTY-THREE SINCE 2026-09-05, up from twenty-one, and the two extra
// rows are named: /dashboard/voice and /dashboard/predictions, two
// features that were complete and had nowhere to stand.
//
// THE STRUCTURE THAT WAS PROPOSED HELD THIRTY-FIVE. Twelve of those
// twelve-over-twenty-three were rows for things this product does not do:
// four tracking logs under a heading that promises generation (Images,
// Videos, Presentations, Posts — see lib/build-modules.ts), three routes
// that do not exist at all (a desktop agent, a public API, Projects), and
// PDF, which is a download button inside a document rather than a place.
// Every one of them was left out, and that is the difference between
// twenty-three and thirty-five.
//
// The limit exists to stop the sidebar sliding back towards the
// forty-five rows it had, so it moves when somebody decides it should and
// never because a row was added quietly: this number and this paragraph
// are what a reviewer sees in the diff.
//
// TWENTY-FOUR SINCE V5 #21, and the extra row is one of the four named
// above: Presentations. It was left out of the 2026-09-05 structure
// because it opened a notes form, not because the owner did not ask for
// it — the structure asked for it by name. The row is drawn now because
// api/presentations/generate reaches a model and exports a deck, which
// is the condition the paragraph above set.
//
// TWENTY-FIVE SINCE V5 #22: Posts, the second of the four. There was no
// page to hide — the Content log is a different thing — and the row is
// drawn now because api/posts/generate reaches a model and writes one
// post per platform. The other two (Images, Videos) are still out, for
// the same reason they were.
//
// TWENTY-SEVEN SINCE UNIVERSAL MEMORY, and the extra row is a SPLIT rather
// than an addition. One row said "AI Memory" and its own hint said "What
// the AI remembers about you." in all ten languages; the page it opened
// searched your module records and contained no reference to chat_memory
// at all, while the help article for chat memory linked to it. Two things
// wearing one name is what made that possible, so they are two rows now —
// "Search my records" at /dashboard/search and "What it remembers" at
// /dashboard/ai-memory — and ai-memory.test.mjs §5 holds them to different
// names in every language.
//
// TWENTY-EIGHT SINCE V6 #1: Meetings, and the position was decided
// before the feature existed rather than argued about on the day it
// shipped. The row sat in lib/sidebar-nav.ts carrying `notBuilt: true`
// from the round that chose where it belongs — beside the goals its
// actions become — so the whole change is one word coming off.
//
// It is drawn now because it meets the condition the paragraphs above
// set for every row before it: api/meetings/transcribe reaches a
// provider and produces a transcript, and api/meetings/[id]/analyse
// reaches a model and produces a summary and a list of proposals. The
// three rows still held (Music, Browser agent, Computer agent) meet none
// of it, and feature-catalog.test.mjs holds that count at three.
// 28 -> 29: Pilot (2026-12-01) in the Run group.
const MAX_DRAWN_ITEMS = 29;

// The real filters, executed. lib/sidebar-visibility.ts imports no icons
// precisely so this is possible — see its header.
const { visibleGroups, sidebarGroups } = await loadTs("src/lib/sidebar-visibility.ts");

const navSrc = readFileSync("src/lib/sidebar-nav.ts", "utf8");

// ---------------------------------------------------------------------
console.log("== 1. the config is read, and read completely ==");
// Parsed rather than imported because lib/sidebar-nav.ts imports forty
// icons from lucide-react, which scripts/tests may not reach. The parse
// is then CROSS-CHECKED against an independent count below, so a regex
// that quietly stops matching cannot under-report the size and turn this
// whole file green.
const groups = [];
// THE GROUP BOUNDARY IS DEFINED ONCE, in lib/sidebar-source.mjs. Three
// gates carried their own copy of this regex and the same paragraph about
// comments being allowed inside it; all three went red together on
// 2026-09-19 when `collapsible` — which every copy used as its anchor —
// was removed along with the collapse itself.
const marks = groupBlocks(navSrc);
for (let i = 0; i < marks.length; i++) {
  const body = marks[i].body;
  // Each item runs from its own `href:` to the next one, so multi-line and
  // one-line object literals both fall out without a parser.
  const chunks = body.split(/href:\s*/).slice(1);
  groups.push({
    heading: marks[i].heading,
    items: chunks.map((chunk) => {
      const upToNext = chunk;
      return {
        href: upToNext.match(/^["'`]([^"'`]+)["'`]/)?.[1] ?? upToNext.match(/^([A-Z_]+)\.href/)?.[1] ?? null,
        // The flags belong to THIS item: read only as far as the next
        // `label:`, which every item has and which follows its href.
        ...(/hidden:\s*true/.test(upToNext.split(/\n\s*\{/)[0]) ? { hidden: true } : {}),
        ...(/ownerOnly:\s*true/.test(upToNext.split(/\n\s*\{/)[0]) ? { ownerOnly: true } : {}),
        // A DECLARED POSITION IS NOT A ROW. Without this the four
        // not-yet-built entries counted against the drawn limit and the
        // gate reported thirty-one rows for a sidebar that draws
        // twenty-seven — a ceiling failing on rows nobody can see, which
        // is the way to teach somebody to raise a ceiling.
        ...(/notBuilt:\s*true/.test(upToNext.split(/\n\s*\{/)[0]) ? { notBuilt: true } : {}),
        // A RETIRED ROW IS NOT DRAWN EITHER, and its flag carries prose
        // rather than `true` — so it is matched on the key. Without this
        // the count of drawn rows includes the marketplace, which no
        // surface offers any more; the ceiling would still pass, which is
        // precisely how an over-count survives unnoticed.
        ...(/retired:\s*["'`+]/.test(upToNext.split(/\n\s*\{/)[0]) ? { retired: "declared" } : {}),
        // icon is required by the type but irrelevant here.
        label:
          upToNext.match(/label:\s*["'`]([^"'`]+)["'`]/)?.[1] ??
          // CREATE_NAV_ITEM.label and friends: read the constant out of
          // lib/modules.ts rather than printing "?" in the evidence this
          // file exists to produce.
          upToNext.match(/label:\s*([A-Z_]+)\.label/)?.[1] ??
          "?",
        icon: null,
      };
    }),
  });
}

const parsedItems = groups.flatMap((g) => g.items);
// AN INDEPENDENT SECOND COUNT. `parsedItems.length` is what the regex
// above believes; this is what the file plainly contains. If they ever
// disagree, the parse dropped rows on the floor and every limit below
// would be measuring a smaller sidebar than the one that ships.
const rawHrefCount = (navSrc.match(/^\s*(\{\s*)?href:/gm) ?? []).length;
check(
  `the parse found every item (${parsedItems.length} parsed, ${rawHrefCount} href: lines)`,
  parsedItems.length === rawHrefCount && parsedItems.length > 0,
  `${parsedItems.length} vs ${rawHrefCount} — the parse and the file disagree, so the counts below are not about this sidebar`
);
check(
  "and every parsed item resolved an href",
  parsedItems.every((i) => i.href),
  parsedItems.filter((i) => !i.href).map((i) => i.label).join(", ")
);
check(
  `the group scan found groups (${groups.length})`,
  groups.length > 0,
  "a limit checked against zero groups passes for the wrong reason"
);

// ---------------------------------------------------------------------
console.log(`\n== 2. at most ${MAX_GROUPS} groups ==`);
console.log(`        ${groups.map((g) => g.heading).join(" · ")}`);
check(
  `${groups.length} groups declared, limit ${MAX_DECLARED_GROUPS}`,
  groups.length <= MAX_DECLARED_GROUPS,
  `${groups.length} groups: ${groups.map((g) => g.heading).join(", ")}`
);
// THE PIXEL CEILING, ON THE NUMBER THAT COSTS PIXELS. Section 3 asserts
// this per role as well; it is stated here too because this is the
// section whose header carries the argument, and a reader who takes the
// number above for the screen count would be reading the wrong one.
{
  const headingsDrawn = sidebarGroups(groups, true).length;
  check(
    `${headingsDrawn} headings on screen, limit ${MAX_GROUPS}`,
    headingsDrawn <= MAX_GROUPS,
    `${headingsDrawn} headings for the role that sees the most`
  );
}
check(
  `...and at least ${MIN_GROUPS}, so an emptied config cannot pass a ceiling`,
  groups.length >= MIN_GROUPS,
  `${groups.length} groups — the sidebar collapsed, or the parse stopped matching`
);

// ---------------------------------------------------------------------
console.log(`\n== 3. at most ${MAX_DRAWN_ITEMS} rows are actually DRAWN ==`);
// Through the real sidebarGroups(), for BOTH roles. An owner sees the
// most rows, so the owner count is the one the limit has to hold for —
// but the non-owner count is asserted too, because a filter that started
// returning everything to everybody would otherwise show up only as a
// security bug and never as a size one.
for (const isOwner of [true, false]) {
  const drawn = sidebarGroups(groups, isOwner);
  const rows = drawn.flatMap((g) => g.items);
  console.log(
    `        ${isOwner ? "owner    " : "non-owner"}: ${drawn.length} groups, ${rows.length} rows — ${rows
      .map((i) => i.label)
      .join(", ")}`
  );
  check(
    `${isOwner ? "owner" : "non-owner"}: ${rows.length} rows drawn, limit ${MAX_DRAWN_ITEMS}`,
    rows.length <= MAX_DRAWN_ITEMS,
    `${rows.length} rows`
  );
  check(
    `${isOwner ? "owner" : "non-owner"}: ...and at least ${MIN_DRAWN_ITEMS} rows drawn`,
    rows.length >= MIN_DRAWN_ITEMS,
    `${rows.length} rows — a sidebar this small is a collapse, not a tidy-up`
  );
  check(
    `${isOwner ? "owner" : "non-owner"}: ${drawn.length} groups drawn, limit ${MAX_GROUPS}`,
    drawn.length <= MAX_GROUPS,
    `${drawn.length} groups`
  );
}

// ---------------------------------------------------------------------
console.log("\n== 4. THE ROLE FILTER STILL WORKS — hiding must never reveal ==");
// The one thing the consolidation could quietly break. `sidebarGroups`
// composes `visibleGroups` and then drops hidden items; if that order
// were ever reversed, or if the composition were replaced by a copy that
// forgot the role filter, an owner-only page would appear in every
// user's nav. The nav had no role at all until Business health was added
// to it, and this is what stops that being re-learned.
const ownerOnlyItems = parsedItems.filter((i) => i.ownerOnly);
check(
  `there is an owner-only item to test with (${ownerOnlyItems.length})`,
  ownerOnlyItems.length > 0,
  "with none, every assertion in this section is vacuously true"
);
for (const item of ownerOnlyItems) {
  const forOwner = sidebarGroups(groups, true).flatMap((g) => g.items).map((i) => i.href);
  const forUser = sidebarGroups(groups, false).flatMap((g) => g.items).map((i) => i.href);
  const paletteUser = visibleGroups(groups, false).flatMap((g) => g.items).map((i) => i.href);
  const paletteOwner = visibleGroups(groups, true).flatMap((g) => g.items).map((i) => i.href);
  // OWNER-ONLY AND HIDDEN ARE TWO DIFFERENT AXES, and since 2026-09-04
  // three items are both: costs, routing and system-health are the
  // owner's operational pages, kept out of the drawn sidebar and reachable
  // from the palette. `sidebarGroups` drops hidden rows, so requiring
  // every owner-only item in the OWNER'S SIDEBAR would fail on exactly the
  // arrangement that is wanted. What must hold either way is that the
  // owner can reach it and nobody else can: a drawn one in the sidebar, a
  // hidden one in the palette.
  check(
    `${item.href}: the owner sees it`,
    item.hidden ? paletteOwner.includes(item.href) : forOwner.includes(item.href)
  );
  check(`${item.href}: nobody else does, in the sidebar`, !forUser.includes(item.href));
  // AND NOT IN THE COMMAND PALETTE EITHER. Filtering the sidebar alone
  // would put every hidden page back one keystroke away, which is not
  // hiding it, only moving it.
  check(`${item.href}: nor in the command palette`, !paletteUser.includes(item.href));
}

// ---------------------------------------------------------------------
console.log("\n== 5. A SMALLER SIDEBAR IS NOT A SMALLER APP ==");
// Consolidating a nav is one keystroke from deleting entries rather than
// grouping them, and a deleted entry leaves the page live but findable
// from nowhere: the command palette is built from THIS SAME LIST, so an
// item dropped here is dropped from search too.
//
// Every href the eight-group sidebar carried, listed so the loss of any
// one of them is a build failure rather than a thing somebody notices in
// a month. /dashboard/timeline is here under its newer label ("Mine",
// then "Library" from 2026-10-14); the label is allowed to change, the
// destination is not.
const BEFORE_V46_3 = [
  "/dashboard/overview", "/dashboard/create", "/dashboard/chat", "/dashboard/timeline",
  "/dashboard/favorites", "/dashboard/mission", "/dashboard/reflection", "/dashboard/memory",
  "/dashboard/documents", "/dashboard/files", "/dashboard/deep-research",
  "/dashboard/agents", "/dashboard/website-builder", "/dashboard/published",
  "/dashboard/form-submissions", "/dashboard/data-analysis", "/dashboard/coding",
  "/dashboard/websites", "/dashboard/apps", "/dashboard/images", "/dashboard/videos",
  "/dashboard/presentations", "/dashboard/campaigns",
  "/dashboard/analytics", "/dashboard/finance", "/dashboard/business-health",
  "/dashboard/content", "/dashboard/sales", "/dashboard/products", "/dashboard/research",
  "/dashboard/learning",
  "/dashboard", "/dashboard/competitors", "/dashboard/decisions", "/dashboard/feedback",
  "/dashboard/trading", "/dashboard/trading-workflow", "/dashboard/product-workflow",
  "/dashboard/automation", "/dashboard/integrations",
  "/dashboard/marketplace",
  "/dashboard/settings", "/dashboard/team", "/dashboard/affiliate", "/help",
];
check(
  `the before-list is the size it claims (${BEFORE_V46_3.length})`,
  BEFORE_V46_3.length === 45 && new Set(BEFORE_V46_3).size === 45,
  `${BEFORE_V46_3.length} entries, ${new Set(BEFORE_V46_3).size} distinct`
);
// Three hrefs come from constants in lib/modules.ts, so the parse yields
// the constant's NAME; resolve those before comparing.
const CONSTANT_HREFS = {
  OVERVIEW_NAV_ITEM: "/dashboard/overview",
  CREATE_NAV_ITEM: "/dashboard/create",
  CHAT_NAV_ITEM: "/dashboard/chat",
  TIMELINE_NAV_ITEM: "/dashboard/timeline",
  MISSION_NAV_ITEM: "/dashboard/mission",
  REFLECTION_NAV_ITEM: "/dashboard/reflection",
  SETTINGS_NAV_ITEM: "/dashboard/settings",
};
const modulesSrc = readFileSync("src/lib/modules.ts", "utf8");
for (const [name, expected] of Object.entries(CONSTANT_HREFS)) {
  // READ FROM lib/modules.ts, not trusted. If one of those constants is
  // repointed, this map would otherwise keep asserting the old address.
  const actual = modulesSrc.match(new RegExp(`${name} = \\{ href: "([^"]+)"`))?.[1];
  check(`${name} still points at ${expected}`, actual === expected, String(actual));
}
const nowHrefs = new Set(parsedItems.map((i) => CONSTANT_HREFS[i.href] ?? i.href));

// A REDIRECT IS NOT A LOSS, and it is the one way an address may leave
// this list. /dashboard/memory is the case that made this necessary: two
// pages were called "Memory" — one searched your records, the other did
// not exist — so the record search moved to /dashboard/search and what the
// chat remembers took /dashboard/ai-memory. The old address still answers,
// permanently, which is the whole point.
//
// READ FROM THE ROUTE, not from a list here. A second list would let this
// pass over a redirect somebody deleted, which is exactly the failure the
// section is about. The target has to be a destination the sidebar or the
// palette can still reach, so a redirect into nowhere is still a loss.
//
// Since 2026-10-04 the target may come from PERMANENT_MOVES in
// lib/nav/early-redirects.ts, which proxy.ts answers first (issue
// #61). The route still has to name the table for its own address, so a
// deleted page is still a loss; the table is run, not read.
const { PERMANENT_MOVES } = await loadTsLinked("src/lib/nav/early-redirects.ts");
function redirectsToALiveDestination(href) {
  const route = `src/app${href}/page.tsx`;
  if (!existsSync(route)) return false;
  const code = readFileSync(route, "utf8");
  const literal = code.match(/permanentRedirect\("([^"]+)"\)/)?.[1];
  const viaTable = code.includes(`permanentRedirect(PERMANENT_MOVES["${href}"])`) ? PERMANENT_MOVES[href] : undefined;
  const target = literal ?? viaTable;
  return Boolean(target) && nowHrefs.has(target);
}
const lost = BEFORE_V46_3.filter((href) => !nowHrefs.has(href) && !redirectsToALiveDestination(href));
check(
  `all ${BEFORE_V46_3.length} destinations survived the consolidation`,
  lost.length === 0,
  lost.length ? `unreachable from the sidebar AND from the command palette: ${lost.join(", ")}` : ""
);

// ---------------------------------------------------------------------
console.log("\n== 6. every hidden row is still reachable ==");
// `hidden` means "not drawn", never "gone". The proof is that the same
// config, through the palette's filter rather than the sidebar's, still
// contains it — and that the hub page which lists them is built from
// that same filter.
const hidden = parsedItems.filter((i) => i.hidden);
check(`there are hidden rows to check (${hidden.length})`, hidden.length > 0);
const paletteHrefs = new Set(visibleGroups(groups, true).flatMap((g) => g.items).map((i) => i.href));
const missingFromPalette = hidden.filter((i) => !paletteHrefs.has(i.href));
check(
  "every hidden row is still in the command palette",
  missingFromPalette.length === 0,
  missingFromPalette.map((i) => i.href).join(", ")
);
// COMMENTS ARE NOT CODE — and this file learned it from its own mutation
// suite. The two checks below were written against the raw source, and
// the hub page's header comment explains its wiring in the very words
// they look for. Swapping the real call for sidebarGroups left the
// comment behind, the regex matched the prose, and the gate stayed green
// on a page that had stopped doing the thing it was checked for. Three
// other gates in this directory had the same fault against the same
// stripper; this one was found by mutating the instrument rather than by
// reading it.
const hubPage = stripComments(readFileSync("src/app/dashboard/records/page.tsx", "utf8"));
check(
  "the hub page is built from visibleGroups, not sidebarGroups",
  /visibleGroups\(\s*\n?\s*ALL_SIDEBAR_GROUPS/.test(hubPage),
  "if it used sidebarGroups it would list exactly the rows the sidebar already shows, and none of the ones it hides"
);
check(
  "...and it applies the role filter server-side",
  /isAdminEmail\(user\.email\)/.test(hubPage),
  "an owner-only entry must never be in a non-owner's payload"
);

console.log(`\n${failures.length === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
