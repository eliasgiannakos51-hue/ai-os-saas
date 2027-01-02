#!/usr/bin/env node
/*
 * CAN tool-shell.test.mjs SEE A TOOL LEAVE THE SHELL'S RULES?
 *
 * A fifth option, a second box to type into, a step flow or a box of
 * limits coming back, the work no longer beside the conversation or no
 * way back from it on a phone, the shell drawn without its switch or on
 * top of the old page, and Posts losing its price, its stop or its route.
 * And (2026-10-09) the three things only the old pages had: the Files
 * collections, a Site's reference photos and its versions with Roll back.
 * And (2026-11-04) the approved editor layout behind the switch
 * "editor-shell": the full-width work, one white button, the 288px panel,
 * the floating field that stays mounted, the chip and the price in it.
 * And (2026-11-05, ED2) Site and Document to their approved screens: Publish
 * as Site's one white button, «More» holding everything else, no banner or
 * pills above the page, the AI line under it, the address bar, a part
 * pressed without closing the work, the one-row field, Document's tag and
 * its centred page.
 *
 * Run: node scripts/tests/tool-shell.mutation.mjs
 */
import { readFileSync } from "node:fs";
import { writeFileSync } from "./lib/sidecar-write.mjs";
import { execFileSync } from "node:child_process";

const GATE = "scripts/tests/tool-shell.test.mjs";
const SHELL = "src/components/shell/tool-shell.tsx";
const POSTS = "src/components/posts/posts-shell.tsx";
const PAGE = "src/app/dashboard/posts/page.tsx";
const SLIDES = "src/components/presentations/presentations-shell.tsx";
const SLIDES_PAGE = "src/app/dashboard/presentations/page.tsx";
const RESEARCH = "src/components/research/research-shell.tsx";
// ANALYZE AND FILES MERGED INTO ONE FILE 2026-10-22 (the owner's message
// after #332, item 4) — both names point at it now, kept separate so each
// mutation below still reads as "which half of the merge this is".
const ANALYZE = "src/components/analyze/analyze-shell.tsx";
const FILES = "src/components/analyze/analyze-shell.tsx";
const UPLOAD = "src/lib/files/upload-file.ts";
const SITE = "src/components/website-builder/website-shell.tsx";
const SITE_REQUESTS = "src/lib/website-builder/site-requests.ts";
const SITE_GENERATE = "src/app/api/websites/generate/route.ts";
const JOBS = "src/lib/jobs/start-and-watch.ts";
// The collections prop moved to the merged page when Files redirected
// into Analyze (2026-10-22) — FILES_PAGE now names where it actually is.
const FILES_PAGE = "src/app/dashboard/data-analysis/page.tsx";
const FILES_OLD = "src/app/dashboard/files/page.tsx";
const SITE_PHOTOS = "src/lib/website-builder/site-photos.ts";
const SITE_HISTORY = "src/components/website-builder/site-history.tsx";
// The approved editor layout (2026-11-04, the switch "editor-shell").
const EDITOR = "src/components/shell/editor-shell.tsx";
const DASH_LAYOUT = "src/app/dashboard/layout.tsx";
const IMAGES_PAGE = "src/app/dashboard/images/page.tsx";
const TOPNAV = "src/components/dashboard/top-nav.tsx";
const PUBLISH = "src/components/publishing/publish-control.tsx";
const MORE = "src/components/shell/more-menu.tsx";
const FRAME_CHROME = "src/components/website-builder/browser-frame.tsx";
const COMPOSER_SRC = "src/components/chat/chat-composer.tsx";
const DOCS = "src/components/documents/documents-shell.tsx";
const CSS = "src/app/globals.css";
const TARGETS = [GATE, SHELL, POSTS, PAGE, SLIDES, SLIDES_PAGE, RESEARCH, ANALYZE, FILES, UPLOAD, SITE, SITE_REQUESTS, SITE_GENERATE, JOBS, FILES_PAGE, FILES_OLD, SITE_PHOTOS, SITE_HISTORY, EDITOR, DASH_LAYOUT, IMAGES_PAGE, TOPNAV, PUBLISH, MORE, FRAME_CHROME, COMPOSER_SRC, DOCS, CSS];

