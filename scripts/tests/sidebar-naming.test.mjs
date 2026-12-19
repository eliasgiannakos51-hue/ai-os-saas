// What the sidebar promises, and whether the app delivers it.
//
// TWO FAULTS, and the second is the one that reaches a user.
//
// 1. FOUR GROUP HEADINGS WERE NEVER TRANSLATED. sidebar-label-keys.ts
//    mapped Create / My Business / Track / Insights while sidebar-nav.ts
//    rendered Workspace / Build / Business / Strategy — so
//    translatedHeading() fell through and printed raw English in all ten
//    locales, with correct translations sitting unreachable beside them.
//    The comment above the map described a rename that was never made in
//    the file it claimed to describe, which is why the map looked fine.
//
// 2. "BUILD" HELD EIGHT THINGS THAT BUILD NOTHING. lib/build-modules.ts
//    says it in its own words — "no real AI generation happens yet" —
//    and the sidebar filed them under Build with names like "AI Coding"
//    and "Images". Somebody who opens AI Coding expecting code and finds
//    a form for describing code they will write themselves has not met a
//    limitation; they have met a claim that was not true. That is the
//    sentence they then apply to the features that DO work.
//
// Run: node scripts/tests/sidebar-naming.test.mjs
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { AI_CALL, callsModel } from "./lib/reaches-a-model.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  // check() TAKES A BOOLEAN. `check(name, someArray, [])` reads perfectly
  // and is always green — every array is truthy in JavaScript, including
  // the empty one. Two conventions share this name across the gates:
  // check(name, cond, detail) here, check(name, actual, expected)
  // elsewhere, and a call copied between them passes forever while
  // printing its own failure text. See db-inventory.test.mjs, where the
  // same guard was added after the deleted-table regression did exactly
  // that.
  if (typeof cond !== "boolean") {
    failures.push(name);
    console.log(`  FAIL  ${name}\n        check() takes a BOOLEAN; got ${Array.isArray(cond) ? "an array" : typeof cond}`);
    return;
  }
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? "\n        " + detail : ""}`);
  }
}

const LOCALES = ["en", "el", "es", "fr", "de", "it", "pt", "zh", "ja", "ar"];
const messages = Object.fromEntries(
  LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8"))])
);
const lookup = (obj, path) => path.split(".").reduce((a, k) => (a == null ? a : a[k]), obj);

const navSrc = readFileSync("src/lib/sidebar-nav.ts", "utf8");
const keysSrc = readFileSync("src/lib/sidebar-label-keys.ts", "utf8");
const buildModules = readFileSync("src/lib/build-modules.ts", "utf8");

/** Every heading the sidebar actually renders. */
const headings = [...navSrc.matchAll(/heading: "([^"]+)"/g)].map((m) => m[1]);
// V4.6 #3 TOOK THIS FROM EIGHT HEADINGS TO FOUR, so the old `>= 8` floor
// had to move. It is replaced by two assertions that are harder to
// satisfy by accident than any number: the scan must find something, and
// every heading it finds must be DISTINCT. A regex that stopped matching
// yields zero and fails the first; a copy-paste that gives two groups the
// same heading — which would silently merge them in the sidebar's
// accordion state, keyed by heading — fails the second, and nothing
// checked for that before.
//
// The real anti-vacuity guard is the PAIR further down: "all headings
// have a message key" (vacuous on an empty list) together with "no
// heading key points at a heading that does not exist" (fails loudly on
// one, because all four keys become dead). Neither can pass on a broken
// scan while the other does.
check(`the headings scan found ${headings.length}`, headings.length >= 4, "a filter of an empty list is empty, and every check below it would pass");
check(
  "and every heading is distinct",
  new Set(headings).size === headings.length,
  headings.join(", ")
);
/** The heading -> message-key map, as the code really holds it. */
const headingKeys = Object.fromEntries(
  keysSrc
    .slice(keysSrc.indexOf("GROUP_HEADING_KEYS"), keysSrc.indexOf("ITEM_LABEL_KEYS"))
    .split("\n")
    .map((line) => line.trim().match(/^"?([\w ]+?)"?:\s*"(\w+)",$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]])
);
const itemKeys = Object.fromEntries(
  keysSrc
    .slice(keysSrc.indexOf("ITEM_LABEL_KEYS"))
    .split("\n")
    .map((line) => line.trim().match(/^"?([\w &.']+?)"?:\s*"(\w+)",$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]])
);

// ---------------------------------------------------------------------
console.log("== 1. every heading the sidebar renders can be translated ==");
console.log(`        renders: ${headings.join(", ")}`);
const unmapped = headings.filter((h) => !headingKeys[h]);
check(
  `all ${headings.length} headings have a message key`,
  unmapped.length === 0,
  unmapped.length ? `RAW ENGLISH in all 10 locales: ${unmapped.join(", ")}` : ""
);
for (const heading of headings) {
  const key = headingKeys[heading];
  if (!key) continue;
  const missing = LOCALES.filter((l) => typeof lookup(messages[l], `sidebar.groups.${key}`) !== "string");
  check(`"${heading}" is translated in all 10 locales`, missing.length === 0, missing.join(", "));
}
// The mirror fault: a key here that no heading uses is dead weight, and
// dead entries are exactly what hid the four missing ones.
// SIZE-MATCHED TO THE SCAN, not floored at a number somebody has to
// remember to lower. The map and the nav describe the same four groups,
// so anything that reads one without the other — a broken regex, a map
// entry left behind by a rename — shows up as a mismatch here before it
// reaches the two direction checks below.
check(`the heading key map was read (${Object.keys(headingKeys).length}) and matches the nav (${headings.length})`,
  Object.keys(headingKeys).length === headings.length && headings.length > 0,
  "an empty key map makes the dead-key check below pass on nothing");
const deadHeadingKeys = Object.keys(headingKeys).filter((h) => !headings.includes(h));
check("no heading key points at a heading that does not exist", deadHeadingKeys.length === 0, deadHeadingKeys.join(", "));

console.log("\n== 2. every ITEM the sidebar renders can be translated ==");
const labels = [...navSrc.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
// EVERY ITEM THE SIDEBAR RENDERS — which a `notBuilt` row is not.
//
// Those four rows hold a declared position for a feature that has no page:
// they are stripped by visibleGroups, so nothing renders them, nothing
// searches them and no reader ever sees the string. Translating a name
// into ten languages before the feature exists is how a product ships
// "Computer agent" in Japanese for something that turned out to be called
// something else — and the exemption cannot rot, because the day the flag
// comes off the row joins this list and the build demands the ten strings
// in the same commit.
//
// sidebar-hints-coverage.test.mjs asserts the OTHER direction: a notBuilt
// row must not carry them yet either.
const notBuiltLabels = new Set(
  [...navSrc.matchAll(/label: "([^"]+)"[^\n]*notBuilt: true/g)].map((m) => m[1])
);
const unmappedItems = labels.filter(
  (l) => !itemKeys[l] && l !== "Create Studio" && !notBuiltLabels.has(l)
);
check(
  `the not-yet-built rows were found (${notBuiltLabels.size})`,
  notBuiltLabels.size >= 1,
  "the exemption below would be exempting nothing"
);
// `labels.filter(...).length === 0` is true of an empty list, so the floor
// is what makes the line above a statement about the sidebar rather than
// about the regex that reads it. Forty items today.
check(
  `the sidebar label scan found items (${labels.length})`,
  labels.length >= 40,
  `the nav source yielded ${labels.length} labels`
);
check(`all ${labels.length} item labels have a message key`, unmappedItems.length === 0, unmappedItems.join(", "));

console.log("\n== 3. NOTHING IN 'BUILD' THAT DOES NOT BUILD ==");
// The rule, stated so it survives the next feature: an item filed under
// Build must be a feature that actually produces something. The tracking
// tables declare themselves in build-modules.ts; anything listed there is
// a log, by its own file's admission.
const trackingSlugs = [...buildModules.matchAll(/slug: "([^"]+)"/g)].map((m) => m[1]);
console.log(`        tracking tables (no AI generation): ${trackingSlugs.join(", ")}`);

// A FLOOR, BECAUSE THIS ONE ARRAY DRIVES FOUR SECTIONS OF THIS FILE.
//
// `offenders`, `misfiled` and `secretlyProducing` are all
// `trackingSlugs.filter(...)`, each asserted `.length === 0`, and section 4
// is `for (const slug of trackingSlugs)`. Every one of them is satisfied by
// an EMPTY array — filtering nothing yields nothing, and looping over
// nothing runs no checks at all. So a rename of `slug:` to `id:` in
// build-modules.ts, or a move to a JSON manifest, or a switch to single
// quotes, would take this file from 120 assertions to about 90 and print
// ALL PASS while checking none of the thing it exists for.
//
// Five since V5 #21: websites, apps, images, videos, campaigns. It was
// six — presentations grew a generator (lib/presentations/generate.ts,
// reached from api/presentations/generate) and moved under Make, and the
// floor came down by one IN THE SAME COMMIT that moved it. That is the
// point: the move should be visible, not silent. If another tracking
// module legitimately leaves, lower this number in the commit that moves
// it.
check(
  `the tracking-module scan found modules (${trackingSlugs.length})`,
  trackingSlugs.length >= 5,
  `build-modules.ts yielded ${trackingSlugs.length} slugs — the four checks below all pass vacuously on an empty list`
);
const groupOf = (heading) => {
  const start = navSrc.indexOf(`heading: "${heading}"`);
  const end = navSrc.indexOf("heading: \"", start + 10);
  return navSrc.slice(start, end === -1 ? undefined : end);
};
// THE GROUP MOVED AGAIN on 2026-09-05: "Build" became "Make", and three
// of its rows (agents, automation, marketplace) moved to a new group
// called "Run" — things that go on without you watching are a different
// answer to "what am I doing" than things you are making right now. The
// RULE is untouched and is the only reason this section exists: a module
// that generates nothing must not sit under the heading that promises
// generation.
const buildGroup = groupOf("Make");
// V4.6 #3 FOLDED "Tracking" INTO "My business" along with the twelve
// business modules and Ideas — nineteen logs that all render the same
// GenericList, and that the sidebar listed as nineteen rows. The RULE is
// unchanged and is what this section has always been for: a module that
// generates nothing must not sit under the heading that promises
// generation. Only the name of the group it must sit under moved.
// THE GROUP MOVED AGAIN on 2026-09-04: "My business" became "See", the
// owner's verb for the place the numbers and the logs live. The RULE is
// untouched — a module that generates nothing must not sit under the
// heading that promises generation — and only the name of the group it
// must sit under changed.
const trackingGroup = groupOf("See");
check("the group the logs live in exists", trackingGroup.length > 0);

// DRAWN UNDER MAKE, NOT LISTED UNDER MAKE, and the difference arrived on
// 2026-09-12 with the declared-position work. The rule is about what a
// person SEES: a row promising generation that opens a notes form is a
// broken promise. A `hidden` entry is not a row — it is a page kept in the
// command palette and out of the nav — so where it sits in the config is
// where it WILL be drawn, on the day it starts generating.
//
// Images and Videos are declared under Make for exactly that reason, and
// are still hidden for exactly the old one. Reading membership rather than
// visibility would have forced them to be declared in the group they must
// LEAVE, which is a position that says nothing.
const drawnUnderMake = (href) => {
  const entry = buildGroup.split(`"${href}"`)[1];
  if (entry === undefined) return false;
  const head = entry.split(/\n\s*\{/)[0];
  return !/hidden:\s*true/.test(head) && !/notBuilt:\s*true/.test(head);
};
const offenders = trackingSlugs.filter((slug) => drawnUnderMake(`/dashboard/${slug}`));
check(
  "no tracking-only module is DRAWN under Make",
  offenders.length === 0,
  offenders.length ? `these produce nothing but are rows under "Make": ${offenders.join(", ")}` : ""
);
// AND THE HIDDEN ONES ARE STILL IN THE CONFIG SOMEWHERE — under See with
// the other logs, or under Make holding the position they will be drawn
// in. What may not happen is a tracker disappearing from both.
const misfiled = trackingSlugs.filter(
  (slug) => !trackingGroup.includes(`/dashboard/${slug}`) && !buildGroup.includes(`"/dashboard/${slug}"`)
);
check("and every one of them is under See, or holds a declared position under Make",
  misfiled.length === 0, misfiled.join(", "));
// AND NONE OF THEM WAS QUIETLY DROPPED. Consolidating a sidebar is one
// keystroke away from deleting entries instead of grouping them, and a
// deleted entry leaves the page live but unreachable from the nav AND
// from the command palette, which is built from this same list. The
// check above only says "not filed wrong"; an entry that is gone
// altogether is filed nowhere and would pass it.
const vanished = trackingSlugs.filter((slug) => !navSrc.includes(`"/dashboard/${slug}"`));
check(
  "and none of them was dropped from the nav config entirely",
  vanished.length === 0,
  vanished.length ? `no longer reachable from the sidebar or the palette: ${vanished.join(", ")}` : ""
);

// The other direction: what is left in Make must really make something.
const buildHrefs = [...buildGroup.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
// The allowlist below is about the rows a person is offered, so it reads
// the DRAWN ones. The hidden and not-yet-built entries under Make are
// positions, checked by sidebar-structure.test.mjs §1b instead.
const drawnBuildHrefs = buildHrefs.filter((h) => drawnUnderMake(h));
console.log(`        Make now holds: ${buildHrefs.join(", ")}`);
// Same reasoning, other direction: the three `buildHrefs.includes(...)`
// checks below would each go red on an empty list, so those are safe — but
// the allowlist check further down is `buildHrefs.filter(...)`, which is
// not. Six today.
check(
  `the Make group scan found hrefs (${buildHrefs.length})`,
  buildHrefs.length >= 6,
  `groupOf("Make") yielded ${buildHrefs.length} hrefs`
);
check("Make still holds the website builder", buildHrefs.includes("/dashboard/website-builder"));
check("...the code tool", buildHrefs.includes("/dashboard/coding"));
check("...and what the builder published", buildHrefs.includes("/dashboard/published"));
// AND THE THREE THAT LEFT ARE REALLY GONE FROM IT. Moving a row is one
// keystroke from copying it, and a row in two groups renders twice.
for (const moved of ["/dashboard/agents", "/dashboard/automation", "/dashboard/marketplace"]) {
  check(`${moved} moved to Run and is not still under Make`, !buildHrefs.includes(moved));
}
const runGroup = groupOf("Run");
const runHrefs = [...runGroup.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
check(
  `...and Run really holds all three (${runHrefs.length} rows)`,
  ["/dashboard/agents", "/dashboard/automation", "/dashboard/marketplace"].every((h) => runHrefs.includes(h)),
  runHrefs.join(", ")
);
// AN ALLOWLIST, NOT A COUNT. This was `buildHrefs.length === 3`, which
// passes just as happily if somebody swaps one entry for another — the
// number is the same and the group now contains a tracker again, which
// is the single thing this section exists to prevent. Naming them makes
// a new entry a decision somebody has to write down.
const BUILD_ALLOWED = {
  "/dashboard/website-builder": "the site builder — really builds sites",
  // V4 #19 + #20. It was a tracker and stopped being one: five operations
  // that return code, an explanation, a bug list, a conversion or tests.
  // Not in build-modules.ts any more, and section 3b below proves the
  // claim from the CODE rather than from this comment.
  "/dashboard/coding": "five operations that really produce code",
  // A document is written here and translated on its way out —
  // api/documents/[id]/pdf calls the model before it renders, which is
  // what section 3b finds.
  "/dashboard/documents": "the text surface: written here, translated on the way to PDF",
  // 2026-09-05. Two real providers behind it, both metered by the minute
  // and both reserving credits like any other paid call. See the AI_CALL
  // paragraph in section 3b for why "reaches a model" had to grow a
  // second meaning to describe it honestly.
  // VOICE LEFT MAKE ON 2026-09-12, for Ask. It produces audio, which is
  // why it was filed under production — but what a person does on that
  // page is put a question and be answered. The entry stays out of this
  // list rather than being kept "just in case": an allowlist that names a
  // row the group no longer has is how the next reader learns to skim it.
  // V5 #21. It was the sixth tracker: a notes form under a name that
  // promised slides. api/presentations/generate makes ONE forced-tool
  // call that returns the deck, and the .pptx and PDF routes lay it out.
  // Section 3b proves the claim from the code, not from this line.
  "/dashboard/presentations": "a brief in, a deck of slides out — exported as .pptx or PDF",
  // V5 #22. One forced-tool call, one post per platform, copied out by
  // hand — nothing published. Section 3b proves the model call from the
  // code, and posts.test.mjs proves the "nothing published" half.
  "/dashboard/posts": "a brief in, one post per platform out — copied, never published",
  "/dashboard/create": "Create Studio — the generator the whole product opened with",
  "/dashboard/published": "what the builder put live",
  // Not a generator itself, and here on purpose: these are what a
  // published site PRODUCED. Filing the leads a site brings in anywhere
  // other than beside the site would make "where did my enquiries go" a
  // navigation question — which it already was, for as long as the table
  // had no screen at all.
  "/dashboard/form-submissions": "what the published sites produced",
  // THREE POSITIONS, NOT THREE ROWS. Images and Videos are tracking logs
  // and Music has no page at all; none of them is drawn under Make and
  // none may be until it generates, which is what the section above
  // measures. They are in this list because they are IN the group, and a
  // list of what the group may contain that omitted them would be a list
  // that has to be edited on the day nothing changes.
  "/dashboard/images": "a position held — a tracking log until a route behind it reaches a model",
  "/dashboard/videos": "a position held — a tracking log until a route behind it reaches a model",
  "/dashboard/music": "a position held — no page at all yet",
  // FOUR CHANGES ON 2026-09-26, when the declared structure landed.
  //
  // The two guided workflows LEFT for Run. Both are records of a
  // sequence that ran, which is Run's subject; neither produces
  // anything, and under Make they were two of the five rows in this
  // list that generate nothing. Their entries are deleted rather than
  // kept "just in case", for the reason the Voice paragraph above gives.
  //
  // Design ARRIVED as a fourth held position beside Images, Videos and
  // Music, and is the emptiest of the four: no page, no route, no
  // component.
  "/dashboard/design": "a position held — no page, no route, nothing at all yet",
  // Apps ARRIVED from See. It is the eighteen-line generic module page,
  // so it is a tracking log exactly as Images and Videos are, and it is
  // hidden for the same reason.
  "/dashboard/apps": "a position held — a tracking log until a route behind it reaches a model",
  // Data Analysis ARRIVED from See AND IS DRAWN, which makes it the one
  // row in this list that changed state rather than address. It is here
  // on the same test every other drawn row in Make passes — section 3b
  // reads api/data-analysis/[id]/analyse and finds the model call — and
  // the reason it was not here before is that it was hidden, not that it
  // could not qualify.
  "/dashboard/data-analysis": "a file in, what the numbers say out — profiled, analysed by a model, charted",
};
const unexpected = buildHrefs.filter((href) => !(href in BUILD_ALLOWED));
check(
  "and nothing else — every remaining Make item is one somebody justified",
  unexpected.length === 0,
  unexpected.length ? `not in the allowlist: ${unexpected.join(", ")}` : ""
);
const missing = Object.keys(BUILD_ALLOWED).filter((href) => !buildHrefs.includes(href));
check("...and every justified item is still there", missing.length === 0, missing.join(", "));

console.log("\n== 3b. BUILD IS PROVEN FROM THE CODE, NOT FROM A LIST ==");
// The rule this file has always been reaching for is "an item under Build
// produces something". Until now that was an ALLOWLIST — a list somebody
// edits, which cannot tell you whether the thing behind the entry is real.
// A tracker moved into Build with a justification string next to it would
// have passed.
//
// So it is checked mechanically, in BOTH directions:
//
//   FORWARD: every Build item must have an API route that actually calls
//   a model, or be declared as downstream of one that does.
//   BACKWARD: every module in build-modules.ts must have NO such route.
//   That is the one that catches the real drift — a tracker that quietly
//   gained a generator and stayed filed under Tracking, which is the
//   mirror image of the fault this whole file was written for.
{
  // A CALL, NOT A DEFINITION. `/runCompletion\(/` matched
  // lib/ai/providers/complete.ts's own `export async function
  // runCompletion(` — so any file that merely IMPORTED the entry point
  // counted as producing, and a route that stopped calling it stayed
  // green. Requiring `await` in front is what distinguishes the two, and
  // it is the shape every real call site has: the function returns a
  // promise carrying the outcome, so nothing useful is done with it
  // unawaited.
  //
  // AND "A MODEL" IS NOT ONLY A TEXT MODEL, since 2026-09-05. Voice is
  // two paid providers — api/voice/speak reaches one to synthesise
  // speech, api/voice/transcribe reaches another to read it back — and
  // both reserve and settle credits exactly like a chat message. A rule
  // that recognised only `anthropic.messages` would have said "this
  // produces nothing" about a feature that bills by the minute, which is
  // the same untruth this file exists to catch, pointing the other way.
  // The two entry points are named rather than pattern-matched loosely,
  // and awaited for the same reason as runCompletion above: the
  // unawaited call does nothing with the result.
  //
  // THE BACKWARD CHECK IS WHAT KEEPS THIS HONEST. Widening the pattern
  // widens BOTH directions — the last check in this block requires every
  // tracking module to match NOTHING here, so a pattern loose enough to
  // catch a notes form would fail the file rather than pass it.
  // THE PATTERN AND THE IMPORT-FOLLOWING LIVE IN
  // scripts/tests/lib/reaches-a-model.mjs now, unchanged.
  // pricing-truth.test.mjs asks the identical question of a row on the
  // comparison table — "is there a model behind this promise" — and a
  // second copy of a regex is a second copy that drifts. The reasoning
  // that shaped it (await in front so a mere import does not count; the
  // two voice entry points, because a feature billed by the minute
  // produces something; the provider layer as a leaf and never a step)
  // is in that file's header.
  //
  // THE BACKWARD CHECK BELOW IS WHY IT IS SAFE TO SHARE: this file also
  // requires every tracking module to match NOTHING, so a pattern
  // loosened enough to call a notes form a generator fails here rather
  // than passing there.

  // Downstream of a producer rather than a producer: these two show what
  // something else made. Declared here, in the check, so adding a third
  // is a decision rather than a quiet exemption.
  const DOWNSTREAM = {
    "/dashboard/published": "shows what the website builder put live",
    "/dashboard/form-submissions": "shows what a published site received",
  };

  const ALL_ROUTES = (() => {
    const out = [];
    const walk = (path) => {
      let entries = [];
      try {
        entries = readdirSync(path);
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = `${path}/${entry}`;
        if (statSync(full).isDirectory()) walk(full);
        else if (entry === "route.ts") out.push(full);
      }
    };
    walk("src/app/api");
    return out;
  })();

  /** The API routes a page (or its components) actually fetches. */
  const routesFetchedBy = (slug) => {
    // THE COMPONENT FOLDER IS NOT ALWAYS THE SLUG, and guessing that it
    // is made this a false NEGATIVE generator. /dashboard/deep-research
    // renders components/research/*, so `src/components/deep-research`
    // does not exist, the scan read the server page alone, found no
    // fetch() at all, and reported a feature that runs a real multi-step
    // research job as producing nothing. A check that says "this does not
    // build" about something that does is the same class of untruth this
    // whole file exists to catch — it just points the other way, and it
    // is the direction that teaches somebody to loosen the rule.
    //
    // So the page's own imports are followed instead of its name being
    // guessed from. The name guess is KEPT as well, because a page may
    // reach components it does not import directly.
    const roots = [`src/app/dashboard/${slug}`, `src/components/${slug}`];
    const pageFile = `src/app/dashboard/${slug}/page.tsx`;
    if (existsSync(pageFile)) {
      for (const m of readFileSync(pageFile, "utf8").matchAll(/from "@\/components\/([\w.-]+)/g)) {
        const dir = `src/components/${m[1]}`;
        if (existsSync(dir) && statSync(dir).isDirectory() && !roots.includes(dir)) roots.push(dir);
      }
    }
    const files = [];
    const walk = (path) => {
      let entries = [];
      try {
        entries = readdirSync(path);
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = `${path}/${entry}`;
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry)) files.push(full);
      }
    };
    for (const root of roots) walk(root);

    const paths = new Set();
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/["`](\/api\/[\w/[\]$.{}-]+)/g)) {
        paths.add(m[1].split("?")[0]);
      }
    }
    // MATCHED BY WHAT THE PAGE FETCHES, never by "the API folder has the
    // same name". /dashboard/websites is the TRACKER (Website plans) and
    // /api/websites belongs to the website BUILDER: a name-prefix rule
    // reported the tracker as a generator, which is the exact false
    // positive that would have taught somebody to loosen this check.
    const matched = ALL_ROUTES.filter((route) => {
      const routePath = route.replace("src/app/api/", "/api/").replace("/route.ts", "");
      return [...paths].some((p) => {
        const normalised = routePath.replace(/\[[^\]]+\]/g, "*");
        // A TRAILING, UNCLOSED `${` IS PART OF THE URL AND NOT PART OF THE
        // PATH. The capture above stops at the first character a path
        // cannot contain, so a template literal that ends in a
        // conditional — `/api/documents/${id}/pdf${lang ? `?lang=…` : ""}`
        // — arrives here as `/api/documents/${id}/pdf${lang`, whose
        // second interpolation has no closing brace and therefore
        // survives the replace. Matched against `/api/documents/*/pdf` it
        // fails, and the gate reported that /dashboard/documents "produces
        // nothing" while api/documents/[id]/pdf was calling
        // anthropic.messages.create to translate the document on its way
        // out. That is a FALSE NEGATIVE, which is the direction this
        // file's own comment warns about two hundred lines above: a check
        // that says "this does not build" about something that does is
        // what teaches somebody to loosen the rule.
        const wanted = p.replace(/\$\{[^}]*\}/g, "*").replace(/\$\{.*$/, "");
        return wanted === normalised || wanted.startsWith(`${normalised}/`);
      });
    });
    return matched;
  };

  // THE READER ITSELF, HELD ON ITS OWN CASE. "/dashboard/documents
  // produces something" stopped proving the reader on 2026-10-08: the
  // writer (package 14) made the page call api/documents/generate too, so
  // a reader that lost the PDF route still found a producer. The PDF route
  // is the URL with the trailing unclosed interpolation, so it is named.
  check(
    "the URL reader finds the PDF route behind its trailing `${lang` (api/documents/[id]/pdf)",
    routesFetchedBy("documents").includes("src/app/api/documents/[id]/pdf/route.ts"),
    routesFetchedBy("documents").join(", ")
  );

  const producesFor = (slug) => {
    const sources = [
      ...routesFetchedBy(slug),
      ...(existsSync(`src/app/dashboard/${slug}/page.tsx`) ? [`src/app/dashboard/${slug}/page.tsx`] : []),
    ];
    return sources.some((file) => callsModel(file));
  };

  // THE DRAWN ROWS, and this is where the position mechanism gets its
  // teeth. A row under Make must reach a model — that is the promise the
  // heading makes — but a position held for a row that is NOT drawn cannot
  // be held to it, or Images and Videos could never be declared where they
  // will one day appear. What makes that safe rather than a loophole: the
  // day the flag comes off in lib/sidebar-nav.ts, the href joins this loop
  // and has to prove production in the same commit.
  for (const href of drawnBuildHrefs) {
    const slug = href.replace("/dashboard/", "");
    if (href in DOWNSTREAM) {
      // AN EXEMPTION HAS TO EARN ITSELF. This was `check(name, true)` — a
      // PASS line that printed the reason from the map and verified none
      // of it. Two things make the exemption true, and both can rot: the
      // page has to still be there, and it has to still be downstream
      // (a page that grew a generator belongs with the producers above,
      // not behind a note saying it only displays).
      const exists = existsSync(`src/app/dashboard/${slug}/page.tsx`);
      check(
        `${href} is downstream of a producer: ${DOWNSTREAM[href]}`,
        exists && !producesFor(slug),
        !exists
          ? `no src/app/dashboard/${slug}/page.tsx — the exemption names a page that is gone`
          : `it reaches a model itself now, so it is a producer, not a downstream view`
      );
      continue;
    }
    check(
      `${href} really produces something (a route it calls reaches a model)`,
      producesFor(slug),
      `no runCompletion/anthropic call reachable from the routes ${slug} fetches`
    );
  }

  // THE OTHER DIRECTION. A tracker with a producing route behind it is a
  // feature filed under the heading that says it does nothing.
  //
  // A SLUG WHOSE ADDRESS A REAL TOOL ANSWERS is not the tracker any more:
  // src/app/dashboard/<slug>/page.tsx wins over [module]/page.tsx, so the
  // build-modules.ts entry can never be drawn there. Found 2026-12-19, when
  // the Image tool's design mode (api/images/design) became the first route
  // of that page the model scan can see — its photo calls (Gemini) never
  // were. Listed with the reason and checked both ways: each named address
  // has its own page, and no other tracker is let off.
  const ANSWERED_BY_A_TOOL = {
    images: "the Image tool (src/app/dashboard/images/page.tsx, MASTER 16 package 19) answers /dashboard/images; the ai_images tracker in build-modules.ts is unreachable there",
  };
  for (const [slug, why] of Object.entries(ANSWERED_BY_A_TOOL)) {
    check(`/dashboard/${slug} is answered by a real tool, not the tracker: ${why.split(";")[0]}`, trackingSlugs.includes(slug) && existsSync(`src/app/dashboard/${slug}/page.tsx`));
  }
  const secretlyProducing = trackingSlugs.filter((slug) => !(slug in ANSWERED_BY_A_TOOL) && producesFor(slug));
  check(
    "no tracking module has quietly grown a generator",
    secretlyProducing.length === 0,
    secretlyProducing.length ? `these produce something but sit under "Tracking": ${secretlyProducing.join(", ")}` : ""
  );
}

