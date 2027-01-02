/**
 * FIVE THINGS A PROJECT HOLDS THAT NO TRACKER OWNS.
 *
 * Redesign phase 2. docs/projects.md named the gap: files, conversations
 * and missions are what a project is actually FOR, and none of the three
 * was linkable — LINKABLE_MODULES was the thirteen classifier trackers
 * plus the build trackers, and a project could hold none of the work the
 * person came to do. Presentations and posts joined the list of absentees
 * later: presentations LEFT build-modules.ts in V5 #21 when it stopped
 * being a tracker and started generating, and posts never had a tracker
 * at all.
 *
 * WHY A THIRD REGISTRY AND NOT FIVE MORE BUILD_MODULES ENTRIES. Those two
 * registries mean something: CLASSIFIER_MODULES is "a table of typed
 * fields route_entry can file a sentence into", BUILD_MODULES is "a table
 * of rows the user types by hand", and scripts/tests/sidebar-naming.test.mjs
 * proves the second claim mechanically for every slug in it. A
 * conversation is neither. Putting it in either list would make the
 * "Link to…" picker work and would make three gates start describing
 * chat as a tracker somebody types rows into.
 *
 * So these are LINK-ONLY: enough for entity_links to resolve a headline
 * and draw a row, and nothing that claims they are trackers. `fields` is
 * empty and stays empty — a GenericAddForm over a conversation is not a
 * thing.
 */
import type { LinkableModule } from "@/lib/modules";