const MUTANTS = [
  {
    name: "a fifth option under the field",
    file: POSTS,
    from: '      options={editing && editor ? [] : [\n',
    to: '      options={editing && editor ? [] : [\n        <button key="a" type="button" />,\n        <button key="b" type="button" />,\n        <button key="c" type="button" />,\n',
    expect: "at most four",
  },
  {
    name: "a second box to type into",
    file: POSTS,
    from: '                  <input type="checkbox" checked={platforms.includes(p)} onChange={() => togglePlatform(p)} />',
    to: '                  <input type="checkbox" checked={platforms.includes(p)} onChange={() => togglePlatform(p)} /><input type="text" />',
    expect: "nothing to type into but the shell's field",
  },
  {
    name: "the box of limits comes back",
    file: POSTS,
    from: '          {!editing && <p className="mt-1.5 text-[11px] text-muted">{t("limits.no_publish")}</p>}',
    to: '          {!editing && <p className="mt-1.5 text-[11px] text-muted">{t("limits.no_publish")}</p>}\n          {POST_LIMITS.map((l) => <p key={l}>{l}</p>)}',
    expect: "no box of limits",
  },
  {
    name: "the work is drawn under the conversation instead of beside it",
    file: SHELL,
    from: "lg:static lg:z-auto lg:w-[60%] lg:shrink-0",
    to: "lg:static lg:z-auto lg:w-full lg:shrink-0",
    expect: "the work is beside it",
  },  {
    name: "on a phone the tab bar is drawn over the work's last 64px",
    file: SHELL,
    from: " pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0",
    to: "",
    expect: "on a phone the work ends above the tab bar",
  },

  {
    name: "no way back from the work on a phone",
    file: SHELL,
    from: 'data-testid="tool-shell-back" className={`${ACTION} lg:hidden`}',
    to: 'data-testid="tool-shell-back" className={`${ACTION} hidden`}',
    expect: "a button back to the conversation",
  },
  {
    name: "the options leave the field",
    file: SHELL,
    from: '              {options.length > 0 && (\n                <div data-testid="tool-shell-options"',
    to: '              {options.length > 99 && (\n                <div data-testid="tool-shell-options"',
    expect: "the options are drawn under that field",
  },
  {
    name: "a page reads the removed switch again and keeps the shell from some readers",
    file: PAGE,
    from: '  return (\n    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">\n      <PostsShell',
    to: '  if (!(await isFeatureOn("tool-shell", user))) return null;\n  return (\n    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">\n      <PostsShell',
    expect: "no page or component reads it",
  },
  {
    name: "Posts stops showing the price before sending",
    file: POSTS,
    from: "          {!running && length > 0 && <CostEstimateHint credits={planning ? monthEstimate.credits : editing ? editEstimate.credits : estimate.credits} />}\n",
    to: "",
    expect: "the price shows before sending",
  },
  {
    name: "Stop no longer stops",
    file: POSTS,
    from: "      onStop={() => stopWork(abortRef.current)}",
    to: "      onStop={() => {}}",
    expect: "Stop aborts the request",
  },
  {
    name: "the shell imports the old page",
    file: POSTS,
    from: 'import { ToolShell, ChosenBox, OPTION, type ShellTurn } from "@/components/shell/tool-shell";',
    to: 'import { ToolShell, ChosenBox, OPTION, type ShellTurn } from "@/components/shell/tool-shell";\nimport { PostsWorkspace } from "@/components/posts/posts-workspace";',
    expect: "imports no page component",
  },
  {
    // THREE EXTRA, NOT ONE: Slides moved «Πρόσφατα»/«Νέο» into the [◧]
    // history column (Batch 1, 2026-10-21), so the real count today is
    // two (count, images) — one more button would still be at most four
    // and this mutant would go MISSED, the way it did the moment that
    // move landed. Three pushes any count from 0 to 4 over the line.
    name: "Slides: a fifth option",
    file: SLIDES,
    from: '      options={stage && wide && editing ? [] : [\n',
    to: '      options={[\n        <button key="x1" type="button" />,\n        <button key="x2" type="button" />,\n        <button key="x3" type="button" />,\n',
    expect: "at most four",
  },
  {
    name: "Slides: what is said to an open deck writes a new one instead of changing it",
    file: SLIDES,
    from: "      onSend={(text) => void (editing ? change(text) : write(text))}",
    to: "      onSend={(text) => void write(text)}",
    expect: "what is said next changes it",
  },
  {
    name: "Slides: the photographs stay behind after a refusal",
    file: SLIDES,
    from: '        say("tool", refusal(String(body?.error ?? ""), MAX_DECK_DESCRIPTION_CHARS));\n        await discardUploads();',
    to: '        say("tool", refusal(String(body?.error ?? ""), MAX_DECK_DESCRIPTION_CHARS));',
    expect: "the photographs are removed again",
  },
  {
    name: "Slides: the page reads the removed switch again and keeps the shell from some readers",
    file: SLIDES_PAGE,
    from: '  return (\n    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">\n      <PresentationsShell',
    to: '  if (!(await isFeatureOn("tool-shell", user))) return null;\n  return (\n    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">\n      <PresentationsShell',
    expect: "no page or component reads it",
  },
  {
    name: "Slides: the price of a change is not shown",
    file: SLIDES,
    from: "<CostEstimateHint credits={editing ? editEstimate.credits : estimate.credits} />",
    to: "<CostEstimateHint credits={estimate.credits} />",
    expect: "the price shows before sending, for a new deck and for a change",
  },
  {
    name: "Research: a subject said is run at once, with no plan to approve",
    file: RESEARCH,
    from: "      onSend={(text) => void (editing ? changeSection(text) : plan(text))}",
    to: "      onSend={(text) => void run(text)}",
    expect: "is PLANNED, not run",
  },
  {
    name: "Research: the plan loses its price",
    file: RESEARCH,
    from: '            <p className="text-xs font-medium text-foreground">{t("estimate", { credits })}</p>\n',
    to: "",
    expect: "its questions and its price",
  },
  {
    name: "Research: a stalled run is never nudged",
    file: RESEARCH,
    from: "            if (previous === current) void fetch(`/api/research/${report.id}/continue`, { method: \"POST\", keepalive: true }).catch(() => undefined);\n",
    to: "",
    expect: "a stalled run is nudged",
  },
  {
    name: "Analyze: a question with no file goes nowhere and says nothing",
    file: ANALYZE,
    from: '    if (!current) {\n      note("user", question);\n      note("tool", tShell("analyze.needFile"));\n      return;\n    }',
    to: "",
    expect: "it says to upload one",
  },
  {
    name: "Analyze: the answers lose the rows they stand on",
    file: ANALYZE,
    from: '<div data-testid="analysis-evidence" className="mt-2">',
    to: '<div className="mt-2">',
    expect: "each answer with the rows it stands on",
  },
  {
    name: "Files: an object with no row is left in the bucket",
    file: UPLOAD,
    from: "      await createBrowserSupabase().storage.from(FILE_BUCKET).remove([path]);\n",
    to: "",
    expect: "is removed from the bucket",
  },
  {
    name: "Files: a question with nothing ticked is sent anyway",
    file: FILES,
    from: "    if (selected.length === 0) {",
    to: "    if (false) {",
    expect: "nothing is asked with nothing ticked",
  },
  {
    name: "Files: the answer loses where it came from",
    file: FILES,
    from: '<ul data-testid="files-citations" className="mt-1 space-y-0.5">',
    to: '<ul className="mt-1 space-y-0.5">',
    expect: "the page it came from",
  },
  {
    name: "Site: the preview runs the generated page's scripts",
    file: SITE,
    from: 'srcDoc={chosen === null ? html : outlineBoxes(html, chosen)}\n                    sandbox=""',
    to: 'srcDoc={chosen === null ? html : outlineBoxes(html, chosen)}\n                    sandbox="allow-scripts"',
    expect: "is sandboxed",
  },
  {
    name: "Site: a change to a finished site builds a new one instead",
    file: SITE,
    from: '    if (current && current.status === "completed") {',
    to: "    if (false) {",
    expect: "what is said changes it",
  },
  {
    name: "Site: the invented-number check accuses numbers typed in an earlier visit",
    file: SITE,
    from: 'asked[current.id] ? findInventedNumbers(html, asked[current.id].join("\\n")) : []',
    to: 'findInventedNumbers(html, (asked[current.id] ?? []).join("\\n"))',
    expect: "accuses no number the person typed",
  },
  // ---- a refusal said in the reader's language (2026-10-08)
  {
    name: "Site: a failed build says the worker's English sentence",
    file: SITE,
    from: 'say({ role: "tool", text: failedText(record) });',
    to: 'say({ role: "tool", text: record.error_message ?? t("generateFailed") });',
    expect: "no route's English is said to the reader",
  },
  {
    name: "Site: a stop is no longer said by its note",
    file: SITE,
    from: "    if (stopped) return describeNote(stopped);\n",
    to: "",
    expect: "a stop by its note",
  },
  {
    name: "Site: out of credits on a new site is read as the limits",
    file: SITE_REQUESTS,
    from: '  const short = data?.code === "insufficientCredits";',
    to: '  const short = data?.code === "never";',
    expect: "read from the code, not from the sentence",
  },
  {
    name: "Site: a refusal before any work is a site not made, with the route's sentence",
    file: SITE_REQUESTS,
    from: '    if (data.rateLimited) return { kind: "refused", error: refusedBeforeWork(data), ...routeSaid(data) };\n',
    to: "",
    expect: "read from the code, not from the sentence",
  },
  {
    name: "Site: the route says not enough credits without its code",
    file: SITE_GENERATE,
    from: '          code: "insufficientCredits",\n          message: insufficientCreditsMessage(check.remaining, estimatedCost),',
    to: "          message: insufficientCreditsMessage(check.remaining, estimatedCost),",
    expect: "carries its code",
  },
  {
    name: "Research: a refused plan says the route's English",
    file: RESEARCH,
    from: 'say({ role: "tool", text: named(data, response.status) ? failures.refused(data, response.status, "plan") : refusalText(response.status, data) });',
    to: 'say({ role: "tool", text: data.error ?? t("planError") });',
    expect: "no route's English is said to the reader",
  },
  {
    name: "Files: a failed question says the provider's own message",
    file: FILES,
    from: "              : failures.ask(outcome),\n        });",
    to: "              : outcome.error || t(\"askError\"),\n        });",
    expect: "no route's English is said to the reader",
  },
  {
    name: "Files: the question's refusal loses its status",
    file: JOBS,
    from: ", status: response.status, body: started };",
    to: " };",
    expect: "a failed job in the screen's words",
  },
  {
    name: "Files: a file over the plan's limit is said as the route wrote it",
    file: FILES,
    from: '          !outcome.status || uploadRefusal(outcome.body ?? null, outcome.status) !== "uploadError"',
    to: "          true",
    expect: "a file the plan has no room for is the plan's limit",
  },
  {
    name: "Files: the plan's limit is said as a missing feature",
    file: FILES,
    from: "outcome.body?.limitReached ? { ...outcome.body, code: \"planLimit\" } : outcome.body ?? null",
    to: "outcome.body ?? null",
    expect: "is the plan's limit",
  },
  {
    name: "Analyze: out of credits is said as 'not answered'",
    file: ANALYZE,
    from: 'note("tool", refusal(response.status, body?.error, t("ask.failed")));',
    to: 'note("tool", t("ask.failed"));',
    expect: "said as such",
  },
  {
    name: "Slides: Stop does not reach a change",
    file: SLIDES,
    from: "        signal: controller.signal,\n        body: JSON.stringify({ instruction:",
    to: "        body: JSON.stringify({ instruction:",
    expect: "Stop reaches a change",
  },
  // ---- 2026-10-09: what the verify pass found under the same heading
  {
    name: "Research: a plan the host answered in text throws into 'offline'",
    file: RESEARCH,
    from: "const data = await response.json().catch(() => null);\n      if (!data?.ok) {",
    to: "const data = await response.json();\n      if (!data?.ok) {",
    expect: "is not the connection",
  },
  {
    name: "Files: a file over 4MB says storage's own English when storage is unreachable",
    file: UPLOAD,
    from: "error: unanswered ? (words.offline ?? words.error) : words.error",
    to: "error: words.error",
    expect: "never storage's English",
  },
  {
    name: "Files: the shell gives the upload no words for the connection",
    file: FILES,
    from: "        offline: describe(new ApiError(0, null)).text,\n",
    to: "",
    expect: "never storage's English",
  },
  {
    name: "Files: an upload with no connection says the browser's English",
    file: FILES,
    from: '    } catch (err) {\n      addToast(describe(err).text, "error");\n    } finally {\n      setFilesUploading(null);',
    to: '    } catch (err) {\n      addToast(getErrorMessage(err, tFiles("uploadError")), "error");\n    } finally {\n      setFilesUploading(null);',
    expect: "no route's English is said to the reader",
  },
  // ---- 2026-10-09: what the old pages had, inside the shell (the owner's
  // decision: with the switch on, no function is lost)
  {
    name: "Files: the page no longer hands the shell its collections",
    file: FILES_PAGE,
    from: "        initialCollections={initialCollections}\n",
    to: "",
    expect: "the collections the merged page reads are handed to the shell",
  },
  {
    name: "Files: the old address stops redirecting to the merged tool",
    file: FILES_OLD,
    from: '  redirect(query ? `/dashboard/data-analysis?${query}` : "/dashboard/data-analysis");',
    to: '  void (query ? `/dashboard/data-analysis?${query}` : "/dashboard/data-analysis");',
    expect: "the old address redirects to it unconditionally",
  },
  {
    name: "Files: a collection pressed no longer selects its files",
    file: FILES,
    from: "onClick={() => setSelected(readyIds(collection))}",
    to: "onClick={() => setSelected([])}",
    expect: "pressed to select its files again",
  },
  {
    name: "Files: the collection is saved without the files that are selected",
    file: FILES,
    from: "body: JSON.stringify({ name, fileIds: selected }),",
    to: "body: JSON.stringify({ name }),",
    expect: "through the page's route, with the page's body",
  },
  {
    name: "Files: the name typed is asked of the files as a question",
    file: FILES,
    from: "    if (naming) return void saveCollection(text);\n",
    to: "",
    expect: "the next thing sent is the name",
  },
  {
    name: "Files: a refused collection says the route's English",
    file: FILES,
    from: 'say({ role: "tool", text: tFiles("collectionError") });',
    to: 'say({ role: "tool", text: data?.error ?? tFiles("collectionError") });',
    expect: "no route's English is said to the reader",
  },
  {
    name: "Site: photos are no longer offered to the field",
    file: SITE,
    from: '      attach={pending ? undefined : { accept: ACCEPTED_REFERENCE_IMAGE_TYPES.join(","), label: tShell("site.photosAttach"), onFiles: addPhotos }}\n',
    to: "",
    expect: "photos are given to the field",
  },
  {
    name: "Site: a photo over 5MB is taken",
    file: SITE_PHOTOS,
    from: "    if (file.size > MAX_REFERENCE_IMAGE_BYTES) {",
    to: "    if (file.size > MAX_REFERENCE_IMAGE_BYTES * 100) {",
    expect: "the old page's rules",
  },
  {
    name: "Site: a new site is made without its photos",
    file: SITE,
    from: "await generate(websiteNameFrom(text).slice(0, MAX_NAME_LENGTH), description, false, paths);",
    to: "await generate(websiteNameFrom(text).slice(0, MAX_NAME_LENGTH), description, false, []);",
    expect: "the paths go with the next message",
  },
  {
    name: "Site: the answers to its questions drop the photos",
    file: SITE,
    from: "void generate(pending.name, enriched, true, pending.paths);",
    to: "void generate(pending.name, enriched, true, []);",
    expect: "the paths go with the next message",
  },
  {
    name: "Site: a change is sent without its photos",
    file: SITE,
    from: "pageSlug: slug, referenceImagePaths });",
    to: "pageSlug: slug });",
    expect: "what is said changes it",
  },
  {
    name: "Site: the shared request leaves the photos behind on the way to the route",
    file: SITE_REQUESTS,
    // RE-ANCHORED 2026-10-22: the body went multi-line when `projectId`
    // joined it (owner's message, point 6). The defect is unchanged — the
    // photos never reach the route.
    from: "      referenceImagePaths,\n      skipClarification: input.skipClarification,",
    to: "      referenceImagePaths: [],\n      skipClarification: input.skipClarification,",
    expect: "hand them to the routes",
  },
  {
    name: "Site: a photo that did not go up is quietly left out",
    file: SITE_PHOTOS,
    from: '  if (results.some((r) => r.error)) return { ok: false, reason: "failed" };\n',
    to: "",
    expect: "none is counted if one fails",
  },
  {
    name: "Site: the price leaves the photos out",
    file: SITE,
    from: "{ model: WEBSITE_BUILDER_MODEL, inputChars: length, imageCount: photos.length, planSlug }",
    to: "{ model: WEBSITE_BUILDER_MODEL, inputChars: length, imageCount: 0, planSlug }",
    expect: "the price counts the photos",
  },
  {
    name: "Site: the versions are no longer drawn",
    file: SITE,
    from: "body: showingHistory ? (",
    to: "body: !current ? (",
    expect: "its versions are one press away",
  },
  {
    name: "Site: «History» is not over the preview, so the list cannot be opened",
    file: SITE,
    from: '              {!editor && <AiGeneratedNotice variant="block" />}\n              {!editor && historyToggle}\n',
    to: '              {!editor && <AiGeneratedNotice variant="block" />}\n',
    expect: "its versions are one press away",
  },
  {
    name: "Site: an earlier version is previewed with its scripts running",
    file: SITE,
    from: 'srcDoc={shownHtml}\n                    sandbox=""',
    to: 'srcDoc={shownHtml}\n                    sandbox="allow-scripts"',
    expect: "read-only and sandboxed",
  },
  {
    name: "Site: no way back to the latest",
    file: SITE,
    from: 'onClick={() => setViewing(null)} data-testid="site-latest"',
    to: 'onClick={() => setBox(null)} data-testid="site-latest"',
    expect: "the way back to the latest",
  },
  {
    name: "Site: Roll back is offered on the version that is live now",
    file: SITE_HISTORY,
    from: "{index > 0 && (",
    to: "{index >= 0 && (",
    expect: "Roll back on every one but the newest",
  },
  {
    name: "Site: Roll back is sent without the version",
    file: SITE_HISTORY,
    from: "body: JSON.stringify({ versionId: version.id }),",
    to: "body: JSON.stringify({ version: version.version_number }),",
    expect: "Roll back on every one but the newest",
  },
  {
    name: "Site: the rollback's English row is shown as the server wrote it",
    file: SITE_HISTORY,
    from: "const back = description?.match(/^Rolled back to version (\\d+)$/);",
    to: "const back = description?.match(/^Restored version (\\d+)$/);",
    expect: "are said in the screen's words",
  },
  {
    name: "Site: a refused rollback says the route's English",
    file: SITE_HISTORY,
    from: '        addToast(tPub("rollbackError"), "error");\n        return;',
    to: '        addToast(data?.error ?? tPub("rollbackError"), "error");\n        return;',
    expect: "are said in the screen's words",
  },
  // ---- 2026-11-04: the approved editor layout (section 11)
  {
    name: "editor: the work is a 60% pane again instead of the full width",
    file: EDITOR,
    from: 'data-testid="editor-stage" className="min-w-0 flex-1 bg-workspace',
    to: 'data-testid="editor-stage" className="min-w-0 lg:w-[60%] bg-workspace',
    expect: "the work takes the full width",
  },
  {
    name: "editor: a second white button in the shell",
    file: EDITOR,
    from: 'data-testid="editor-chat-close" className={ACTION}',
    to: 'data-testid="editor-chat-close" className="bg-button text-button-ink"',
    expect: "EXACTLY ONE white button",
  },
  {
    name: "editor: with a panel open, the options are drawn in the field as well",
    file: EDITOR,
    from: "const optionsInField = options.length > 0 && !(work && panel);",
    to: "const optionsInField = options.length > 0;",
    expect: "the panel is 288px",
  },
  {
    name: "editor: the floating field runs under the panel",
    file: EDITOR,
    from: ' ${panel ? "lg:end-72" : ""}',
    to: "",
    expect: "never over the panel",
  },
  {
    name: "editor: the field is drawn twice, so opening work remounts it and puts the quick job's text back",
    file: EDITOR,
    from: '{work && !beside && phoneView === "chat" && (',
    to: '{field}{work && !beside && phoneView === "chat" && (',
    expect: "drawn once, so it stays mounted",
  },
  {
    name: "editor: Esc no longer closes the conversation",
    file: EDITOR,
    from: '      if (e.key === "Escape") closeChat();\n',
    to: "",
    expect: "Esc closes",
  },
  {
    name: "editor: on a phone the tab bar covers the field",
    file: EDITOR,
    from: '"fixed inset-0 z-[60] flex min-w-0 flex-col bg-background pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 lg:static lg:z-auto lg:flex-1"',
    to: '"fixed inset-0 z-[60] flex min-w-0 flex-col bg-background lg:static lg:z-auto lg:flex-1"',
    expect: "above the tab bar, as the old shell measured it",
  },
  {
    name: "editor: every price under the shell is pulled into the field, the work's own included",
    file: EDITOR,
    from: '      <div data-testid="tool-shell" data-shell="editor"',
    to: '      <FieldSlotsProvider value={slots}><div data-testid="tool-shell" data-shell="editor"',
    expect: "only the FIELD hears them",
  },
  {
    name: "editor: a ChosenBox draws its own line under the field as well as the chip",
    file: SHELL,
    from: "  if (inField) return null;\n",
    to: "",
    expect: "the selected piece is a chip in the field",
  },
  {
    name: "editor: the shell hands over whatever the switch says",
    file: SHELL,
    from: "  if (editor) {",
    to: "  if (true) {",
    expect: "only when the switch says so",
  },
  {
    name: "editor: the layout reads the switch AFTER the sample, one more round trip on every page",
    file: DASH_LAYOUT,
    from: '  const [sampleImport, editorShell] = await Promise.all([findSampleImport(supabase, user.id), isFeatureOn("editor-shell", user)]);',
    to: '  const sampleImport = await findSampleImport(supabase, user.id);\n  const editorShell = await isFeatureOn("editor-shell", user);',
    expect: "read ONCE, in the dashboard's layout",
  },
  {
    name: "editor: a page reads the switch on its own",
    file: IMAGES_PAGE,
    from: "      <ImageShell",
    to: '      {(await isFeatureOn("editor-shell", user)) && null}\n      <ImageShell',
    expect: "no page or component reads it on its own",
  },
  {
    name: "editor: «Make anything» is filled white again",
    file: TOPNAV,
    from: 'className="btn-quiet min-w-[44px] shrink-0 justify-center lg:px-3.5"',
    to: 'className="btn-quiet min-w-[44px] shrink-0 justify-center bg-button text-button-ink lg:px-3.5"',
    expect: "«Make anything» is outlined",
  },
  // ---- ED2 (2026-11-05): Site and Document to their approved screens ----
  {
    name: "Site's Publish is no longer the bar's white button",
    file: SITE,
    from: "          primary: sitePrimary,\n",
    to: "",
    expect: "Site: Publish is the bar's ONE white button",
  },
  {
    name: "a second publish control is drawn inside the bar, which is drawn twice by width",
    file: SITE,
    from: '              <MoreMenu label={tShell("editor.more")}',
    to: '              <PublishControl websiteId={current.id} websiteName={current.name} />\n              <MoreMenu label={tShell("editor.more")}',
    expect: "...told by ONE publish control",
  },
  {
    name: "what Publish said about the site open a moment ago is shown for this one",
    file: SITE,
    from: "publishState && current && publishState.siteId === current.id && current.status",
    to: "publishState && current && current.status",
    expect: "...and what it says is about THIS site",
  },
  {
    name: "«Publish changes» reads the empty dialog field again",
    file: PUBLISH,
    from: "const target = !open && site ? validateSubdomain(site.subdomain) : check;",
    to: "const target = check;",
    expect: "«Publish changes» after a reload",
  },
  {
    name: "Site: in the editor layout «More» no longer opens the versions",
    file: SITE,
    from: '{ id: "versions", label: t("tabHistory"), icon: <History className="h-4 w-4 shrink-0" aria-hidden="true" />, onSelect: () => setHistory(showingHistory ? null : current.id),',
    to: '{ id: "versions", label: t("tabHistory"), icon: <History className="h-4 w-4 shrink-0" aria-hidden="true" />, onSelect: () => setViewing(null),',
    expect: "its versions are one press away",
  },
  {
    name: "undo is dropped from «More»",
    file: SITE,
    from: '{ id: "undo", label: tShell("pages.undo"),',
    to: '{ id: "undone", label: tShell("pages.undo"),',
    expect: "Site: nothing the old bar had is dropped",
  },
  {
    name: "Esc no longer closes «More»",
    file: MORE,
    from: 'else if (event.key === "Escape") {',
    to: 'else if (event.key === "Esc") {',
    expect: "«More» is a menu button",
  },
  {
    name: "the AI banner is back above the page in the editor layout",
    file: SITE,
    from: '{!editor && <AiGeneratedNotice variant="block" />}',
    to: '<AiGeneratedNotice variant="block" />',
    expect: "Site: above the page, no banner",
  },
  {
    name: "the numbered pills are back above the page in the editor layout",
    file: SITE,
    from: "{!editor && !shown && complete && boxes.length > 1 && (",
    to: "{!shown && complete && boxes.length > 1 && (",
    expect: "Site: above the page, no banner",
  },
  {
    name: "the AI label disappears from the editor layout",
    file: SITE,
    from: '              {editor && <AiGeneratedNotice variant="line" />}\n',
    to: "",
    expect: "...and the AI label is not lost",
  },
  {
    name: "the frame's bar is the dots again",
    file: FRAME_CHROME,
    from: '{chrome === "address" ? (',
    to: '{chrome === "adress" ? (',
    expect: "Site: the frame's bar is a shield and the address",
  },
  {
    name: "pressing a part closes the work on a phone again",
    file: SITE,
    from: "if (i >= boxes.length) return;\n",
    to: "if (i >= boxes.length) return;\n                        if (!workIsBeside()) setPane(null);\n",
    expect: "Site: a part pressed in the page is chosen there",
  },
  {
    name: "the price of a change leaves Site's field",
    file: SITE,
    from: '          {editor && !busy && !pending && current?.status === "completed" ? <FieldCost text={tEstimate("approx", { count: changeCost(html) })} /> : null}\n',
    to: "",
    expect: "Site: the price of a change is said in the field",
  },
  {
    name: "the new-site options squeeze into the field over a made site",
    file: SITE,
    from: 'options={editor && current?.status === "completed" && !pending ? [] : [',
    to: "options={[",
    expect: "Site: once a site is made, the new-site options leave the field",
  },
  {
    name: "the field is focused on arrival over open work again",
    file: COMPOSER_SRC,
    from: 'autoFocus={shape !== "inline"}',
    to: "autoFocus",
    expect: "the field is not focused on arrival",
  },
  {
    name: "an empty field is no longer as tall as its placeholder",
    file: COMPOSER_SRC,
    from: "      if (!el.value) resize(el);\n    };\n    fit();",
    to: "    };\n    fit();",
    expect: "an empty field is as tall as its placeholder",
  },
  {
    name: "Document loses its tag",
    file: DOCS,
    from: '          status: wordCount === null ? undefined : t("words", { count: wordCount }),\n',
    to: "",
    expect: "Document: the tag is the document's word count",
  },
  {
    name: "Document's page is no longer centred",
    file: CSS,
    from: "@apply mx-auto w-full max-w-[740px] flex-1",
    to: "@apply w-full max-w-[740px] flex-1",
    expect: "Document: the page is centred on the stage",
  },
  {
    name: "Document's fixed kind squeezes into the field over an open document",
    file: DOCS,
    from: "options={editor && editing ? [] : [",
    to: "options={[",
    expect: "Document: once a document is open its fixed kind leaves the field",
  },
  {
    name: "on a phone «+» sits alone above the chosen piece again",
    file: COMPOSER_SRC,
    from: '"max-lg:-order-2 max-lg:basis-full"',
    to: '"max-lg:basis-full"',
    expect: "on a phone the chosen piece is the field's first row",
  },
  {
    name: "pressing a paragraph closes the work on a phone again",
    file: DOCS,
    from: "if (!editor && !workIsBeside()) setPane(null);",
    to: "if (!workIsBeside()) setPane(null);",
    expect: "Document: pressing a paragraph keeps the work open",
  },
  {
    name: "the chosen paragraph's «selected» label disappears",
    file: DOCS,
    from: '{editor && box === index && block.kind !== "rule" && (',
    to: '{false && editor && box === index && block.kind !== "rule" && (',
    expect: "Document: the chosen paragraph gets the same «<name> · selected» label",
  },
  {
    name: "the chosen paragraph's ring turns the old blue",
    file: DOCS,
    from: "bg-button-ink/5 ring-2 ring-button-ink",
    to: "bg-button-ink/5 border-2 border-dashed border-blue-600",
    expect: "Document: the chosen paragraph gets the same «<name> · selected» label",
  },
];