console.log("\n== 4. each tracking page says, on screen, that it produces nothing ==");
// A comment in a source file is not a disclosure. The person who needed
// this sentence is the one who opened the page.
// Read per MODULE BLOCK, not by assuming emptyKey is the line after
// slug. Presentations had an eight-line comment between the two while it
// was a tracker — the adjacency version reported it as having no empty
// state at all, which was a fact about the regex rather than about the
// file. It has left this file (V5 #21); the per-block read stays, because
// the next long comment will land in the same place.
//
// THE KEY IS A FULL DOTTED PATH TO A GROUP, not a bare leaf under
// `module.*`. It was `emptyKey: "emptyApps"` -> one sentence; it is now
// `emptyKey: "moduleData.empty.apps"` -> { title, why, example }, where
// `why` carries the disclosure this section is about and `example` is a
// pressable row that fills the form. The claim being checked is unchanged
// — the page says on screen that it produces nothing — so only where the
// sentence is read from moves.
const emptyKeys = {};
{
  const blocks = buildModules.split(/\n  \{\n/);
  for (const block of blocks) {
    const slug = block.match(/slug: "([^"]+)"/)?.[1];
    const key = block.match(/emptyKey: "([\w.]+)"/)?.[1];
    if (slug && key) emptyKeys[slug] = key;
  }
}
for (const slug of trackingSlugs) {
  const key = emptyKeys[slug];
  check(`${slug} has its own empty state`, Boolean(key), "falls back to the generic 'No entries yet'");
  if (!key) continue;
  check(`${slug}: and it is its own group, not a shared one`, key.startsWith("moduleData.empty."), key);
  for (const locale of ["en", "el"]) {
    const why = lookup(messages[locale], `${key}.why`);
    check(
      `${slug} (${locale}): says what it does NOT do`,
      typeof why === "string" && /\bnot\b|δεν |ne |non |nicht |不|ありません|لا /i.test(why) && why.length > 60,
      String(why).slice(0, 90)
    );
  }
  // All three parts, in all ten. A group missing `example` renders an
  // empty state with nothing to press, which is the half of this that
  // gets a user from reading to having started.
  for (const part of ["title", "why", "example"]) {
    const missing = LOCALES.filter((l) => typeof lookup(messages[l], `${key}.${part}`) !== "string");
    check(`${slug}.${part}: present in all 10 locales`, missing.length === 0, missing.join(", "));
  }
}
// The English wording is checked for the negation itself, because "this
// is a place to track images" without the "it does not create images"
// half is the sentence that was already there and did not work.
const NEGATIONS = {
  websites: /does not build/i,
  apps: /does not build apps/i,
  images: /does not create images/i,
  videos: /does not create videos/i,
  campaigns: /does not run campaigns/i,
};
// NO `presentations` ENTRY ANY MORE, and that is checked rather than left
// as an absence: the empty state that said "does not generate slides" is
// gone from every locale, because the page generates them (V5 #21). A
// key that survived would be a lie shown to a first-time visitor, in the
// place this section exists to keep honest.
for (const locale of LOCALES) {
  check(
    `${locale}: the "does not generate slides" empty state is gone`,
    lookup(messages[locale], "moduleData.empty.presentations") === undefined,
    "presentations generates slides now — this copy contradicts the page it would be shown on"
  );
}
for (const [slug, pattern] of Object.entries(NEGATIONS)) {
  const key = emptyKeys[slug];
  const text = key ? lookup(messages.en, `${key}.why`) : "";
  check(`${slug}: names the thing it will not do`, pattern.test(String(text)), String(text).slice(0, 90));
}

