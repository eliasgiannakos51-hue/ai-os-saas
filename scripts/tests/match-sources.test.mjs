#!/usr/bin/env node
/*
 * FOR EVERY MATCHER: IS ITS SOURCE WRITTEN FOR READING, OR FOR MATCHING?
 *
 * THE QUESTION IS THE OWNER'S, and it generalises two defects this
 * repository found in the same week:
 *
 *   - The module vocabulary was built from titles and field labels, which
 *     are NOUNS, because that is how an interface is named. 12 of 130
 *     verb-led questions reached their module; five languages scored zero.
 *   - The command palette RENDERED a translated label and MATCHED the
 *     untranslated English one. 168 of 490 (item x locale) pairs were
 *     reachable by the name on the screen; Greek 2 of 49, Arabic 0 of 49.
 *
 * Both are the same mistake. A string written to be READ and a string
 * written to be MATCHED are different strings, and neither defect is
 * visible when you review the list — every entry in both lists was
 * correct. What was wrong was where the list came from.
 *
 * So this file names EVERY surface in the product that matches a user's
 * words against something, says which kind of source it draws on, and
 * checks the property that makes that source safe. A new matcher added
 * without an entry here is the next instance of the shape.
 *
 * Run: node scripts/tests/match-sources.test.mjs
 */