function runGate() {
  try {
    execFileSync(process.execPath, [GATE], { encoding: "utf8", stdio: "pipe", timeout: 60_000 });
    return { green: true, failed: [] };
  } catch (e) {
    const out = String(e.stdout ?? "") + String(e.stderr ?? "");
    return {
      green: false,
      failed: [...out.matchAll(/^ {2}FAIL {2}(.+)$/gm)].map((m) => m[1].trim()),
    };
  }
}

console.log("tool-shell mutations\n");

const originals = new Map(TARGETS.map((f) => [f, readFileSync(f, "utf8")]));
const restoreAll = () => {
  for (const [file, text] of originals) writeFileSync(file, text);
};

let caught = 0;
const missed = [];
try {
  const base = runGate();
  console.log(`baseline: the gate is ${base.green ? "GREEN" : "RED"} on the unmutated tree`);
  if (!base.green) {
    console.log(`\nBASELINE IS RED.\n  ${base.failed.join("\n  ")}`);
    process.exit(1);
  }

  for (const m of MUTANTS) {
    if (!originals.get(m.file).includes(m.from)) {
      missed.push({ ...m, why: `the mutation target no longer exists in ${m.file}` });
      console.log(`  STALE   ${m.name}`);
      continue;
    }
    writeFileSync(m.file, originals.get(m.file).replace(m.from, m.to));
    let result;
    try {
      result = runGate();
    } finally {
      restoreAll();
    }
    if (result.green) {
      missed.push({ ...m, why: "the gate stayed green — nothing here is load-bearing" });
      console.log(`  MISSED  ${m.name}`);
      continue;
    }
    const onTarget = result.failed.filter((f) => f.includes(m.expect));
    if (onTarget.length === 0) {
      missed.push({ ...m, why: `red on "${result.failed.slice(0, 4).join('", "')}" — nothing matching "${m.expect}"` });
      console.log(`  WRONG   ${m.name}\n          -> red on: ${result.failed.slice(0, 3).join(" | ")}`);
      continue;
    }
    caught++;
    console.log(`  CAUGHT  ${m.name}\n          -> ${onTarget[0]}`);
  }
} finally {
  restoreAll();
}

const after = runGate();
console.log(
  after.green
    ? "\nbaseline: the gate is green again on the restored tree"
    : "\nBASELINE IS RED — a mutation was not restored. Check `git status`.",
);
console.log(`\n${caught} of ${MUTANTS.length} mutations caught.`);
if (missed.length > 0 || !after.green) {
  if (missed.length > 0) {
    console.log("\nHOLES:");
    for (const m of missed) console.log(`  - ${m.name}\n    ${m.why}`);
  }
  process.exit(1);
}
console.log("Every clause of the gate is load-bearing.");