console.log("\n== 4b. the page heading agrees with the sidebar ==");
// A module page rendered `config.title` verbatim, which is the ENGLISH
// state key the classifier matches on — so the sidebar said
// "Σημειώσεις εικόνων" and the heading two inches away said "Images", in
// all ten locales, on all twenty-one module pages. Renaming only the
// sidebar would have made that worse, not better.
const modulesSrc = readFileSync("src/lib/modules.ts", "utf8");
const buildPage = readFileSync("src/components/modules/build-module-page.tsx", "utf8");
const modulePage = readFileSync("src/app/dashboard/[module]/page.tsx", "utf8");
// Resolved through the ROOT translator against the config's own
// `titleKey`, which is a full dotted path ("sidebar.items.images"), rather
// than through a `sidebar.items` namespace and a bare leaf. Same one
// display name per module; the key simply carries its whole path, so the
// same field also feeds generateMetadata and cannot be pointed at a
// different namespace by accident.
check("the tracking pages render a translated heading", /title=\{title\}/.test(buildPage) && /const title = t\(config\.titleKey\)/.test(buildPage));
check("...and so do the business module pages", /title=\{t\(moduleConfig\.titleKey\)\}/.test(modulePage));
check("...including the upgrade wall, which also showed the English name", /featureName=\{title\}/.test(buildPage));
// COMMENTS STRIPPED FIRST. Both files explain the fix by quoting the bug
// — "this rendered `config.title` verbatim" — and a scan that cannot tell
// prose from code is failed by the sentence recording that it passes.
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
check(
  "no page renders the raw English title any more",
  !/config\.title\b(?!Key)/.test(stripComments(buildPage)) &&
    !/moduleConfig\.title\b(?!Key)/.test(stripComments(modulePage))
);
// The browser tab reads the SAME field. It was the third place a module
// could disagree with itself, and it is the one that survives the page
// being scrolled away.
check("and the browser tab takes it from the same field", /pageTitle\(moduleConfig\.titleKey\)/.test(modulePage));