import { readFileSync } from "node:fs";
import { stripComments } from "../check-mutation-markers.mjs";
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function ok(name, cond, detail) {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`);
  }
}

// ---------------------------------------------------------------------
console.log("== 1. the command palette matches what it displays ==");
{
  // WRITTEN FOR READING. lib/sidebar-nav.ts's `label` is an English
  // string that doubles as a state key; the palette renders it through
  // messages/*.json. The fix is not to translate the key — it is to give
  // the matcher every name the entry answers to.
  const palette = readFileSync("src/components/dashboard/command-palette.tsx", "utf8");
  // THE ANCHOR CLOSED THE LIST, and the list grew. It required the
  // candidates array to be exactly [translated, english] — correct on
  // the day it was written and red on 2026-09-19, when a third source
  // joined: the aliases in lib/palette-aliases.ts, added because «έσοδα»
  // reached nothing in production. Both original names are still
  // required; what is no longer required is that they are the only two.
  ok("the palette hands the matcher the label it renders",
    /candidates:\s*\[\s*translatedLabel\(item\.label\),\s*item\.label\s*[,\]]/.test(palette),
    "matching the raw English label is the defect this file exists for");
  ok("...and the words people actually type, which are not the label",
    /aliasesFor\(/.test(palette),
    "see scripts/tests/palette-aliases.test.mjs — «έσοδα» reached no page at all");
  ok("...and has no private matcher of its own",
    !/function filterAndRankItems/.test(palette));
  // The full cross-product lives in command-palette-language.test.mjs;
  // this is the wiring claim, which is the one that regresses silently.
}

// ---------------------------------------------------------------------
console.log("\n== 2. canned answers match phrasings, not titles ==");
{
  // WRITTEN FOR MATCHING, and it is the one surface that was right from
  // the start. help_articles.triggers is per-locale and the migration
  // says what it is for in as many words: "the phrasings a user actually
  // types". This checks that the sentence is still there AND that the
  // column is still per-locale, because either half alone can rot.
  const mig = readFileSync("supabase/migrations/20260816_help_articles.sql", "utf8");
  // includes(), not a regex, and for a specific reason: a regex literal
  // whose last word is followed by a slash and then a method call reads
  // as a directory-and-file to scripts/scan-self-claims.mjs, which
  // reported the tail of the pattern below as a comment naming a file
  // that is not there. The scanner was right about the shape and wrong
  // about the meaning, and the cheapest fix is to stop writing the shape
  // — including in this comment, which said it once and went red again.
  ok("triggers are documented as the phrasings a user types",
    mig.includes("phrasings a user actually types"),
    "if this sentence goes, the next author fills the column with titles");
  ok("...and are per-locale, so a French user is not matched on Greek",
    mig.includes("`triggers` is per-locale") && mig.includes("triggers text[]"));

  // AND THE MATCHER STILL READS THEM. A column written for matching that
  // nothing matches on is the same defect from the other end.
  const kb = readFileSync("src/lib/support/knowledge-base.ts", "utf8");
  ok("the matcher scores against triggers", /for \(const trigger of article\.triggers\)/.test(kb));
}

// ---------------------------------------------------------------------
console.log("\n== 3. the module classifier's vocabulary carries verbs ==");
{
  // WRITTEN FOR READING, and fixed on 2026-09-07. Titles and field
  // labels are nouns; `verbs` is the field that exists because of it.
  const syn = await loadTs("src/lib/ai/module-synonyms.ts");
  const slugs = Object.keys(syn.MODULE_SYNONYMS);
  ok("every module has a verbs list", slugs.every((s) => Array.isArray(syn.MODULE_SYNONYMS[s].verbs)),
    slugs.filter((s) => !Array.isArray(syn.MODULE_SYNONYMS[s].verbs)).join(", "));
  const empty = slugs.filter((s) => syn.MODULE_SYNONYMS[s].verbs.length === 0);
  ok("...and none of them is empty", empty.length === 0, empty.join(", "));
  // A TERM THAT LIVES ONLY IN `verbs`, which the first draft got wrong.
  // It asserted on "ξόδεψα", and that word is in finance's `primary` —
  // it was added there the day before the `verbs` field existed. So the
  // check passed with synonymsFor returning primary alone, which is
  // exactly the regression it was written to catch. Its own mutation
  // proved it inert.
  const verbsOnly = syn.MODULE_SYNONYMS.finance.verbs.find(
    (v) => !syn.MODULE_SYNONYMS.finance.primary.includes(v)
  );
  ok("finance has a verb that is not already a noun", Boolean(verbsOnly),
    "every verb duplicates a primary term, so the check below cannot fail");
  ok("synonymsFor emits the verbs, not just the nouns",
    Boolean(verbsOnly) && syn.synonymsFor("finance").includes(verbsOnly),
    `"${verbsOnly}" is in MODULE_SYNONYMS.finance.verbs and not in synonymsFor("finance")`);
  // The 13x10 measurement is module-verbs.test.mjs. This is the wiring.
}

// ---------------------------------------------------------------------
console.log("\n== 4. the search index matches the user's own words ==");
{
  // NEITHER, AND THAT IS WHY IT IS FINE. search_index is fed by triggers
  // on the user's own tables — the title and body of rows THEY wrote —
  // so there is no interface text in the matching path at all. Recorded
  // here so the absence is a finding rather than a gap in the list.
  const mig = readFileSync("supabase/migrations/20260824000000_unified_search.sql", "utf8");
  const specs = [...mig.matchAll(/\['([a-z_]+)','[a-z]+'/g)].map((m) => m[1]);
  ok("the index is fed from real tables", specs.length >= 10, `${specs.length} tables`);
  ok("...and they are the user's own content, not UI strings",
    specs.every((t) => t !== "sidebar" && !t.includes("label") && !t.includes("message")),
    specs.join(", "));

  // THE ONE THING THAT IS NOT FINE, and it is a different axis: help
  // articles are one row per (slug, locale) — see the 20260816 migration
  // — and the index carries NO locale column, so nothing filters them to
  // the reader's language. A Greek reader can be handed the Portuguese
  // copy of the same article, and there are ten copies of every article
  // competing for the same query.
  //
  // NOT FIXED HERE: the fix is a locale column on search_index plus a
  // filter in search_all, which is a migration, and this round did not
  // add one. Recorded in docs/v5-list.md as item 6b so it is a tracked
  // number rather than a comment. This check exists to go RED the day
  // somebody adds the column, so the note above cannot outlive the fact.
  const indexed = specs.includes("help_articles");
  const hasLocale = /\blocale\b/.test(mig);
  ok("help articles are indexed with no locale filter, and this is still true",
    indexed && !hasLocale,
    hasLocale
      ? "search_index now mentions a locale — if it is filtered, delete this check and the v5-list entry"
      : "help_articles left the index; update this check");
}

// ---------------------------------------------------------------------
console.log("\n== 5. no matcher was added without an entry above ==");
{
  // THE LIST IS THE POINT. Four surfaces are named here; a fifth that
  // matches user words against something and is not in this file is the
  // next instance of the shape, and nobody will notice it by reading.
  //
  // Counted by the one thing every such surface does: fold a user's
  // words with the shared fold before comparing them. A matcher that
  // does not do that has a bigger problem than this file.
  const { execSync } = await import("node:child_process");
  const out = execSync(
    "grep -rl 'normalizeForSearch\\|foldForMatch' src/lib src/components src/app --include=*.ts --include=*.tsx || true",
    { encoding: "utf8" }
  );
  // A COMMENT IS NOT A CALL. grep reads the raw file, so a module that
  // merely EXPLAINS which fold it delegates to — lib/chat/memory.ts says
  // "the same foldForMatch() the search box uses" in a sentence about the
  // helper it calls — counted as a folding surface and pushed this ratchet
  // over its ceiling. That is a false red on the one check meant to make a
  // new matcher a decision: the noise is what teaches people to raise the
  // number. Measured 2026-09-12: 29 files raw, 28 once the prose is gone,
  // and the one that drops is exactly that comment.
  const users = out
    .split("\n")
    .filter(Boolean)
    .filter((f) => /normalizeForSearch|foldForMatch/.test(stripComments(readFileSync(f, "utf8"))));

  // The files that MATCH, as opposed to the ones that merely fold (the
  // fold is also used for de-duplication and for display normalisation).
  // Each name below is accounted for in a section above, or is the fold
  // itself, or is a list filter whose source is the user's own rows.
  const ACCOUNTED = new Set([
    "src/lib/text/unicode-patterns.ts",        // the fold itself
    "src/lib/text/search-match.ts",            // the fold's list-filter wrapper
    "src/lib/command-palette-match.ts",        // section 1
    "src/lib/support/knowledge-base.ts",       // section 2
    "src/lib/ai/module-relevance.ts",          // section 3
    "src/lib/ai/module-synonyms.ts",           // section 3
    "src/components/dashboard/command-palette.tsx", // section 1
    // Flows (package 36): which tools one sentence names, by the same
    // cue words the producer matcher routes on, plus the few it does not
    // carry (pictures, charts, what does not exist yet). A planner, not a
    // search: a missed word drops a step from a plan the person sees and
    // approves before anything runs.
    "src/lib/flows/plan.ts",
    // Notes (2026-12-03): the search box over the person's own notes. A
    // list filter through the shared fold (foldForMatch on both sides), the
    // same call search-match.ts wraps — nothing of its own to measure.
    "src/components/notes/notes-shell.tsx",
    // The free ambiguity detector. It matches a user's words against cue
    // lists that ARE written for matching — phrasings a person types, in
    // all ten languages — and the whole cross-product is measured by
    // scripts/tests/ambiguity.test.mjs, which is a better answer to this
    // file's question than a section here restating it would be.
    //
    // It arrived unaccounted for and this ratchet caught it on the build
    // that introduced it, which is what the ratchet is for.
    "src/lib/ai/ambiguity.ts",
    // V6 #1, and it is NOT a matcher of user words — it folds a LANGUAGE
    // NAME that a transcription provider returned, to turn "greek" or
    // "Greek" into the code "el". The corpus it compares against is
    // Intl.DisplayNames, not anything a person typed.
    //
    // It is listed rather than exempted by the ceiling because the
    // ceiling's job is to make every new folder be looked at once, and
    // looking at this one takes a sentence. It uses foldForMatch rather
    // than toLowerCase for the reason accent-search.test.mjs holds at
    // zero: Turkish lower-cases I to a dotless ı, and a string from a
    // provider is not this code's to assume is ASCII.
    "src/lib/meetings/meeting-analysis.ts",
    // The free producer router (redesign phase 1). Same case as the line
    // above and answered the same way: its cues are phrasings a person
    // TYPES, in four scripts, and scripts/tests/producer-routes.test.mjs
    // runs thirty of them and prints every result rather than asserting
    // an accuracy. It also arrived unaccounted for and this ratchet
    // caught it on the build that introduced it — twice now, which is
    // the argument for keeping the ceiling at the measured value.
    "src/lib/create-studio/producer-routes.ts",
    // THE CHAT-MEMORY DEDUP KEY. It folds the extractor's own output, not
    // a phrase list — "Με λένε Ηλία" and "με λενε ηλια" have to be one
    // fact or the read window fills with repetitions of it. What makes it
    // accounted for rather than merely present is that the SAME fold has
    // to hold in two languages: the app writes with foldForMatch and the
    // migration's backfill writes with SQL's public.search_fold(), and
    // chat-memory-store.itest.mjs compares them against each other on a
    // real server. A disagreement there is a failing gate rather than a
    // duplicate row nobody notices.
    // (The correction flow on /dashboard/ai-memory writes a remembered line
    // from the browser and needs the same key. It is NOT listed here,
    // because it calls the module above rather than folding its own way —
    // which is the only reason it is safe, and an entry for it would be a
    // name in a register that this scan never produces.)
    "src/lib/chat/memory-fold.ts",
    // THE MODULE ORDER FOR A BRIEF (2026-09-27). It folds the brief the
    // person typed — "a site for a coffee shop" — and scores it against
    // the module vocabulary to decide which of their modules the
    // generator reads first. So it IS a matcher of user words, and it is
    // accounted for by section 3: the vocabulary, the scorer and the
    // ten-language term list are module-relevance.ts's, called rather
    // than reimplemented. What is new here is only the ORDER the caps in
    // this file then apply to, never the matching rule.
    //
    // The ceiling caught it on the build that introduced it, for the
    // third time — which is the argument for leaving the ceiling at the
    // measured value rather than raising it by one each time.
    "src/lib/ai/workspace-context.ts",
    // THE LIBRARY'S SNIPPET (package 5, 2026-10-07). The match itself is
    // matchesSearch, section 4's list filter over the user's own rows; what
    // folds here is only snippetAround, which finds WHERE in an item's own
    // text the query landed, so the card can show those words. It relies
    // on the fold being index-stable (unicode-patterns.ts) and
    // scripts/tests/library.test.mjs checks the sentence it cuts. The
    // ceiling caught it on the build that introduced it.
    "src/lib/library/sources.ts",
    // THE BUSINESS'S COLOURS AND NAME (package 6, 2026-10-07). Folds two
    // things: a colour word the person said, against a fixed table of
    // colour names written for exactly that (scripts/tests/brand-memory.test.mjs
    // runs it word by word); and the remembered name, against the brief,
    // only to avoid saying it twice. Neither decides what is shown to whom.
    "src/lib/memory/brand.ts",
    // OPENERS, NOT CONTENT (package 7, 2026-10-07). opensWithInstruction
    // folds only to compare the first words of a Chat message against
    // its own lists of instructions and questions ("φτιαξε" typed without
    // accents is "φτιάξε"); scripts/tests/chat-opens-tools.test.mjs runs it
    // on sentences in five languages, both ways.
    "src/lib/create-studio/intent-signals.ts",
    // THE CHATS PAGE'S SNIPPET, AND IT DOES NOT MATCH ANYTHING. The
    // match happened in the database (an ILIKE in
    // api/conversations/search) and in the browser (matchesSearch over
    // the titles); this file folds only to find WHERE in a message the
    // words landed, so the hundred-odd characters shown under the title
    // are cut around them instead of from the start. It decides nothing
    // about what is or is not a hit, so it cannot disagree with the
    // matcher — which is the risk this section is here to price.
    "src/lib/chat/conversation-search.ts",
    // CODING'S FIVE OPERATIONS, READ FROM THE REMARK (2026-10-22, the
    // owner's critical message). planTurn() folds the remark against
    // fixed EN/EL keyword lists ("convert"/"μεταφερω", "tests"/"δοκιμη",
    // "bugs"/"σφαλμα", "explain"/"εξηγησε") to pick the operation the
    // old five buttons used to set — the same thing opensWithInstruction
    // does for Chat's own tool-opening words, above. scripts/tests/
    // coding.test.mjs section 1 runs it in both languages.
    "src/lib/coding/operations.ts",
    // «ΤΑ ΔΙΚΑ ΜΟΥ» (2026-10-22, the owner's message), deciding which
    // kinds of the person's own rows a question is about before reading
    // any of them. For finance/sales/trading it borrows
    // module-synonyms.ts's vocabulary outright — the same list section 3
    // already accounts for — and scores every kind, borrowed or not,
    // with module-relevance.ts's own scoreTerms/questionWords rather than
    // a second scorer. What is new is only a flat EN/EL term list for the
    // nine kinds module-relevance.ts has no vocabulary for (site, slides,
    // posts, document, research, analysis, file, chat, coding) — not a
    // new matching rule — and it fails open the same way
    // workspace-context.ts does: a question that scores nothing gets the
    // first MAX_KINDS_READ kinds rather than a narrowed, possibly wrong,
    // guess.
    "src/lib/my-stuff/classify.ts",
    // THE BUSINESS'S OWN NETWORK (the 2026-11-07 market round,
    // docs/QUEUE.md «ΤΟ MOAT»), the same shape as brand.ts above: a role
    // a person said ("προμηθευτής"), folded and looked up against a
    // closed ~15-word table (roleFromWord — unrecognised is "other", so
    // a miss costs nothing); and the dedup fold for a contact's NAME
    // (contactNameFold, so "Γιώργος" said twice is one row with a
    // growing mention_count, not two), the same device
    // lib/chat/memory-fold.ts already uses for a whole remembered fact.
    // Neither decides what is shown to whom. scripts/tests/
    // business-contacts.test.mjs runs both, word by word.
    "src/lib/memory/contacts.ts",
    // WHICH FILES OF A PROJECT GO WITH A REQUEST (2027-01-02): the words of the
    // request against a file's own path and text, never against a list of ours.
    // A miss sends another file, and the screen says how many stayed behind;
    // coding-stage.test.mjs runs it.
    "src/lib/coding/project.ts",
    // ONE PRODUCT ONCE (2027-01-01): a product's name against the names of the same
    // person's own list, whole, so «ΚΑΦΕΣ» read from a photograph is the «Καφές» that is
    // there. A miss adds a row they can see and delete; business-profile.test.mjs runs it.
    "src/lib/business/profile.ts",
    // A name that somebody wrote in their own sentence: «@Άννα Μαρία» in a team's comment, and a connected app or account named in
    // Chat (2027-01-01). Each folds both sides alike and then looks at the letters beside what it found, and each is measured
    // where its cases are: team-comments.test.mjs («@Ανναμπέλα» is not Άννα) and chat-apps.test.mjs.
    "src/lib/team/comments.ts",
    // THE SAME QUESTION, AND WHETHER SOMEBODY IS IN IT (2027-01-02). A ready answer is given only for the whole question folded alike on both sides, so a miss asks
    // the model as always (ready-answers.test.mjs); the check for personal data folds what it reads against lists of its own and is measured over a hundred and
    // forty-four requests in two languages (personal-check.test.mjs, docs/PERSONAL-DATA-CHECK.md); and which older memory a new one may replace is a rule that only
    // chooses what a model is asked about (memory-care.test.mjs).
    "src/lib/ready/key.ts",
    // WHAT WAS SAID IN A MEETING, AND THE HEADER OF A STATEMENT (2027-01-02). A search inside the meetings goes through the matcher every search uses
    // (meeting-outcome.test.mjs); two decisions that are the same but for an accent are one; and a header of a bank's or a broker's file is looked up
    // in a list of names folded the same way, on files made as those programs write them (import-file.test.mjs), with the person's yes before a row is written.
    "src/lib/meetings/inside.ts",
    "src/lib/meetings/outcome.ts",
    "src/lib/import/file-read.ts",
    "src/lib/ready/personal.ts",
    "src/lib/memory/care.ts",
    "src/lib/mcp/chat-app.ts",
  ]);
  const unaccounted = users.filter((f) => !ACCOUNTED.has(f));

  // A RATCHET, NOT A ZERO. Most of the unaccounted files are list filters
  // over the user's own rows — generic-list, files-workspace,
  // mission-list — which are section 4's case and are safe for the same
  // reason. The number is printed every run and may not grow: a new
  // matcher has to be looked at and either added to ACCOUNTED with a
  // reason or given a section.
  console.log(`        ${users.length} files fold user words; ${unaccounted.length} are not named above`);
  // PINNED TO THE MEASURED VALUE, not to a comfortable one. The first
  // draft set this to 32 against a real 19, which is thirteen of slack —
  // enough for a new matcher to arrive without tripping anything, which
  // is the whole failure this section exists to prevent. At 19 any new
  // folding file is a red line and a decision.
  const CEILING = 19;
  ok(`at most ${CEILING} folding files are unaccounted for`,
    unaccounted.length <= CEILING,
    `${unaccounted.length}: ${unaccounted.slice(0, 8).join(", ")}`);
}

console.log(`\n${failures.length === 0 ? "PASSED" : "FAILED"}: ${pass} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
