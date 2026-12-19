#!/usr/bin/env node
/*
 * CAN THE GATES SEE THE SIDEBAR RESTRUCTURE COME UNDONE?
 *
 * Eight groups became four and nineteen log screens became one row. Every
 * way that can go wrong is quiet:
 *
 *   - a page stops being reachable at all, and the menu just looks tidier
 *   - the palette drops the nineteen, and search stops finding them
 *   - a tracker moves back under Build, and the heading lies again
 *   - a second pinned row appears, and "the one action" stops meaning it
 *   - an old heading creeps back, and there are five groups again
 *
 * DIFFERENT DIMENSIONS, ON PURPOSE — the sixth way a gate lies is that
 * every mutation probes the same property. These are grouped by what
 * each attacks and the suite fails if any dimension is left with one.
 *
 * Run: node scripts/tests/sidebar-groups.mutation.mjs
 */
import { readFileSync } from "node:fs";
// writeFileSync from the sidecar helper, not node:fs — a run killed
// mid-mutation has no finally, and the sidecar is what heals the tree on
// the next run. Convention introduced on main after this suite was
// written; scripts/tests/mutation-sidecar.test.mjs enforces it.
import { writeFileSync } from "./lib/sidecar-write.mjs";
import { execFileSync } from "node:child_process";

const NAMING = "scripts/tests/sidebar-naming.test.mjs";
const TOOLTIPS = "scripts/tests/sidebar-and-tooltips.test.mjs";
const NAV = "src/lib/sidebar-nav.ts";
const SIDEBAR = "src/components/dashboard/sidebar.tsx";
const PALETTE = "src/components/dashboard/command-palette.tsx";
// The groups are assembled and drawn by the grid the page renders (D.6).
const TOOLS_PAGE = "src/components/tools/tools-grid.tsx";
// Since MASTER 14.1 (2026-10-07) Integrations and Help are linked from here.
const SETTINGS_PAGE = "src/app/dashboard/settings/page.tsx";
const TARGETS = [NAV, SIDEBAR, PALETTE, TOOLS_PAGE, SETTINGS_PAGE];