// Every module must declare which name to show, and it must be the
// sidebar's own key — one display name per module, by construction.
function blocksOf(src) {
  return src.split(/\n  \{\n/).map((block) => ({
    slug: block.match(/slug: "([^"]+)"/)?.[1],
    titleKey: block.match(/titleKey: "([\w.]+)"/)?.[1],
  })).filter((b) => b.slug);
}
const allModules = [...blocksOf(modulesSrc), ...blocksOf(buildModules)];
const noTitleKey = allModules.filter((m) => !m.titleKey);
check(`all ${allModules.length} modules declare a display name`, noTitleKey.length === 0, noTitleKey.map((m) => m.slug).join(", "));
// The key is the whole path, so it is looked up as written — and it must
// still BE a sidebar key, or "one display name per module" would be a
// convention rather than a fact.
const notSidebar = allModules.filter((m) => m.titleKey && !m.titleKey.startsWith("sidebar.items."));
check(
  "every display name is the sidebar's own key",
  notSidebar.length === 0,
  notSidebar.map((m) => `${m.slug}->${m.titleKey}`).join(", ")
);
const badKey = allModules.filter((m) => m.titleKey && LOCALES.some((l) => typeof lookup(messages[l], m.titleKey) !== "string"));
check("and every one resolves in all 10 locales", badKey.length === 0, badKey.map((m) => `${m.slug}->${m.titleKey}`).join(", "));

