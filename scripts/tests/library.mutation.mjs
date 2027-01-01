#!/usr/bin/env node
/*
 * CAN library.test.mjs SEE THE LIBRARY BREAK?
 *
 * Somebody else's things shown, a broken table read as "nothing made",
 * failed things listed, a page's tags searched as its words, a deck's
 * slides not searched at all, an accent that hides a match, the newest
 * not first, every page's text read on every visit, the Library shown
 * with its switch off, an old item read without its owner, a link that
 * opens the tool on the wrong item, a tool's table left out, the
 * search's own words escaped away, and (2026-10-08) a file's page markers
 * read as its words. And (2026-10-14) the name: the row or the heading
 * back to «Τα δικά μου» / "Mine", the browser tab or the row reading
 * another key, a sentence naming the old Timeline, the old German name
 * left on an unused row.
 *
 * Run: node scripts/tests/library.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/library.test.mjs";
const LOAD = "src/lib/library/load.ts";
const SOURCES = "src/lib/library/sources.ts";
const REQUESTED = "src/lib/library/requested.ts";
const TIMELINE = "src/app/dashboard/timeline/page.tsx";
const FILTERS = "src/components/timeline/timeline-filters.tsx";
const SLIDES_PAGE = "src/app/dashboard/presentations/page.tsx";
const SITE_SHELL = "src/components/website-builder/website-shell.tsx";
const RESEARCH_SHELL = "src/components/research/research-shell.tsx";
const EL = "messages/el.json";
const EN = "messages/en.json";
const DE = "messages/de.json";
const LABEL_KEYS = "src/lib/sidebar-label-keys.ts";
const VIEW = "src/components/library/library-view.tsx";

const MUTANTS = [
  {
    // 2026-10-08: nothing could be read, and the page said nothing was made.
    name: "a failed load reads as «nothing made yet»",
    file: VIEW,
    from: "{items.length === 0 && failed.length > 0 ? null : items.length === 0 ? (",
    to: "{items.length === 0 ? (",
    expect: "a tool that did not load is never followed by",
  },
  {
    name: "the owner is left to RLS alone",
    file: LOAD,
    from: '        .eq("user_id", userId)\n',
    to: "",
    expect: "every query carries the owner",
  },
  {
    name: "a table that fails reads as nothing made",
    file: LOAD,
    from: "        failed.push(source.kind);\n",
    to: "",
    expect: "a table that fails is reported",
  },
  {
    name: "what failed to be made is listed",
    file: LOAD,
    from: "        if (!source.keep(row)) continue;\n",
    to: "",
    expect: "what failed to be made is left out",
  },
  {
    name: "the newest are not first across tools",
    file: LOAD,
    from: "    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());",
    to: ";",
    expect: "newest first across tools",
  },
  {
    name: "every page's text is read on every visit",
    file: LOAD,
    from: "const columns = searching ? `${source.columns}, ${source.contentColumns}` : source.columns;",
    to: "const columns = `${source.columns}, ${source.contentColumns}`;",
    expect: "without a search, no page text",
  },
  {
    name: "an accent hides a match",
    file: LOAD,
    from: "if (!matchesSearch(haystack, query)) continue;",
    to: "if (!haystack.includes(query)) continue;",
    expect: "without the accent",
  },
  {
    name: "a page's tags are searched as its words",
    file: SOURCES,
    from: 'if (column === "html_content") parts.push(textOfHtml(wordIn(value)));',
    to: 'if (column === "html_content") parts.push(wordIn(value));',
    expect: "a page's tags are not its words",
  },
  {
    name: "what is inside a deck or a list of posts is not searched",
    file: SOURCES,
    from: "    else stringsIn(value, parts);\n",
    to: "    else void stringsIn;\n",
    expect: "a deck is found by a bullet",
  },
  {
    name: "Posts are left out of the Library",
    file: SOURCES,
    from: '  {\n    kind: "posts",\n    table: "generated_posts",',
    to: '  {\n    kind: "posts",\n    table: "generated_posts_gone",',
    expect: "every table a tool inserts into is a Library source",
  },
  {
    name: "any string is taken as an id",
    file: REQUESTED,
    from: 'return typeof value === "string" && UUID.test(value) ? value : null;',
    to: 'return typeof value === "string" ? value : null;',
    expect: "an id is a UUID or nothing",
  },
  {
    name: "the Library is shown with its switch off",
    file: TIMELINE,
    from: 'if (library && searchParams.view !== "entries") {',
    to: 'if (true && searchParams.view !== "entries") {',
    expect: "drawn only with the switch on",
  },
  {
    name: "a filter on the entries jumps back to the Library",
    file: FILTERS,
    from: '    if (entriesView) params.set("view", "entries");\n',
    to: "",
    expect: "the filters stay on the entries tab",
  },
  {
    name: "Slides: an old deck is read without its owner",
    file: SLIDES_PAGE,
    from: '      .eq("id", wanted)\n      .eq("user_id", user.id)\n',
    to: '      .eq("id", wanted)\n',
    expect: "presentations: an item older than the list is read by id AND owner",
  },
  {
    name: "Site: the link opens the tool, not the site",
    file: SITE_SHELL,
    from: "useState<string | null>(opened);",
    to: "useState<string | null>(null);",
    expect: "website-shell.tsx opens on the asked item",
  },
  {
    name: "Research: a report from a link opens without its sections",
    file: RESEARCH_SHELL,
    from: "    if (askedId) void refresh(askedId);\n",
    to: "",
    expect: "research-shell.tsx opens on the asked item",
  },
  {
    name: "a file's page markers are searched and shown as its words",
    file: SOURCES,
    from: '    else if (column === "extracted_text") parts.push(textOfFile(wordIn(value)));\n',
    to: "",
    expect: "a file is found by what it says, its snippet its words with no page marker or English label",
  },
  {
    name: "a sheet's own name is dropped with the markers",
    file: SOURCES,
    from: "(labelParts(label) ? \" \" : ` ${label} `)",
    to: '" "',
    expect: "...the markers are not its words",
  },
  {
    name: "Greek escapes the search's words",
    file: EL,
    from: '"title": "Τίποτα δεν λέει «{query}»",',
    to: "\"title\": \"Τίποτα δεν λέει '{query}'\",",
    expect: "el: the search is named",
  },
  {
    // THE OWNER'S NAME (2026-10-09), undone where most people see it.
    name: "the Greek row is «Τα δικά μου» again",
    file: EL,
    from: '"mine": "Βιβλιοθήκη",',
    to: '"mine": "Τα δικά μου",',
    expect: "el: the Library has one name",
  },
  {
    name: "the English heading is «Mine» again",
    file: EN,
    from: '      "title": "Library",',
    to: '      "title": "Mine",',
    expect: "en: the Library has one name",
  },
  {
    name: "a log's empty state still sends you to the Timeline",
    file: EL,
    from: "μπαίνει στη Βιβλιοθήκη σου",
    to: "μπαίνει στο Χρονολόγιό σου",
    expect: "el: the sentences that name it in passing",
  },
  {
    name: "the browser tab reads another name",
    file: TIMELINE,
    from: 'pageTitle("sidebar.items.mine")',
    to: 'pageTitle("sidebar.items.timeline")',
    expect: "the browser tab reads the row's name",
  },
  {
    name: "the row reads another key than the page",
    file: LABEL_KEYS,
    from: '  Timeline: "mine",\n',
    to: '  Timeline: "timeline",\n',
    expect: "the row (sidebar, ⌘K, records hub) reads the same key",
  },
  {
    name: "the old German name is left on a row",
    file: DE,
    from: '"library": "Bibliothek",\n      "newEntry"',
    to: '"library": "Meine Sachen",\n      "newEntry"',
    expect: "de: the old name «Meine Sachen» is on no screen",
  },
  {
    // 2026-11-09: favorites-only filter, package 5 follow-up.
    name: "a stray favorite on a non-favoritable kind counts as starred",
    file: LOAD,
    from: "const candidates = sorted.filter((it) => isFavoritableTable(tableOfKind.get(it.kind) ?? \"\"));",
    to: "const candidates = sorted;",
    expect: "a stray user_favorites row on a non-favoritable kind (posts) never surfaces as starred",
  },
  {
    name: "favoriteOnly is ignored",
    file: LOAD,
    from: "const filtered = favoriteOnly ? withFavorites.filter((it) => it.favorited) : withFavorites;",
    to: "const filtered = withFavorites;",
    expect: "favoriteOnly keeps only starred items",
  },
  {
    name: "every item reads favorited: true, whether starred or not",
    file: LOAD,
    from: "const withFavorites: LibraryItem[] = sorted.map((it) => ({ ...it, favorited: favoriteKeys.has(it.key) }));",
    to: "const withFavorites: LibraryItem[] = sorted.map((it) => ({ ...it, favorited: true }));",
    expect: "a favoritable, unstarred item reads favorited: false",
  },
  {
    name: "the page drops ?fav=1 on the floor",
    file: TIMELINE,
    from: 'const favoriteOnly = searchParams.fav === "1";',
    to: "const favoriteOnly = false;",
    expect: "the page reads ?fav=1",
  },
  {
    name: "the page does not pass favoriteOnly to the view",
    file: TIMELINE,
    from: "<LibraryView items={items} kind={kind} query={query} favoriteOnly={favoriteOnly} failed={failed} />",
    to: "<LibraryView items={items} kind={kind} query={query} favoriteOnly={false} failed={failed} />",
    expect: "the page hands favoriteOnly to the view",
  },
  {
    name: "the star chip's href forgets it is already on",
    file: VIEW,
    from: 'if (!favoriteOnly) params.set("fav", "1");',
    to: 'params.set("fav", "1");',
    expect: "the toggle flips fav on and off",
  },
  {
    // Anchored on hrefFor's own `if (query) …` line right before it, which
    // onboardingHrefFor does not have (it sets "q" unconditionally) — so
    // this hits only the kind-chip builder, not the onboarding examples.
    name: "a kind chip drops the favorites filter when switching kind",
    file: VIEW,
    from: 'if (query) params.set("q", query);\n    if (favoriteOnly) params.set("fav", "1");',
    to: "if (query) params.set(\"q\", query);",
    expect: "the kind chips keep fav set when switching kind",
  },
  {
    name: "no star badge on a starred item",
    file: VIEW,
    from: "{item.favorited && (",
    to: "{false && (",
    expect: "a starred item shows a filled star badge",
  },
  {
    name: "favorites-only empties fall back to the generic «nothing made»",
    file: VIEW,
    from: ') : favoriteOnly ? (\n            <EmptyState icon={Star} title={t("noFavorites.title")}>',
    to: ') : (\n            <EmptyState icon={Star} title={t("noFavorites.title")}>',
    expect: "an empty favorites-only result gets its own message",
  },
];

runMutations({
  name: "library",
  gate: GATE,
  targets: [LOAD, SOURCES, REQUESTED, TIMELINE, FILTERS, SLIDES_PAGE, SITE_SHELL, RESEARCH_SHELL, EL, EN, DE, LABEL_KEYS, VIEW],
  mutants: MUTANTS,
});