const MUTANTS = [
  // ---- A. NOTHING BECAME UNREACHABLE --------------------------------
  {
    dimension: "A. reachability",
    gate: NAMING,
    name: "a tracker drops out of the records list and out of the product",
    file: NAV,
    from: '      { href: "/dashboard/campaigns", label: "Campaigns", icon: MODULE_ICONS.campaigns, hintKey: "campaigns", hidden: true },\n',
    to: "",
    expect: "is under See, or holds a declared position under Make",
  },
  {
    dimension: "A. reachability",
    gate: NAMING,
    name: "the trackers' group is renamed, so the logs have no home the gate can find",
    from: '    heading: "See",',
    to: '    heading: "Records",',
    file: NAV,
    expect: "the group the logs live in exists",
  },
  {
    dimension: "A. reachability",
    gate: TOOLTIPS,
    name: "the palette stops searching the nineteen",
    file: PALETTE,
    from: "  visibleGroups(ALL_SIDEBAR_GROUPS, isOwner).flatMap((group) => group.items);",
    to: "  visibleGroups(ALL_SIDEBAR_GROUPS, isOwner).flatMap((group) => group.items.filter((item) => !item.hidden));",
    expect: "searches hidden items too",
  },

  // ---- B. THE HEADING STILL MEANS WHAT IT SAYS ----------------------
  {
    dimension: "B. build means build",
    gate: NAMING,
    name: "a row is added to Make that nobody justified",
    file: NAV,
    from: '      { href: "/dashboard/coding", label: "AI Coding", icon: MODULE_ICONS.coding, hintKey: "coding" },',
    to: '      { href: "/dashboard/coding", label: "AI Coding", icon: MODULE_ICONS.coding, hintKey: "coding" },\n      { href: "/dashboard/favorites", label: "Favorites", icon: FAVORITES_ICON, hintKey: "favorites" },',
    expect: "every remaining Make item is one somebody justified",
  },
  {
    dimension: "B. build means build",
    gate: NAMING,
    // DRAWN under Make, which is what the rule became on 2026-09-12 with
    // the declared-position work. Images is IN the Make group already, as
    // a position held with `hidden: true`, and the defect is the flag
    // coming off before the page generates anything. This mutant anchored
    // on the Voice row until that day — Voice moved to Ask, so it was
    // adding a tracker to a different group and the gate was right to
    // stay green.
    name: "a tracker is DRAWN under Make",
    file: NAV,
    from: '      { href: "/dashboard/images", label: "Images", icon: MODULE_ICONS.images, hintKey: "images", hidden: true },',
    to: '      { href: "/dashboard/images", label: "Images", icon: MODULE_ICONS.images, hintKey: "images" },',
    expect: "no tracking-only module is DRAWN under Make",
  },

  // ---- C. FOUR GROUPS, NAMED FOR WHAT SOMEBODY IS DOING -------------
  {
    dimension: "C. four groups",
    gate: NAMING,
    name: "an old noun heading creeps back",
    file: NAV,
    from: '    heading: "Make",',
    to: '    heading: "Operations",',
    expect: "no heading key points at a heading that does not exist",
  },
  {
    dimension: "C. four groups",
    gate: TOOLTIPS,
    // THE DEFECT MOVED TWICE IN A WEEK, and this is the third version of
    // the same slot. It was "a group loses its triangle"; then, when the
    // pin was removed on 2026-09-12, "a group is pinned open again"; and
    // on 2026-09-19 the collapse itself went, because pinning nothing
    // open meant five of six headings stood over nothing on every screen.
    //
    // What is left to break is the collapse coming BACK — which reads in
    // review as a small convenience and is the exact state production
    // reported as "the sidebar shows Run and NO rows".
    name: "the collapse returns, defaulted to open",
    // RE-ANCHORED 2026-10-04: the groups are drawn on All tools now
    // (the sidebar of ΣΥΣΤΗΜΑ DESIGN has none), so that is where it
    // would come back.
    // RE-ANCHORED 2026-10-24: the final grid's big-tile row reads
    // `group.big.map(bigTile)` (lib/nav/all-tools.ts tiles), not
    // `group.items.map(tile)`.
    file: TOOLS_PAGE,
    from: "{group.big.map(bigTile)}",
    to: "{expanded ? group.big.map(bigTile) : null}",
    expect: "every row with items is drawn, unconditionally",
  },
  {
    dimension: "C. four groups",
    gate: TOOLTIPS,
    // THE OWNER ASKED FOR THIS ONE BY NAME: "Mutation: empty a group ->
    // red". It empties Run in the config — the group whose emptiness was
    // reported from production — and requires a gate to say so.
    //
    // sidebarGroups() drops a group with no items, so the SCREEN recovers
    // and shows five headings instead of six. That is why the check it
    // trips is the group COUNT rather than an emptiness check: a group
    // that vanishes entirely is the other way this defect presents, and
    // it is just as invisible in a declaration that still lists it.
    name: "the Run group is emptied",
    file: NAV,
    // RE-ANCHORED 2026-09-24: the Marketplace row it also covered
    // became a multi-line object when it was retired. The two rows
    // left in the group are what the mutant needs — hiding every row
    // in a group must empty it.
    // RE-ANCHORED AGAIN 2026-10-04: AI Agents was retired, so Automation
    // is the one row left drawn in Run, and hiding it is what empties it.
    // RE-ANCHORED AGAIN 2026-12-19: IOWork joined Run on 2026-12-03, so
    // hiding Automation alone left a row drawn — both are hidden now.
    from: '      { href: \"/dashboard/automation\", label: \"Automation\", icon: MODULE_ICONS.automation, hintKey: \"automation\" },\n      // IOWork, with Pilot inside it (2026-12-03). Was \"/dashboard/pilot\", which now redirects here.\n      { href: \"/dashboard/iowork\", label: \"Pilot\", icon: PILOT_ICON, hintKey: \"pilot\" },',
    to: '      { href: \"/dashboard/automation\", label: \"Automation\", icon: MODULE_ICONS.automation, hintKey: \"automation\" , hidden: true },\n      // IOWork, with Pilot inside it (2026-12-03). Was \"/dashboard/pilot\", which now redirects here.\n      { href: \"/dashboard/iowork\", label: \"Pilot\", icon: PILOT_ICON, hintKey: \"pilot\", hidden: true },',
    // RE-NAMED 2026-10-01, not relaxed. The check this trips was
    // rewritten when the five all-notBuilt groups arrived: "every
    // declared group still draws rows" stopped being the rule, because
    // Connect and the other four are declared and draw nothing ON
    // PURPOSE. The population split into live groups and held ones, and
    // the sentence moved with it. The mutant still goes red on exactly
    // the defect it was written for — a live group emptied by accident
    // — and the runner was right to refuse a stale expectation rather
    // than count it as caught.
    expect: "every group with a live row draws it",
  },

  // ---- R. THE RAIL (2026-10-02) ----------------------------------------
  {
    dimension: "R. the rail",
    gate: TOOLTIPS,
    // RE-ANCHORED 2026-10-04: the recent list is the account's now, and
    // the regression is the browser keeping it again.
    //
    // AND AGAIN 2026-10-17, because the line this hung on is gone. It
    // used to append a second storage call beside the sidebar's one
    // legitimate one, the «Collapse sidebar» key; the owner removed
    // that button and the narrow rail is CSS now, so the sidebar makes
    // no storage call at all and there was nothing to append to. It
    // hangs on the pin/remove handler instead — the only place in the
    // file where a browser-kept list would plausibly be written.
    name: "the sidebar starts keeping the recent list in the browser again",
    file: SIDEBAR,
    from: "  const act = async (action: RecentAction, href: string) => {\n    const before = list;",
    to: '  const act = async (action: RecentAction, href: string) => {\n    const before = list;\n    window.localStorage.setItem("ionexa.recentTools", "[]");',
    expect: "nothing at all is remembered across a reload",
  },
  {
    dimension: "R. the rail",
    gate: TOOLTIPS,
    name: "the All tools grid lists the hidden trackers",
    file: TOOLS_PAGE,
    from: "sidebarGroups(MAIN_SIDEBAR_GROUPS, isOwner)",
    to: "visibleGroups(MAIN_SIDEBAR_GROUPS, isOwner)",
    expect: "...and so does the All tools page",
  },

  // ---- D. ONE ACTION, NOT A PINNED BLOCK ----------------------------
  {
    dimension: "D. one action",
    gate: TOOLTIPS,
    name: "the sidebar renders the hidden trackers after all",
    file: SIDEBAR,
    // RE-ANCHORED 2026-10-02: the rail draws New, Recent and All tools,
    // and the tool list reaches it only through the Recent lookup below.
    from: "    () => sidebarGroups([...MAIN_SIDEBAR_GROUPS, SETTINGS_GROUP], isOwner).flatMap((g) => g.items),",
    to: "    () => visibleGroups([...MAIN_SIDEBAR_GROUPS, SETTINGS_GROUP], isOwner).flatMap((g) => g.items),",
    expect: "hidden",
  },
  {
    dimension: "D. one action",
    gate: TOOLTIPS,
    name: "Integrations loses its only door",
    // RE-ANCHORED 2026-10-07: All tools no longer draws the Settings
    // block (MASTER 14.1); the Settings page links Integrations instead.
    file: SETTINGS_PAGE,
    from: '              { href: "/dashboard/integrations", label: tKey("sidebar.items.integrations") },\n',
    to: "",
    expect: "Integrations and the Help Centre are reached from the Settings page",
  },
];