console.log("\n== 4c. the eight trackers no longer promise generation ==");
// The approved names. "AI Coding" was the worst of them: it is a table
// of rows the user types by hand.
// V4 #19 + #20: `coding` and `dataAnalysis` are NOT here any more,
// because they are not trackers any more — they are tools, they sit under
// Build, and section 3b proves it from the code. Their names are checked
// below under their own rule: a tool MAY promise what it does, and must.
// "notes" -> "ideas" ON FOUR OF THE FIVE, approved by the owner in the
// redesign's language pass. THE RULE DID NOT MOVE, only the word: what
// this section forbids is a tracker PROMISING GENERATION, and "App
// ideas" promises nothing — it names what is inside the table (ideas the
// person typed) exactly as "App notes" did, in a word somebody who has
// never used an AI product reads without translating. "Website plans"
// keeps its own noun: a plan is a more specific thing than an idea and
// that page holds plans.
//
// The generation check below is what actually guards the property, and
// it is unchanged. If one of these is ever renamed to something that
// says the product makes the thing, THAT is what has to go red.
const TRACKER_NAMES = {
  images: ["Image ideas", "Ιδέες για εικόνες"],
  videos: ["Video ideas", "Ιδέες για βίντεο"],
  apps: ["App ideas", "Ιδέες για εφαρμογές"],
  campaigns: ["Campaign ideas", "Ιδέες για καμπάνιες"],
  websites: ["Website plans", "Σχέδια ιστότοπων"],
};
// AND THE PROPERTY ITSELF, held independently of the exact strings
// above: no tracker name may be a verb of creation. A future rename to
// "Make an app" passes the table (it would be updated to match) and
// fails here, which is the order those two checks have to be in.
const CREATION_VERBS = /\b(make|create|generate|build|write|design|produce|draft)\b/i;
for (const key of Object.keys(TRACKER_NAMES)) {
  const name = String(lookup(messages.en, `sidebar.items.${key}`));
  check(`${key}: the name does not promise to make the thing ("${name}")`,
    !CREATION_VERBS.test(name),
    "a tracker is a table of rows somebody types; a name that says the product makes them is the untruth this section exists for");
}
for (const [key, [en, el]] of Object.entries(TRACKER_NAMES)) {
  check(`${key}: EN is "${en}"`, lookup(messages.en, `sidebar.items.${key}`) === en, String(lookup(messages.en, `sidebar.items.${key}`)));
  check(`${key}: EL is "${el}"`, lookup(messages.el, `sidebar.items.${key}`) === el, String(lookup(messages.el, `sidebar.items.${key}`)));
}
// The word that was doing the damage.
check(
  'no tracker is still called "AI" anything',
  !Object.keys(TRACKER_NAMES).some((k) => /\bAI\b/.test(String(lookup(messages.en, `sidebar.items.${k}`))))
);
// "Presentation notes" WAS honest and is honest no longer, because the
// page changed under it (V5 #21): a name that says "notes" over a page
// that writes the deck is the same untruth as "Presentations" over a
// notes form, pointing the other way. A tool MAY promise what it does,
// and must — the same rule coding and dataAnalysis are held to in 4c-bis.
check(
  'presentations is a tool now and is named as one ("Presentations")',
  lookup(messages.en, "sidebar.items.presentations") === "Presentations",
  String(lookup(messages.en, "sidebar.items.presentations"))
);
check(
  "...and its hint no longer disclaims the generator",
  !/does not create slides/i.test(String(lookup(messages.en, "sidebar.hints.presentations"))),
  String(lookup(messages.en, "sidebar.hints.presentations"))
);

