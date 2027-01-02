// EVERY max_tokens IN THE CODEBASE, CLASSIFIED — AND THE ONES WHOSE
// OUTPUT A PERSON READS, PROVEN TO NOTICE WHEN THEY RUN OUT.
//
// THE INVENTORY, taken rather than assumed: 34 call sites pass a
// max_tokens, and the budgets are already graded sensibly — 150 for a
// memory extraction, 300 for a classification, 8,000 for a research
// report, 128,000 for a website. That half of the brief was already
// done by convention. What was missing is that a convention nothing
// enforces drifts, so the grading is asserted here.
//
// WHAT WAS ACTUALLY BROKEN. Anthropic reports whether the model finished
// or ran out of room, in `stop_reason`. Exactly ONE of those 34 sites —
// website-builder.ts — ever read it. The other 33 joined the text blocks
// and shipped the result.
//
// The research synthesiser is the clearest case: it allows 8,000 tokens
// and validated its output with `if (markdown.length < 100)`. A report
// severed mid-sentence at the ceiling is far longer than 100 characters,
// so it passed, was written to a document, and was delivered as a
// finished report with a conclusion that does not exist.
//
// Run: node scripts/tests/token-budgets.test.mjs
import { readFileSync, readdirSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
};
const list = (name, actual) => ok(name, actual.length === 0, actual.slice(0, 8).join("\n        "));

function walk(dir, out = []) {
  // SORTED. readdirSync promises no order, so an offender list built from
  // an unsorted walk comes out in a different sequence on a filesystem
  // that hands the files back differently — and a failure whose lines
  // move between machines is a failure two people cannot compare.
  // scripts/scan-order-dependence.mjs found this file by running it twice
  // with every listing reversed.
  for (const e of [...readdirSync(dir, { withFileTypes: true })].sort()) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}
const SOURCES = walk("src");
const strip = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

// =====================================================================
console.log("== 0. the detector itself works ==");
// ASSERTED FIRST, because everything below only checks that files CALL
// modelText. Hard-coding `truncated: false` inside it left every one of
// those assertions green while the whole layer detected nothing — a
// detector nobody tests is a detector that reports what it is told to.
{
  const truncation = await loadTs("src/lib/verification/truncation.ts");
  const cut = truncation.modelText({ content: [{ type: "text", text: "The analysis shows that" }], stop_reason: "max_tokens" });
  ok("max_tokens is reported as truncated", cut.truncated === true, JSON.stringify(cut));
  const done = truncation.modelText({ content: [{ type: "text", text: "Complete." }], stop_reason: "end_turn" });
  ok("end_turn is not", done.truncated === false, JSON.stringify(done));
  ok("the text survives either way", cut.text === "The analysis shows that" && done.text === "Complete.");
  ok("a missing stop_reason is not a truncation", truncation.modelText({ content: [] }).truncated === false);
  ok("non-text blocks are skipped, not stringified",
    truncation.modelText({ content: [{ type: "tool_use" }, { type: "text", text: "x" }], stop_reason: "end_turn" }).text === "x");

  // THE SECOND DOOR, WHICH NOTHING HERE WAS OPENING.
  //
  // modelTextFrom is the entry point for the PROVIDER layer
  // (lib/ai/providers/complete.ts), which returns { text, stopReason }
  // rather than Anthropic's content blocks — so the agent runner goes
  // through this function and not through modelText. Every assertion
  // above exercised modelText only, which meant `truncated: false` could
  // be hard-coded into modelTextFrom and this whole section stayed green
  // while the agent runner emailed severed reports as finished ones. The
  // mutation suite is what found it.
  //
  // The file's own comment says these are "a second DOOR onto the same
  // rule, not a second rule". That is a claim, and this is the check.
  const fromCut = truncation.modelTextFrom({ text: "The analysis shows that", stopReason: "max_tokens" });
  ok("the provider path reports max_tokens as truncated", fromCut.truncated === true, JSON.stringify(fromCut));
  const fromDone = truncation.modelTextFrom({ text: "Complete.", stopReason: "end_turn" });
  ok("...and end_turn as finished", fromDone.truncated === false, JSON.stringify(fromDone));
  ok("...with the text intact either way",
    fromCut.text === "The analysis shows that" && fromDone.text === "Complete.");
  ok("...and a null stop reason is not a truncation",
    truncation.modelTextFrom({ text: "x", stopReason: null }).truncated === false);

  // ONE RULE, TWO DOORS: the two must agree on every stop reason, or the
  // drift the constant exists to prevent is back — one caller marking a
  // severed report and another delivering it clean.
  const disagreements = ["max_tokens", "end_turn", "stop_sequence", "tool_use", "refusal", null].filter(
    (reason) =>
      truncation.modelText({ content: [{ type: "text", text: "t" }], stop_reason: reason }).truncated !==
      truncation.modelTextFrom({ text: "t", stopReason: reason }).truncated
  );
  ok("the two entry points agree on every stop reason", disagreements.length === 0, disagreements.join(", "));

  ok("and the stop reason they compare against is the one models send",
    truncation.TRUNCATION_STOP_REASON === "max_tokens", String(truncation.TRUNCATION_STOP_REASON));
}