export const LINK_ONLY_MODULES: LinkableModule[] = [
  {
    slug: "files",
    titleKey: "sidebar.items.files",
    table: "user_files",
    // As the person named it — user_files.filename, sanitised for display
    // where it is written, never used to build a storage path.
    headlineKey: "filename",
    fields: [],
  },
  {
    slug: "conversations",
    titleKey: "sidebar.items.chat",
    table: "chat_conversations",
    headlineKey: "title",
    fields: [],
  },
  {
    slug: "missions",
    titleKey: "sidebar.items.missionControl",
    table: "ai_missions",
    // A mission has no name, only the goal it was created from, which is
    // what Mission Control shows at the top of it.
    headlineKey: "goal",
    fields: [],
  },
  {
    // A SIXTH, BEYOND THE FIVE THAT WERE ASKED FOR, and named as such.
    // The project page has an Agents section; without this entry that
    // section could only ever be empty, which is the "a row that promises
    // and does not deliver" shape this repository spent two rounds
    // removing from the sidebar. An agent is the same kind of thing as
    // the other five: work a project is FOR, owned by no tracker.
    slug: "agents",
    titleKey: "sidebar.items.agents",
    table: "user_agents",
    headlineKey: "name",
    fields: [],
  },
  {
    slug: "presentations",
    titleKey: "sidebar.items.presentations",
    table: "ai_presentations",
    headlineKey: "title",
    fields: [],
  },
  {
    slug: "posts",
    titleKey: "sidebar.items.posts",
    table: "generated_posts",
    // The brief the set was written from. There is no title on a set of
    // posts and inventing one for the picker would be a second name.
    headlineKey: "description",
    fields: [],
  },
  // WHAT A FLOW MAKES (MASTER 16, package 36): «site, εικόνες και posts
  // σε ένα έργο» is three rows in three tables, and the project can only
  // hold the tables named here. The REAL tables of each tool — the Site's
  // user_websites, the Image tool's generated_images — not the old
  // trackers (ai_websites, ai_images) the build modules still list.
  {
    slug: "sites",
    titleKey: "sidebar.items.websiteBuilder",
    table: "user_websites",
    headlineKey: "name",
    fields: [],
  },
  {
    slug: "generated-images",
    // The tool's own name, «Εικόνα». sidebar.items.images is the old
    // ai_images tracker's, and under it the picker showed «Ιδέες για
    // εικόνες» twice (projects.test.mjs, section 6).
    titleKey: "sidebar.items.imageTool",
    table: "generated_images",
    // The description the four pictures were made from.
    headlineKey: "prompt",
    fields: [],
  },
  {
    slug: "research",
    titleKey: "sidebar.items.deepResearch",
    table: "research_reports",
    headlineKey: "topic",
    fields: [],
  },
  {
    slug: "analyses",
    titleKey: "sidebar.items.dataAnalysis",
    table: "data_analyses",
    headlineKey: "title",
    fields: [],
  },
  // PROJECTS: THE CENTRE OF EVERYTHING (owner's message 2026-10-22, point
  // 6). «Κάθε αποτέλεσμα σε κάθε εργαλείο (site, αυτοματισμός, ανάλυση,
  // έρευνα, κώδικας, συνομιλία) έχει «⋯» με «Προσθήκη σε Project»» names
  // six tools; four of the six (site, research, chat via conversations,
  // and analysis) were already linkable. These two close the gap —
  // "ανάλυση" stays untouched (data_analyses, above, already covers it;
  // the Analyze tool's own UI is a separate, parallel effort and is not
  // touched by this round).
  {
    // DISTINCT FROM "automation" (sidebar.items.automation, the old
    // one-sentence tracker, lib/modules.ts) ON PURPOSE: the two are
    // different tables and a picker offering the same name for both
    // would be the exact defect `projects.test.mjs` section 6 already
    // holds the Image tool to (the "Ιδέες για εικόνες" collision,
    // package 36). "sidebar.items.automationFlow" is a new key — no
    // existing linkable module's title reads as "automation flow" in
    // any of the ten locales.
    slug: "automation-flows",
    titleKey: "sidebar.items.automationFlow",
    table: "automation_flows",
    headlineKey: "name",
    fields: [],
  },
  {
    // Reuses the Coding tool's own sidebar key — it left BUILD_MODULES in
    // V4 #19 (module-title-keys.ts's comment) and was in no registry at
    // all until now, so there is no collision to avoid.
    slug: "coding",
    titleKey: "sidebar.items.coding",
    table: "code_sessions",
    headlineKey: "title",
    fields: [],
  },
  // THREE MORE, FOR MY STUFF's OWN «Add to Project» / «Link to…»
  // (Κομμάτι 4, 2026-10-28). isProjectMemberTable() and the «Link to…»
  // picker both read LINKABLE_MODULES; without an entry here, a
  // document, a meeting or a real app could be opened and read in My
  // Stuff but never filed into a project or cross-linked — the one
  // action its own Κομμάτι 4 asks every record to have.
  {
    // "document" is one of the Library's original seven kinds
    // (library/sources.ts) — no old tracker under this table, no
    // collision to avoid.
    slug: "documents",
    titleKey: "sidebar.items.documents",
    table: "user_documents",
    headlineKey: "title",
    fields: [],
  },
  {
    // Reuses the real, shipped Meetings tool's own sidebar key
    // (sidebar-nav.ts) — no old tracker under this table either.
    slug: "meetings",
    titleKey: "sidebar.items.meetings",
    table: "meetings",
    headlineKey: "title",
    fields: [],
  },
  {
    // DISTINCT FROM "sidebar.items.apps" ON PURPOSE: that key is the OLD
    // ai_apps idea-tracker's own label ("App ideas", build-modules.ts,
    // slug "apps") — the exact "Ιδέες για εικόνες" collision
    // "generated-images" above already avoided, for the same reason.
    // `user_apps` is the REAL Apps tool (still behind the `apps-tool`
    // flag), so this is a new key, "sidebar.items.appBuilder".
    slug: "app-builder",
    titleKey: "sidebar.items.appBuilder",
    table: "user_apps",
    headlineKey: "title",
    fields: [],
  },
  // WHAT THE STUDIOS MAKE (2027-01-01): one table for Video, Films, Avatars and Audio, and
  // one each for Translate, Games and Sheets.
  { slug: "footage", titleKey: "sidebar.items.footage", table: "footage_projects", headlineKey: "title", fields: [] },
  { slug: "translations", titleKey: "sidebar.items.translations", table: "user_translations", headlineKey: "title", fields: [] },
  { slug: "games", titleKey: "sidebar.items.games", table: "user_games", headlineKey: "title", fields: [] },
  { slug: "sheets", titleKey: "sidebar.items.sheets", table: "user_sheets", headlineKey: "title", fields: [] },
  // A whiteboard and a dashboard, one table for both: the row says which it is, and «Add to Project» had been missing from both (found 2027-01-02).
  { slug: "canvases", titleKey: "sidebar.items.canvases", table: "user_canvases", headlineKey: "title", fields: [] },
];