function walkPagesForNames(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = `${dir}/${entry}`;
    if (statSync(p).isDirectory()) out.push(...walkPagesForNames(p));
    else if (entry === "page.tsx") out.push(p);
  }
  return out;
}

console.log("\n== 4c-bis. the nav name and the page's own heading are one name ==");
// TWO NAMES FOR ONE PAGE, IN TEN LANGUAGES, FOR TWO RELEASES.
//
// /dashboard/coding and /dashboard/data-analysis started life as
// trackers — rows the user typed about code they would go and write
// themselves — and in V4 they became the real thing: five operations that
// write code, and an analyser that profiles a spreadsheet and answers
// questions with queries over the real rows. Their page headings were
// renamed with them. The SIDEBAR was not.
//
// So the nav read "Coding notes" and "Analysis notes" above pages whose
// own H1 said "AI Coding" and "Data Analysis" — and because both pages
// take their browser tab from the sidebar key, the tab said "notes" too.
// A product that undersells itself was the complaint; this is a literal
// instance of it, sitting in the nav where everyone looks first.
//
// Section 4c pins tracker names so a log never claims to generate. This
// is the same rule pointed the other way: a tool must not be filed under
// a note-taking name. It is derived from the pages rather than listed,
// so a page added next year is covered on the day it is written.
// A PAGE NAMES ITSELF IN ONE OF THREE FORMS, and the scan has to read
// all three or it silently stops covering the pages that changed.
//
// It used to read only the literal `pageTitle("sidebar.items.x")`. When
// coding/ and data-analysis/ were moved onto MODULE_TITLE_KEYS — so that
// their key had one home instead of two — this count fell from 23 to 21
// and the gate went red. The floor was right to fire: the scan really had
// stopped looking at two pages. The fix is for it to look, not for the
// floor to come down.
const titleKeyMap = readFileSync("src/lib/search/module-title-keys.ts", "utf8");
function navKeyOf(src) {
  const literal = src.match(/pageTitle\("(sidebar\.items\.[A-Za-z]+)"\)/);
  if (literal) return literal[1];
  // NO pageTitle(CONFIG.titleKey) BRANCH, and that is measured rather
  // than assumed. One was written here for the tracking pages, and its
  // own mutation SURVIVED: breaking it changed the count by nothing.
  // Counted directly — 21 pages reach this scan by the literal form and
  // 2 by MODULE_TITLE_KEYS; the CONFIG form contributes ZERO, because a
  // tracking page renders BuildModulePage rather than its own
  // <PageHeader title={t("title")}>, so it never names itself twice in
  // the first place. A branch that matches nothing reads like coverage
  // and is not.
  // pageTitle(MODULE_TITLE_KEYS.x) / MODULE_TITLE_KEYS["x"] — the two
  // bespoke pages that left BUILD_MODULES.
  const fromMap = src.match(/pageTitle\(MODULE_TITLE_KEYS(?:\.([A-Za-z]+)|\["([a-z-]+)"\])\)/);
  if (fromMap) {
    const slug = fromMap[1] ?? fromMap[2];
    const m = titleKeyMap.match(new RegExp(`"?${slug}"?: "(sidebar\\.items\\.[A-Za-z]+)"`));
    if (m) return m[1];
  }
  return null;
}
const namedPages = [];
for (const file of walkPagesForNames("src/app/dashboard")) {
  const src = readFileSync(file, "utf8");
  const navKey = navKeyOf(src);
  const namespace = src.match(/const t = await getTranslations\("([\w.]+)"\)/);
  const rendersOwnTitle = /<PageHeader[\s\S]{0,220}?title=\{t\("title"\)\}/.test(src);
  if (navKey && namespace && rendersOwnTitle) {
    namedPages.push({ file, navKey, titleKey: `${namespace[1]}.title` });
  }
}
// A DERIVATION THAT FINDS NOTHING AGREES WITH ITSELF PERFECTLY.
check(
  `the scan found the pages that name themselves twice (${namedPages.length})`,
  // TWENTY-FIVE SINCE 2026-09-05: /dashboard/voice and
  // /dashboard/predictions both name themselves in the nav and again in
  // their own page heading, so both are compared string-by-string in all
  // ten locales below. The floor moved with them because a floor that
  // stays where it was IS the size of the old problem — at 23 with 25
  // pages, breaking the MODULE_TITLE_KEYS reader dropped the count to
  // exactly 23 and this check stayed green, which its own mutation suite
  // reported as a MISSED mutant.
  // TWENTY-SIX SINCE V5 #21: /dashboard/presentations reaches this scan
  // through MODULE_TITLE_KEYS, the third page to do so.
  // TWENTY-SEVEN SINCE V5 #22: /dashboard/posts, by the literal form.
  // TWENTY-EIGHT SINCE REDESIGN PHASE 2: /dashboard/projects.
  // TWENTY-SEVEN SINCE 2026-10-23, the one time this floor fell on purpose:
  // /dashboard/data-analysis and /dashboard/files drew their own PageHeader
  // only in the branch behind the switch tool-shell, which was removed;
  // the first is the shell alone now and the second a redirect.
  // TWENTY-SIX SINCE 2026-10-28: Projects ΝΕΑ ΟΘΟΝΗ Κομμάτι 1 removed
  // /dashboard/projects's own `<PageHeader title={t("title")}>` (it was
  // the fallback branch's heading, for the one case projects could not
  // be read) — projects-shell.tsx now draws its own title directly, the
  // same shape my-stuff-workspace.tsx already uses, which this scan's
  // own pattern does not reach (it looks only at page.tsx files).
  namedPages.length >= 26,
  `${namedPages.length} — this floor rises as pages are added, and falls only when a page stops drawing its own heading`,
);
for (const locale of LOCALES) {
  const drifted = namedPages
    .map(({ file, navKey, titleKey }) => {
      const nav = lookup(messages[locale], navKey);
      const heading = lookup(messages[locale], titleKey);
      return nav === heading
        ? null
        : `${file}: nav ${JSON.stringify(nav)} vs heading ${JSON.stringify(heading)}`;
    })
    .filter(Boolean);
  check(
    `${locale}: the nav and the heading agree`,
    drifted.length === 0,
    drifted.slice(0, 4).join("\n        "),
  );
}