function runGate(gate) {
  try {
    execFileSync(process.execPath, [gate], { encoding: "utf8", stdio: "pipe" });
    return { green: true, failed: [] };
  } catch (e) {
    const out = String(e.stdout ?? "") + String(e.stderr ?? "");
    return {
      green: false,
      failed: [...out.matchAll(/^ {2}FAIL {2}(.+)$/gm)].map((m) => m[1].trim()),
    };
  }
}

console.log("sidebar-groups mutations\n");
const originals = new Map(TARGETS.map((f) => [f, readFileSync(f, "utf8")]));
const restoreAll = () => {
  for (const [file, text] of originals) writeFileSync(file, text);
};

let caught = 0;
const missed = [];
const byDimension = new Map();
try {
  for (const gate of [NAMING, TOOLTIPS]) {
    const base = runGate(gate);
    console.log(`baseline: ${gate.split("/").pop()} is ${base.green ? "GREEN" : "RED"}`);
    if (!base.green) {
      console.log(`\nBASELINE IS RED.\n  ${base.failed.join("\n  ")}`);
      process.exit(1);
    }
  }
  for (const m of MUTANTS) {
    byDimension.set(m.dimension, (byDimension.get(m.dimension) ?? 0) + 1);
    if (!originals.get(m.file).includes(m.from)) {
      missed.push({ ...m, why: `the mutation target no longer exists in ${m.file}` });
      console.log(`  MISSED  ${m.name}`);
      continue;
    }
    writeFileSync(m.file, originals.get(m.file).replace(m.from, m.to));
    const result = runGate(m.gate);
    restoreAll();
    const named = result.failed.find((f) => f.includes(m.expect));
    if (named) {
      caught++;
      console.log(`  CAUGHT  ${m.name}\n          -> ${named}`);
    } else {
      missed.push({
        ...m,
        why: result.green
          ? "the gate stayed green"
          : `red, but not on "${m.expect}" — on: ${result.failed.slice(0, 3).join(" | ")}`,
      });
      console.log(`  MISSED  ${m.name}`);
    }
  }
} finally {
  restoreAll();
}

console.log("\ndimensions probed:");
const thin = [];
for (const [dimension, count] of [...byDimension].sort()) {
  console.log(`  ${count} x ${dimension}`);
  if (count < 2) thin.push(dimension);
}
if (thin.length > 0) console.log(`\nTHIN DIMENSIONS (one mutant each): ${thin.join(", ")}`);

console.log(`\n${caught} of ${MUTANTS.length} mutations caught.`);
if (missed.length > 0) {
  console.log("\nHOLES:");
  for (const m of missed) console.log(`  - ${m.name}\n    ${m.why}`);
}
if (missed.length > 0 || thin.length > 0) process.exit(1);
console.log(`Every clause holds, across ${byDimension.size} dimensions.`);