console.log("\n== 1. the inventory is complete and nothing is unclassified ==");
//
// THE CLASSIFICATION, by what the caller does with the answer:
//
//   deliverable — a person reads this text as the output. A cut one must
//                 be marked, so these MUST take their text through
//                 modelText().
//   structured  — the answer is parsed into JSON or a short token. A cut
//                 one fails to parse and is already handled as an error,
//                 so a truncation flag would add nothing.
//   internal    — nothing a user sees: a classification, a memory note,
//                 a security verdict.
const CLASSIFIED = {
  deliverable: [
    "src/app/api/documents/[id]/pdf/route.ts",
    "src/lib/research/research.ts",
    "src/lib/agents/agent-runner.ts",
    // Package 30: an AI box's answer is what the automation sends or
    // saves. Through modelText, and a cut one says so (readAiAnswer).
    "src/lib/automations/runner.ts",
    "src/lib/jobs/handlers/file-ask.ts",
    "src/lib/website-builder.ts",
    // «Τα δικά μου» (2026-10-22): through modelTextFrom, and a cut
    // answer gets truncationNotice appended before it is shown, saved
    // or cited — the same shape file-ask.ts uses above.
    "src/app/api/my-stuff/ask/route.ts",
    // An answer in a private talk (2027-01-01): 2500 tokens, as long as Chat's; a cut one is shown and says that it was cut.
    "src/app/api/chat/private/route.ts",
    // Meetings Κομμάτι 6 (2026-10-29): a question about one meeting,
    // answered through modelTextFrom — the SAME shape as my-stuff/ask
    // just above, truncationNotice appended before the answer is shown
    // or saved to meeting_questions.
    "src/lib/meetings/meeting-ask-call.ts",
    // «/ionexa ask» (agent/discord, 2026-11-07): the member's own question,
    // answered as free text through runCompletion and shown in Discord.
    // Checks AI_TRUNCATED_STOP_REASON itself rather than calling
    // modelTextFrom, and appends the same «cut» notice other deliverables
    // get through that door before the answer is posted.
    "src/lib/discord/ask.ts",
  ],
  structured: [
    // Connect by address (2026-10-26): 600 tokens for one forced tool call
    // whose answer is a tool name, its arguments and a sentence. A cut reply
    // carries no COMPLETE tool_use block, so readPlan gets undefined and the
    // route answers `unusable_plan`: nobody is shown a severed sentence.
    "src/app/api/mcp/[id]/run/route.ts",
    // Pilot's fallback (2026-12-02; 12000 since 2026-12-04, for a paragraph
    // of up to 200 computer steps): one forced tool call. A cut reply
    // carries no complete tool_use block: the route answers `no_answer`,
    // releases the hold, and the screen says nothing was charged.
    "src/lib/pilot/plan-words.ts",
    // The Assistant's team (2026-12-31): its plan is one forced tool call; its
    // agents' notes go to the Main agent, whose answer is asked to be short
    // and holds 3,500 tokens (lib/assistant/team.ts).
    "src/app/api/assistant/team/route.ts",
    // IOWork's screen step (2026-12-03): 1000 tokens for one forced tool
    // call returning one action and a sentence. A cut reply carries no
    // complete tool_use block: the route answers `no_answer`, releases the
    // hold, and the computer ends the task as failed.
    "src/app/api/iowork/device/step/route.ts",
    // IOWork's research step (2026-12-15): 8000 tokens of plain text, the
    // file it saves. A cut answer is still a file, shorter; nothing breaks.
    "src/app/api/iowork/device/research/route.ts",
    // Sheets from words (2026-12-17): 12000 tokens of cells. A cut answer
    // is a tool call that does not parse; readBuild returns null and the
    // route says so — no half-applied sheet.
    "src/app/api/sheets/build/route.ts",
    // IOWork's Excel/CSV maker (2026-12-17): the same 12000-token set_cells
    // call as Sheets, for a file saved on the person's computer.
    "src/app/api/iowork/device/make/route.ts",
    // The Image tool's design (2026-12-19): 16000 tokens of SVG. A cut
    // answer does not parse as one plain picture; plainSvg returns null and
    // nothing is stored or charged.
    "src/lib/images/image-design.ts",
    // Audio (2026-12-19): 16000 tokens of score JSON. A cut answer carries
    // no complete tool_use block; readScore returns null and the route says unusable.
    "src/app/api/audio/compose/route.ts",
    // Learn (2026-12-20): 16000 tokens of lesson JSON; a cut answer has no
    // complete tool_use block, readLesson returns null, unusable.
    "src/app/api/learn/route.ts",
    // Video analysis (2026-12-21): 4000 tokens of describe_video JSON; a cut
    // answer is no complete tool call, readWatch returns null, unusable.
    "src/app/api/editing/watch/route.ts",
    // Memory import (2026-12-22): 4000 tokens of memory_lines JSON; a cut
    // answer is no complete tool call, readImport returns no lines, nothing to save.
    "src/app/api/memory/import/route.ts",
    // A skill (2027-01-01): 2000 tokens of one forced tool call; a cut answer has no
    // whole input, cleanSkill returns null, and the page says it did not work.
    "src/lib/skills/draft.ts",
    // Whether something may be made (2027-01-01): 200 tokens of one forced tool call whose answer is a yes
    // or one word; a cut answer is no whole input, readJudgement returns null, and the work goes on.
    "src/lib/safety/content-check.ts",
    // A receipt (2027-01-01): 500 tokens of one forced tool call of six short fields; a cut answer has no
    // whole input, readReceipt returns null, and the page says that it could not be read.
    "src/lib/finance/receipt-read.ts",
    // A goal's plan changed with a sentence (2027-01-01): 1800 tokens of one forced tool call, a short list of changes by number; a cut
    // answer has no whole input, readChanges finds nothing in it, and the screen says that nothing was understood.
    "src/lib/goals/change.ts",
    // A message for a contact (2027-01-01): 900 tokens of one forced tool call where at most 120 words are asked for; a cut answer has
    // no whole input, readDraft returns null, and the screen says that it did not work.
    "src/lib/sales/write-message.ts",
    // A month of posts, a sentence over it, and other versions of a post (2027-01-02): one forced tool call each; a cut answer has no whole
    // input, its reader finds no row (readMonth, readChange, readVersions), nothing is charged and the screen says that it did not work.
    "src/lib/posts/month-call.ts",
    "src/app/api/posts/month/route.ts",
    "src/app/api/posts/[id]/versions/route.ts",
    // Three pages of a scan (2027-01-01): 7500 tokens of one forced tool call; a cut answer has no whole input, readWritten returns
    // null, nothing is put with the file, and the screen says where it stopped.
    "src/lib/files/scan-read.ts",
    // A look at a made picture (2027-01-01): 120 tokens for a yes, a no and one word; a cut answer has no whole input, and the picture is shown.
    "src/lib/safety/seen.ts",
    // Two small questions of 2027-01-02: which older memory a new one replaced (numbers, forty tokens), and whether somebody is in what is given to others.
    "src/lib/memory/settle.ts",
    "src/lib/ready/second-look.ts",
    // A question on a business card (2027-01-01): 400 tokens where one to three sentences are asked for;
    // a cut answer is shown to its last whole sentence (lib/business/desk.ts, readAnswer).
    "src/lib/business/desk-answer.ts",
    // A business read from a menu (2027-01-01): 8000 tokens of one forced tool call, a price list of
    // two hundred lines; a cut answer has no whole input, cleanProfile is blank, and the page says so.
    "src/lib/business/read.ts",
    // Telegram (2027-01-01): 2500 tokens of prose for a phone, where 120 words are asked for;
    // a cut answer is read as it is, and the next message goes on from it.
    "src/lib/telegram/answer.ts",
    // The API (2027-01-02): 3000 tokens of prose; a cut answer reaches the program with "complete": false.
    "src/lib/api/answer.ts",
    // Whiteboard and Dashboards (2026-12-23): 6000 and 3000 tokens of one
    // forced tool call; a cut answer is no complete call, readPlan or
    // readDashboard returns nothing, and the page says nothing was drawn.
    "src/app/api/whiteboard/route.ts",
    "src/app/api/dashboards/route.ts",
    // Contracts (2026-12-20): 16000 tokens of review JSON; the same — a cut
    // answer is no tool call, readReview returns null, unusable.
    "src/app/api/contracts/review/route.ts",
    // 3D (2026-12-19): 16000 tokens of parts JSON; a cut answer has no
    // complete tool_use block, readModel returns null, unusable.
    "src/app/api/3d/compose/route.ts",
    // Video (2026-12-19): 24000 tokens of storyboard JSON; a cut answer has
    // no complete tool_use block, readStoryboard returns null, unusable.
    "src/app/api/video/compose/route.ts",
    "src/lib/agents/template-fill.ts",
    "src/lib/agents/agent-builder.ts",
    // Package 30: one forced tool call returning a row of at most eight
    // boxes; a cut reply carries no complete tool_use block and is
    // refused as "unusable" by readBuilt / readChanged.
    "src/lib/automations/builder.ts",
    "src/lib/import/map-columns.ts",
    "src/lib/import/paste.ts",
    "src/lib/clarification.ts",
    "src/app/api/create-studio/detect/route.ts",
    // 128 tokens for one forced tool call whose entire answer is an id
    // from a five-item enum plus a boolean. A cut reply carries no
    // COMPLETE tool_use block, so `raw` is {}, destinationById() gets
    // undefined and the route returns `destination: null` — the same
    // no-button outcome as a confident "none". Nobody is shown a severed
    // sentence because nobody is shown a sentence.
    "src/app/api/transitions/detect/route.ts",
    // V5 #21. 8,000 tokens for one forced tool call whose answer is the
    // whole deck (~5,000 at the twenty-slide ceiling). A cut reply is
    // refused BY NAME: generate.ts reads stop_reason and returns
    // "unusable" on max_tokens rather than parsing whatever partial
    // tool_use input survived — a deck missing its last slides would
    // otherwise read as a short deck, which is the severed deliverable
    // this file exists to stop, wearing a structured shape.
    "src/lib/presentations/generate.ts",
    // V5 #22. 3,000 tokens for one forced tool call returning at most five
    // short posts (~1,300 tokens at their ceilings). Same refusal by
    // stop_reason as the deck: a cut set would parse as fewer platforms
    // than were asked for.
    "src/lib/posts/generate.ts",
    // Package 14. One forced tool call per document (or per block, or the
    // whole document rewritten); the ceiling is the caller's, and a cut
    // reply is refused by stop_reason as "unusable" in call(), as the
    // deck is — a document missing its last sections must not read as a
    // short one.
    "src/lib/documents/write-call.ts",
    // Package 28. One forced tool call per batch of a page's pieces; the
    // ceiling grows with the batch (batchMaxTokens). A list cut at
    // max_tokens is refused by stop_reason and asked once more, and if it
    // is cut again its pieces stay as they were — never a page filled
    // from a list that ends early.
    "src/lib/translate/translate-call.ts",
    // Package 26. One forced tool call per step: the plan and a box at
    // PLAN_MAX_TOKENS, the game and a change at GAME_MAX_TOKENS
    // (lib/games/game-plan.ts). A game cut at max_tokens is refused by
    // stop_reason as "unusable" — its last script would never close.
    "src/lib/games/game-call.ts",
    // Rebuild (2026-10-27). The same shape as the game above: one forced
    // tool call per step, the plan and a box at PLAN_MAX_TOKENS, the app
    // and a change at APP_MAX_TOKENS (lib/rebuild/rebuild-plan.ts). An app
    // cut at max_tokens is refused by stop_reason as "unusable" — its last
    // script would never close — and that step charges nothing.
    "src/lib/rebuild/rebuild-call.ts",
    // Apps (2026-10-24). One forced tool call per step: the plan and a
    // box change both at PLAN_MAX_TOKENS (lib/apps/app-plan.ts) — the
    // output is a DEFINITION, not code, so one ceiling fits both. A
    // reply cut at max_tokens is refused by stop_reason as "unusable":
    // a plan missing its last screens would otherwise parse as a
    // smaller, valid app.
    "src/lib/apps/app-call.ts",
    // Coding over a project's files (2027-01-02). One forced tool call whose
    // output is pieces to replace, not whole files: PROJECT_MAX_TOKENS
    // (lib/coding/project.ts). One cut at the ceiling is refused as
    // "unusable", because its last piece would be half a piece.
    "src/lib/coding/change-call.ts",
    // The plan of a big job and the look at its changes (2027-01-02): 4,000 tokens, and a cut answer is used for nothing, because half a review says that the rest is fine.
    "src/lib/coding/job-call.ts",
    // Video and Films (2027-01-03). One forced tool call with every scene, or the
    // ones that change, at WRITER_MAX_TOKENS (lib/footage/words.ts); one cut at the
    // ceiling is "unusable", because scenes would be missing and nothing would say so.
    "src/lib/footage/write.ts",
    // Audio and Avatars (2027-01-04). One forced tool call with every line that will
    // be said, or the ones that change, at the same WRITER_MAX_TOKENS; one cut at the
    // ceiling is "unusable", because the end of what is said would be missing.
    "src/lib/footage/speak.ts",
    // Editing on a timeline (2027-01-05). One forced tool call with the list of the
    // shots, at CUT_MAX_TOKENS (lib/editing/cut-words.ts); one cut at the ceiling is
    // "unusable", because the end of the video would be missing.
    "src/lib/editing/cut-write.ts",
    // Discord server plans (agent/discord, 2026-11-07). The same shape as
    // app-call/game-call above: one forced tool call (set_server)
    // returning the whole plan or one changed box, and a reply cut at
    // PLAN_MAX_TOKENS is refused by stopReason as "unusable" — a plan
    // missing its last boxes would otherwise parse as a smaller, valid
    // one, which is exactly the severed-but-structured shape this file
    // exists to stop.
    "src/lib/discord/planner.ts",
  ],
  internal: [
    "src/lib/chat/memory.ts",
    // The per-operation ceiling TABLE Coding reads (spec.maxTokens).
    // Visible since the population stopped being spelt the SDK's way;
    // it makes no call of its own, and the call that uses it is in
    // routedUnmarked below.
    "src/lib/coding/operations.ts",
    // THROUGH THE ROUTER SINCE 2026-10-15, so it writes `maxTokens`
    // rather than `max_tokens`; 200 tokens for one forced tool call
    // whose answer is one word from a four-item enum. A cut reply
    // carries no complete tool_use block, the parse returns null, and
    // the submission is saved and emailed with no badge — which is the
    // same outcome as "unclear".
    "src/lib/lead-classification.ts",

    "src/lib/website-security-review.ts",
    "src/lib/insights/narrate.ts",
    "src/lib/reflection-agent.ts",
    "src/lib/mission-agents.ts",
    "src/lib/mission-step-runner.ts",
    "src/lib/jobs/handlers/create.ts",
    "src/app/api/chat/route.ts",
    "src/app/api/records/ask/route.ts",
    "src/app/api/text-actions/route.ts",
    // Agent tool executor (2026-11-12): the AI text tools (ai_chat,
    // ai_document, ai_post, ai_translate) and ai_research each call
    // runCompletion with a maxTokens. The output goes back into the
    // agent's context, not to a person — a cut reply is one paragraph
    // shorter in the agent's working memory, and the agent can re-ask.
    "src/lib/agents/agent-tool-executor.ts",
  ],
};