console.log("\n== 4d. the browser tab is the third place the name appears ==");
// It was the one piece of UI still in English: 31 pages declaring
// `export const metadata = { title: "Mission Control" }`, plus the module
// catch-all. A Greek user's tab strip read Timeline / Files /
// Integrations above pages that were entirely in Greek — and after the
// renaming pass it read the OLD names, so one thing had three names at
// once.
function walkPages(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = `${dir}/${entry}`;
    if (statSync(p).isDirectory()) out.push(...walkPages(p));
    else if (entry === "page.tsx") out.push(p);
  }
  return out;
}
const dashboardPages = walkPages("src/app/dashboard");
const hardcodedTabs = dashboardPages.filter((file) => {
  const src = readFileSync(file, "utf8");
  const m = src.match(/export const metadata: Metadata = \{[\s\S]*?\};/);
  // A literal English title is the fault. A page with no metadata at all
  // inherits the layout's, which is fine.
  return m && /title:\s*"/.test(m[0]);
});
check(
  `no dashboard page hardcodes its tab title (${dashboardPages.length} pages)`,
  hardcodedTabs.length <= 2,
  hardcodedTabs.join(", ")
);
// The two that legitimately keep theirs, named so the allowance cannot
// quietly grow: System Health is an owner-only diagnostic page, and a
// document's tab is the document's own name rather than a nav label.
check(
  "and the two that do are the two that should",
  hardcodedTabs.every((f) => /system-health|documents\/\[id\]/.test(f)),
  hardcodedTabs.join(", ")
);
// ONE HELPER, NOT TWO. Two branches each wrote one — lib/page-metadata.ts
// and lib/page-title.ts — for the same job, which is how a tab ends up
// translated on thirty pages and English on sixteen. page-title.ts is the
// survivor: it also serves the legal pages (title AND description) and it
// takes the key as a WHOLE dotted path, so a module page passes
// `CONFIG.titleKey` straight through instead of the helper rebuilding a
// `sidebar.items.` prefix that only module pages want.
check("there is exactly one tab-title helper", !existsSync("src/lib/page-metadata.ts"));
const metadataHelper = readFileSync("src/lib/page-title.ts", "utf8");
check("it reads the locale per request, not once at module load", /getTranslations/.test(metadataHelper));
check("and it is server-only, so a client import fails at build", /^import "server-only";/m.test(metadataHelper));
// The module pages hand it the config's own key, so tab, heading and nav
// are one string.
// `images` left this list 2026-10-23: its page is the Image tool now (switch removed).
const modulePages = ["apps", "campaigns", "videos", "websites"];
const notFromConfig = modulePages.filter(
  (slug) => !/pageTitle\(CONFIG\.titleKey\)/.test(readFileSync(`src/app/dashboard/${slug}/page.tsx`, "utf8"))
);
check("every tracking page's tab reads the config's key", notFromConfig.length === 0,
  notFromConfig.join(", "));
// THE TWO THAT ARE NOT TRACKING PAGES ANY MORE. `coding` and
// `data-analysis` left BUILD_MODULES in V4 #19/#20 and became bespoke
// tools, so there is no CONFIG for them to read — and both pages wrote
// `pageTitle("sidebar.items.coding")` out as a literal instead. The
// values happened to agree with the sidebar's; nothing made them.
// MODULE_TITLE_KEYS already held both keys for the search filter chips,
// so that is now the one place either key exists.
//
// This check used to be `check(name, someArray, [])` — always green,
// because every array is truthy — so it had never once looked. It found
// these two on the first run after the signature was fixed.
// A THIRD BESPOKE PAGE SINCE V5 #21: presentations, through the same map.
const bespokePages = ["coding", "data-analysis", "presentations"];
const literalKey = bespokePages.filter((slug) => {
  const src = readFileSync(`src/app/dashboard/${slug}/page.tsx`, "utf8");
  return /pageTitle\("sidebar\./.test(src) || !/MODULE_TITLE_KEYS/.test(src);
});
check("neither bespoke page writes its own title key out by hand", literalKey.length === 0,
  literalKey.join(", "));
{
  const keys = readFileSync("src/lib/search/module-title-keys.ts", "utf8");
  check("...and the map they read still carries all three",
    /coding: "sidebar\.items\.coding"/.test(keys) &&
      /"data-analysis": "sidebar\.items\.dataAnalysis"/.test(keys) &&
      /presentations: "sidebar\.items\.presentations"/.test(keys),
    "if these leave the map, the pages lose their titles rather than falling back");
}

console.log("\n== 5. the approved renames landed everywhere the name is shown ==");
// A name changed in the sidebar but not on the page it opens gives the
// user two names for one thing, which is worse than the old name.
const RENAMED = [
  ["AI Memory", "sidebar.items.memory", "dashboard.memory.title"],
  ["Mission Control", "sidebar.items.missionControl", "dashboard.mission.title"],
  ["Create Studio", "common.createStudio", "dashboard.createStudio.title"],
  // V4.6 #3 renamed the row again — "History" became "Mine" when
  // Favorites and History merged into one entry with two tabs — so the
  // key it reads moved with it. Pointing this at the abandoned
  // `sidebar.items.timeline` would have compared the page against a
  // string nothing renders, and passed.
  ["Timeline", "sidebar.items.mine", "dashboard.timeline.title"],
  ["Website Builder", "sidebar.items.websiteBuilder", "dashboard.websiteBuilder.title"],
  ["Published Sites", "sidebar.items.published", "dashboard.publishing.title"],
];
for (const [was, sidebarKey, titleKey] of RENAMED) {
  const sidebarValue = lookup(messages.en, sidebarKey);
  const titleValue = lookup(messages.en, titleKey);
  check(`"${was}" is gone from the sidebar`, sidebarValue !== was, String(sidebarValue));
  check(`...and from the page it opens`, titleValue !== was, String(titleValue));
  check(`...and the two agree ("${sidebarValue}")`, sidebarValue === titleValue, `${sidebarValue} vs ${titleValue}`);
}
console.log("\n== 5b. EVERY row against the page it opens, in ALL TEN languages ==");
// V4.6 #8. Section 5 above checks six renamed rows in ENGLISH. That is
// the language a reviewer reads, and it is the one language where a
// divergence is least likely to survive — so checking only it is close to
// checking nothing. This derives the pairing for every row instead, and
// compares all ten.
//
// Three shapes count as agreement, and only the first two are checks:
//   - the page renders the SAME KEY the sidebar does (t(config.titleKey),
//     t("items.x") out of the sidebar namespace). Nothing to compare —
//     one string cannot disagree with itself.
//   - the page renders its own key, which is compared in all ten.
//   - the page renders no heading at all (Home, Chat, Make anything, the
//     help centre are full-bleed screens). Reported, not asserted.
const labelKeysSrc = readFileSync("src/lib/sidebar-label-keys.ts", "utf8");
const ITEM_KEYS = Object.fromEntries(
  [...labelKeysSrc
    .slice(labelKeysSrc.indexOf("ITEM_LABEL_KEYS"))
    .matchAll(/^\s*"?([^":\n]+?)"?:\s*"(\w+)",/gm)].map((m) => [m[1].trim(), m[2]])
);
const NAV_CONSTS = Object.fromEntries(
  [...modulesSrc.matchAll(/export const (\w+_NAV_ITEM)\s*=\s*\{\s*href:\s*"([^"]+)",\s*label:\s*"([^"]+)"/g)]
    .map((m) => [m[1], { href: m[2], label: m[3] }])
);
const navRows = [...navSrc.matchAll(/\{[^{}]*?href:\s*([^,]+),\s*label:\s*([^,]+),/g)].map((m) => {
  const [h, l] = [m[1].trim(), m[2].trim()];
  return {
    href: h.startsWith('"') ? h.slice(1, -1) : NAV_CONSTS[h.replace(/\.href$/, "")]?.href ?? null,
    label: l.startsWith('"') ? l.slice(1, -1) : NAV_CONSTS[l.replace(/\.label$/, "")]?.label ?? null,
  };
});
check(`the scan found the sidebar's rows (${navRows.length})`, navRows.length >= 40, String(navRows.length));

const dynamicSrc = readFileSync("src/app/dashboard/[module]/page.tsx", "utf8");
const DYNAMIC_USES_CONFIG_KEY = /title=\{t\(moduleConfig\.titleKey\)\}/.test(dynamicSrc);
const buildPageSrc = existsSync("src/components/modules/build-module-page.tsx")
  ? readFileSync("src/components/modules/build-module-page.tsx", "utf8")
  : "";
const BUILD_PAGE_USES_CONFIG_KEY =
  /const title = t\(config\.titleKey\)/.test(buildPageSrc) && /title=\{title\}/.test(buildPageSrc);

function headingKeyFor(src, labelKey) {
  if (/<BuildModulePage\b/.test(src) && BUILD_PAGE_USES_CONFIG_KEY) return { same: true };
  // No branch for an inline `title={t(moduleConfig.titleKey)}`: the twelve
  // rows that shape belongs to have no page file of their own and are
  // served by the [module] catch-all, so such a branch here would never
  // run. A clause that cannot execute passes every mutation aimed at it
  // and reports coverage it does not have. The catch-all is checked where
  // it is actually reached, below.
  const lit = src.match(/title=\{t\("items\.(\w+)"\)\}/);
  if (lit && /(?:get|use)Translations\(\s*"sidebar"\s*\)/.test(src))
    return lit[1] === labelKey ? { same: true } : { key: `sidebar.items.${lit[1]}` };
  const ph = src.match(/<PageHeader[\s\S]{0,400}?title=\{(\w+)\("([\w.]+)"\)\}/);
  if (ph) {
    const ns = new RegExp(`const ${ph[1]} = (?:await )?(?:get|use)Translations\\(\\s*"([^"]+)"\\s*\\)`).exec(src);
    return { key: ns ? `${ns[1]}.${ph[2]}` : ph[2] };
  }
  return { none: true };
}

const headless = [];
const disagreements = [];
let byConstruction = 0;
let compared = 0;
for (const row of navRows) {
  const labelKey = row.label === "Create Studio" ? null : ITEM_KEYS[row.label];
  // A row with no entry here renders raw English in all ten locales —
  // already its own failure in section 3, so it is not re-reported.
  if (!labelKey || !row.href) continue;
  const sidebarKey = `sidebar.items.${labelKey}`;
  if (typeof lookup(messages.en, sidebarKey) !== "string") continue;
  const file = `src/app${row.href}/page.tsx`;
  if (!existsSync(file)) {
    if (DYNAMIC_USES_CONFIG_KEY) byConstruction++;
    else headless.push(`${row.label} (no page file)`);
    continue;
  }
  let src = readFileSync(file, "utf8");
  // A redirect route is judged on the page the reader actually lands on.
  const red = src.match(/redirect\("([^"?]+)[^"]*"\)/);
  if (red && !/PageHeader/.test(src) && existsSync(`src/app${red[1]}/page.tsx`))
    src = readFileSync(`src/app${red[1]}/page.tsx`, "utf8");
  const verdict = headingKeyFor(src, labelKey);
  if (verdict.same) {
    byConstruction++;
    continue;
  }
  if (verdict.none) {
    headless.push(row.label);
    continue;
  }
  compared++;
  const differing = LOCALES.filter((l) => lookup(messages[l], sidebarKey) !== lookup(messages[l], verdict.key));
  // Favorites is a deliberate alias: the row opens the Library's page, where
  // the starred list is a tab. It is named in the exceptions rather than
  // silently skipped.
  if (labelKey === "favorites") continue;
  if (differing.length > 0)
    disagreements.push(
      `${row.label}: ${sidebarKey} vs ${verdict.key} — ` +
        differing.map((l) => `${l} "${lookup(messages[l], sidebarKey)}" != "${lookup(messages[l], verdict.key)}"`).join("; ")
    );
}
check(
  `rows whose page renders the sidebar's own key: ${byConstruction}`,
  byConstruction >= 15,
  "a drop here means the derivation stopped recognising a page shape, not that pages changed"
);
check(
  `rows compared string-by-string in all 10 locales: ${compared}`,
  compared >= 15,
  "too few compared — the scan is not reaching the pages"
);
check("no row disagrees with its page in any language", disagreements.length === 0, disagreements.join("\n        "));
// REPORTED, NOT ASSERTED: a full-bleed screen has no heading to compare.
console.log(`        (${headless.length} rows open a screen with no page heading: ${headless.join(", ")})`);

// EN/EL disagreement was its own bug: one module, two different products
// depending on the language.
for (const key of ["sidebar.items.research", "sidebar.items.finance"]) {
  const en = lookup(messages.en, key);
  const el = lookup(messages.el, key);
  check(`${key}: no longer says "agent" in Greek only`, !/Πράκτορας/.test(String(el)), `${en} / ${el}`);
}

console.log(`\n${failures.length === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