//   routedUnmarked — chooses a ceiling through runCompletion, the answer
//                 reaches a person, and NOTHING reads the stop reason.
//
// THIS LIST IS A FINDING, NOT AN EXEMPTION, and it is written down
// rather than filed under "internal" because filing it there would have
// been a sentence that is not true.
//
// HOW IT STAYED INVISIBLE. The population above was `max_tokens:`, the
// SDK's spelling. A call site that moves onto runCompletion writes
// `maxTokens:` and leaves the population entirely — so these five were
// not failing section 3, they were not being looked at. They were found
// on 2026-10-15 by widening the population for step 1.4, which moves
// twenty-nine more files the same way.
//
// WHAT IS MISSING, concretely: AiResult carries `stopReason`
// (lib/ai/providers/types.ts) and lib/verification/truncation.ts has
// modelTextFrom({ text, stopReason }) for exactly this path. None of
// the five calls it. A reply cut at the ceiling is therefore shown
// whole, with no mark, and reads as a short answer.
//
// The list is held at its size: a sixth cannot be added silently, and
// each entry is checked BOTH ways, so one that gains its stop-reason
// handling must be taken out rather than left here looking handled.
CLASSIFIED.routedUnmarked = [
  "src/app/api/coding/run/route.ts",
  "src/app/api/data-analysis/[id]/analyse/route.ts",
  "src/app/api/data-analysis/[id]/ask/route.ts",
  "src/lib/meetings/meeting-analyse-call.ts",
  "src/lib/websites-greek-spelling-check.ts",
];
{
  const ceiling = 5;
  ok(`the unmarked list has not grown (${CLASSIFIED.routedUnmarked.length} of at most ${ceiling})`,
    CLASSIFIED.routedUnmarked.length <= ceiling,
    "a sixth call site reaching a person with no truncation mark needs a decision, not a line here");
  for (const f of CLASSIFIED.routedUnmarked) {
    const src = strip(readFileSync(f, "utf8"));
    ok(`${f.split("/").pop()}: still a router call site that picks a ceiling`,
      /\brunCompletion\(/.test(src) && /maxTokens\s*:/.test(src), f);
    // BOTH WAYS. An entry that has since started reading the stop
    // reason is a sentence about a problem that is gone, and the next
    // reader believes it.
    ok(`${f.split("/").pop()}: and still does not read the stop reason`,
      !/modelTextFrom\(|stopReason/.test(src),
      `${f} now handles truncation — move it to deliverable and delete this line`);
  }
}

//   passthrough — chooses NO budget of its own. The provider adapters and
//                 the batch client hand on whatever the caller asked for,
//                 so there is nothing here to classify by outcome — and a
//                 hardcoded number in one of them WOULD be a bug: it would
//                 silently cap every caller that routes through it,
//                 including the deliverable ones above, and the cut would
//                 be invisible to modelText because the caller never asked
//                 for that ceiling. Checked below.
CLASSIFIED.passthrough = [
  // 2027-01-01: the caller's own ceiling, with room added for the thinking the
  // next models always do. It chooses nothing of its own.
  "src/lib/ai/next/next-models.ts",
  "src/lib/ai/providers/adapters/anthropic.ts",
  "src/lib/ai/providers/adapters/groq.ts",
  // Same shape as groq.ts (agent/mistral, 2026-11-07): an OpenAI-compatible
  // request body that hands on max_tokens from the caller's AiRequest.
  "src/lib/ai/providers/adapters/mistral.ts",
  "src/lib/ai/batch/batch-client.ts",
  // Both became visible on 2026-10-15 with the population above. The
  // batch builder hands on `spec.outputTokens`, and types.ts only
  // DECLARES the field — neither picks a number.
  "src/lib/ai/batch/agent-batch.ts",
  "src/lib/ai/providers/types.ts",
];
{
  const literal = CLASSIFIED.passthrough.filter((f) => {
    const src = strip(readFileSync(f, "utf8"));
    return /(?:max_tokens|maxTokens)\s*:\s*(\d|[A-Z_]{3,})/.test(src);
  });
  list("a passthrough never chooses a budget of its own", literal);
  // FORWARDS, OR ONLY DECLARES. Three hand the caller's ceiling to a
  // provider (`max_tokens: request.maxTokens`); the batch builder hands
  // on the spec's (`maxTokens: spec.outputTokens`); types.ts declares
  // the field and carries no call at all. All three shapes are
  // "chooses nothing of its own", and spelling the difference out is
  // what keeps a hardcoded number from hiding behind the word
  // passthrough.
  const FORWARDS = /(?:max_tokens|maxTokens)\s*:\s*[a-z][A-Za-z.]*\.?(?:maxTokens|outputTokens)/;
  const DECLARES_ONLY = /maxTokens\s*:\s*number\s*;/;
  // 2027-01-01: the next models think before they answer and count it in the
  // same ceiling, so next-models.ts GROWS the caller's: `answer` is the
  // caller's times the longer tokens, and every ceiling there starts from it.
  const GROWS = /answer = Math\.ceil\(p\.max_tokens \* MORE_TOKENS\)/, FROM_IT = /max_tokens: Math\.min\(MOST_OUTPUT, answer/g;
  const grows = (src) => GROWS.test(src) && (src.match(FROM_IT) ?? []).length === (src.match(/max_tokens: (?!number)/g) ?? []).length;
  ok("a grown ceiling is recognised, and one beside it that is not grown is refused", grows("answer = Math.ceil(p.max_tokens * MORE_TOKENS); max_tokens: Math.min(MOST_OUTPUT, answer)") && !grows("answer = Math.ceil(p.max_tokens * MORE_TOKENS); max_tokens: Math.min(MOST_OUTPUT, answer); max_tokens: room"));
  ok("the forwarding shape is recognised", FORWARDS.test("max_tokens: request.maxTokens"));
  ok("...and the batch builder's", FORWARDS.test("maxTokens: spec.outputTokens"));
  ok("...and a hardcoded ceiling is not forwarding", !FORWARDS.test("max_tokens: 4096"));
  ok("the declaration shape is recognised", DECLARES_ONLY.test("  maxTokens: number;"));
  ok("...and a value is not a declaration", !DECLARES_ONLY.test("maxTokens: 4096,"));
  const forwards = CLASSIFIED.passthrough.filter((f) => {
    const src = strip(readFileSync(f, "utf8"));
    return FORWARDS.test(src) || DECLARES_ONLY.test(src) || grows(src);
  });
  ok(
    `every passthrough forwards the caller's ceiling or only declares it (${forwards.length}/${CLASSIFIED.passthrough.length})`,
    forwards.length === CLASSIFIED.passthrough.length,
    CLASSIFIED.passthrough.filter((f) => !forwards.includes(f)).join(", ")
  );
}

const KNOWN = new Set(Object.values(CLASSIFIED).flat());
// BOTH SPELLINGS, AND THE SECOND ONE IS WHY THIS GATE WAS SHRINKING.
//
// The population used to be `max_tokens:`, the SDK's spelling. A call
// site that moves onto runCompletion writes `maxTokens:` instead and
// drops straight out of it — silently, because "every classified file
// still calls one" is the only check that would notice and it reads as
// a stale ENTRY rather than a lost file. Six files had already left
// this way before anyone looked: the two data-analysis routes, Coding,
// the agents runner, the meetings summary and the Site spelling pass.
// Step 1.4 moves twenty-nine more, so the population is the CHOICE of a
// ceiling, in whichever spelling the caller uses.
const CHOOSES_A_CEILING = /(?:max_tokens|maxTokens)\s*:/;
const withBudget = SOURCES.filter((f) => CHOOSES_A_CEILING.test(strip(readFileSync(f, "utf8"))));
ok(`call sites were actually found (${withBudget.length})`, withBudget.length >= 20, String(withBudget.length));
list("every max_tokens call site is classified", withBudget.filter((f) => !KNOWN.has(f)));
list("and no classified file has stopped calling one", [...KNOWN].filter((f) => !withBudget.includes(f)));

// =====================================================================
console.log("\n== 2. the budgets are graded, not uniform ==");
{
  const values = new Map();
  for (const f of withBudget) {
    for (const m of strip(readFileSync(f, "utf8")).matchAll(/([A-Z_]*MAX_[A-Z_]*TOKENS)\s*=\s*([\d_]+)/g)) {
      values.set(`${f}:${m[1]}`, Number(m[2].replace(/_/g, "")));
    }
  }
  const all = [...values.values()];
  ok(`named budgets were found (${all.length})`, all.length >= 10, String(all.length));
  // A single number reused everywhere is the failure this half of the
  // brief is about: a chat reply and a research report do not need the
  // same room, and giving them the same is how one gets cut and the
  // other wastes.
  ok(`they span a real range (${Math.min(...all)} to ${Math.max(...all)})`, Math.max(...all) / Math.min(...all) >= 20);
  const memory = [...values].find(([k]) => k.includes("chat/memory"));
  const synthesis = [...values].find(([k]) => k.includes("SYNTHESIS"));
  ok("a memory note gets less room than a research report",
    Boolean(memory && synthesis) && memory[1] < synthesis[1], JSON.stringify({ memory, synthesis }));
}

// =====================================================================
console.log("\n== 3. a deliverable cannot be shipped severed ==");
// THE PART THAT GETS SKIPPED, and the reason this file exists.
for (const file of CLASSIFIED.deliverable) {
  const src = strip(readFileSync(file, "utf8"));
  // ONE RULE, AND IT IS CHECKED PER KIND OF CALL — which matters now
  // that a file can make both kinds. `modelText(` reads an SDK
  // response, `modelTextFrom(` reads a runCompletion outcome
  // (lib/verification/truncation.ts says why there are two), and a file
  // may also compare the stop reason itself.
  //
  // A SINGLE FILE-WIDE FLAG WAS NOT ENOUGH, and the mutation suite is
  // what said so: lib/research/research.ts makes three calls, two
  // routed and one still on the SDK, and while the SDK one kept
  // `modelText(` the whole file read as compliant — the synthesis could
  // write `truncated: false` by hand and nothing went red. Each kind of
  // call now has to show its own door.
  const makesSdkCall = /\bmessages\s*\.\s*(create|stream)\s*\(/.test(src);
  const makesRoutedCall = /\brunCompletion\s*\(/.test(src);
  ok(`${file.split("/").pop()} makes a model call this check can see`, makesSdkCall || makesRoutedCall, file);
  if (makesSdkCall) {
    ok(`${file.split("/").pop()} reads the stop reason of its SDK call`,
      /\bmodelText\(/.test(src) || /stop_reason/.test(src), file);
  }
  if (makesRoutedCall) {
    ok(`${file.split("/").pop()} reads the stop reason of its routed call`,
      /\bmodelTextFrom\(/.test(src) || /AI_TRUNCATED_STOP_REASON/.test(src), file);
    // EVERY ROUTED ANSWER, NOT THE FIRST ONE THAT HAPPENS TO PASS — and
    // this line is here because the mutation suite went MISSED on
    // 2026-10-16, the day lib/research/research.ts gained a SECOND
    // routed call that reads text.
    //
    // The check above asks whether the FILE contains a door. With one
    // routed answer that is the same question; with two it is not. The
    // synthesis could go back to `{ text: outcome.text, truncated:
    // false }` and the per-question call's door kept the file
    // compliant — a report severed at its 8,000-token ceiling would
    // have been written into a document as finished, which is the exact
    // defect section 3 exists for. The comment four lines up already
    // said "each kind of call now has to show its own door"; it was
    // true per KIND and not per CALL.
    //
    // So: take the doors out of the source, and no read of a routed
    // outcome's text may survive. It ranges over the calls because it
    // ranges over the BINDINGS — `const x = await runCompletion(` — so
    // a third call added tomorrow is covered by the same line.
    const bindings = [...src.matchAll(/const\s+(\w+)\s*=\s*await\s+runCompletion\s*\(/g)].map((m) => m[1]);
    // THE COUNT IS THE CALL SITES, THE TEST IS THE NAMES. Printing
    // `names.length` would have said "1 call" for a file that makes
    // three, because all three bind `outcome` — a number that reads as
    // coverage and is not.
    const names = [...new Set(bindings)];
    const withoutDoors = src.replace(/modelTextFrom\s*\(\s*\{[^}]*\}\s*\)/g, "«door»");
    const barefaced = names.filter((name) => new RegExp(`\\b${name}\\.text\\b`).test(withoutDoors));
    ok(`${file.split("/").pop()}: every routed answer goes through the door (${bindings.length} call site(s))`,
      barefaced.length === 0,
      barefaced.map((n) => `${n}.text is read outside modelTextFrom`).join(", "));
  }
  // AND DOES NOT ALSO HAND-ROLL THE EXTRACTION. A file that calls
  // modelText for one response and joins the blocks itself for another
  // has a hole exactly the size of the second call.
  // ANY PARAMETER NAME, AND ACROSS THE PARENTHESES INSIDE THE PREDICATE.
  // Two versions of this missed. The first was pinned to `block`, so an
  // extraction written with `b` walked past. The second used `[^)]*`,
  // which stops at the FIRST `)` — and `filter((b): b is X => ...)` puts
  // one immediately after the parameter, so the character class ended
  // before reaching the thing it was looking for. An extraction is one
  // statement, so the bound is the semicolon.
  const handRolled = /\.filter\([^;]{0,200}?\btype === "text"/.test(src);
  ok(`${file.split("/").pop()} has no hand-rolled extraction left`, !handRolled || /stop_reason/.test(src), file);
}

// =====================================================================
console.log("\n== 4. the notice reaches the reader, in their language ==");
{
  const truncation = await loadTs("src/lib/verification/truncation.ts");
  const LOCALES = [...readdirSync("messages")].sort().filter((f) => f.endsWith(".json")).map((f) => f.replace(".json", ""));
  ok(`locales found (${LOCALES.length})`, LOCALES.length >= 9);
  for (const loc of LOCALES) {
    const notice = truncation.truncationNotice(loc);
    ok(`${loc}: has its own notice`, notice !== truncation.truncationNotice("en") || loc === "en", notice);
  }
  // An unknown locale falls back rather than throwing or returning empty.
  ok("an unknown locale falls back to English", truncation.truncationNotice("xx") === truncation.truncationNotice("en"));
  // EVERY LOCALE, NOT ANY. This concatenated en + el and matched the
  // pair, so rewriting the English one to "Output complete." still passed
  // on the Greek. A notice that lies in one language lies to everyone who
  // reads that language.
  const UNFINISHED = {
    en: /not finished/i, el: /δεν είναι ολοκληρωμένο/, de: /nicht vollständig/,
    es: /no está terminada/, fr: /n’est pas terminée/, it: /non è completo/,
    pt: /não está concluída/, ar: /غير مكتمل/, ja: /未完成/, zh: /尚未完成/,
  };
  for (const [loc, re] of Object.entries(UNFINISHED)) {
    ok(`${loc}: the notice says the output is unfinished`, re.test(truncation.truncationNotice(loc)), truncation.truncationNotice(loc));
  }
}

// =====================================================================
console.log("\n== 5. it is in the path, on every deliverable ==");
{
  const research = readFileSync("src/lib/research/run-research.ts", "utf8");
  ok("research appends the notice", /truncationNotice\(language\)/.test(research));
  // ON WHAT CONDITION. Replacing `synthesis.truncated` with `false` left
  // the notice in the file, the variable in the file, and this gate
  // green — while nothing could ever append it.
  ok("...gated on the synthesis's own truncation flag",
    /const reportMarkdown = synthesis\.truncated/.test(research));
  ok("...and logged when it fires", /stage: "truncation"/.test(research));
  ok("...to the markdown that is actually rendered", /reportMarkdown/.test(research));
  const agent = readFileSync("src/lib/agents/execute-agent.ts", "utf8");
  ok("an agent result carries it too", /truncationNotice\(agentConfig\.language\)/.test(agent));
  ok("...on the output that is delivered, not a copy", /outcome\.truncated/.test(agent));
  const fileAsk = readFileSync("src/lib/jobs/handlers/file-ask.ts", "utf8");
  ok("file-ask marks a cut answer", /hitTokenCeiling/.test(fileAsk));
  ok("...from a flag its three call paths all set", (fileAsk.match(/hitTokenCeiling/g) ?? []).length >= 3, fileAsk.match(/hitTokenCeiling/g)?.length);
}

console.log(`\n${pass} passed, ${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
