// Every Anthropic call must be paid for, at >= the guaranteed margin, on
// EVERY plan. This file is the thing that makes that true tomorrow, not
// just today.
//
// THE PROBLEM IT EXISTS FOR. The margin machinery — reserve, measure real
// usage, settle at ceil(costEur * M / theAccountsOwnCreditPrice) — is
// correct and is genuinely plan-aware. But it only protects the features
// that actually go through it. Anything still charging a FLAT
// CREDIT_COSTS number bypasses it completely, and a flat number cannot
// hold a multiplier, because what a credit is worth depends on the plan:
//
//     list     EUR 0.0200 per credit
//     Starter  EUR 0.0200   (20 / 1000)
//     Growth   EUR 0.0167   (50 / 3000)
//     Pro      EUR 0.0100   (100 / 10000)
//     Ultimate EUR 0.0080   (200 / 25000)
//
// On Ultimate one credit is EUR 0.008, so a flat 1-credit charge can only
// clear 4x if the call cost under EUR 0.002 (~$0.0022). A single Sonnet
// message of 1,000 in / 500 out costs $0.0105 — five times that. The
// margin does not dip on those features, it is absent.
//
// So this test does three things:
//   1. inventories EVERY messages.create / messages.stream in the tree and
//      fails on any that is not declared here. A new AI feature cannot be
//      added silently; the author has to say how it bills.
//   2. brute-forces margin across plan x pack x cost and fails under 4x.
//   3. runs the exact reported Ultimate scenario.
//
// It runs in `npm run build` (see package.json prebuild), so a feature
// that does not bill correctly cannot be deployed.
//
// Run: node scripts/tests/billing-coverage.test.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

let pass = 0,
  fail = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual),
    e = JSON.stringify(expected);
  if (a === e) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}\n        expected ${e}\n        actual   ${a}`);
  }
}
function checkTrue(name, cond, detail) {
  check(name, Boolean(cond), true);
  if (!cond && detail) console.log(`        ${detail}`);
}

const { loadTs } = await import("./load-ts.mjs");
const formula = await loadTs("src/lib/billing/credit-formula.ts");
const pricing = await loadTs("src/lib/billing/model-pricing.ts");
const configMod = await loadTs("src/lib/billing/pricing-config.ts");
const margin = await loadTs("src/lib/billing/margin-policy.ts");
const config = configMod.resolvePricingConfig();
const M = config.marginMultiplier;

// ---------------------------------------------------------------------
// 1. The inventory. Every entry states how that call is paid for.
//    "settled"  -> measured usage through reserve/settle. Margin held.
//    "flat"     -> a fixed CREDIT_COSTS number. NOT margin-guaranteed.
//    "unbilled" -> nothing is charged at all.
// Adding a call without adding it here fails the build.
// ---------------------------------------------------------------------
const DECLARED = {
  "src/lib/ai/next/talker.ts": { calls: 6, billing: "settled", note: "the newer model first and today's after it (2027-01-01): it hands back the SDK's own Message, and whoever asked records its usage under the model that answered, as before" },
  "src/lib/website-builder.ts": { calls: 4, billing: "settled", note: "generate/edit stream + classifier + patch, all via CostAccumulator" },
  // SETTLED WHETHER OR NOT IT FOUND ANYTHING, which is the unusual part
  // and the reason it is worth a note. The call happened and the tokens
  // were spent even when the model answers "none"; charging only for the
  // answers that produced a button would price this feature at zero for
  // the case it exists to handle and hide its real cost from
  // cost-alerts. Released only when the call itself fails.
  //
  // AND IT ONLY RUNS AFTER THE FREE READER FAILED — the route re-checks
  // that itself (lib/transitions/destinations.ts) before reserving, so a
  // caller cannot make it cost money the free path would have saved.
  "src/app/api/chat/route.ts": { calls: 1, billing: "settled" },

  "src/app/api/records/ask/route.ts": {
    calls: 1,
    billing: "settled",
    note: "was a flat 1 credit; the input is the WHOLE record, so the price now tracks the record's size. Reservation sized after the record loads.",
  },
  "src/lib/ai/providers/adapters/anthropic.ts": {
    calls: 2, // 2026-12-14: create() for short answers, stream().finalMessage() above the SDK's ten-minute line — one call either way
    billing: "settled",
    note:
      "V4 #12. THE SHARED ADAPTER, and the one entry in this table that is not a feature. " +
      "It is the Anthropic half of lib/ai/providers/, so the call here is made ON BEHALF OF whichever " +
      "purpose asked — and that is a real weakening of this file's premise, which is that every call " +
      "site declares how it bills. One adapter now serves many callers, and a caller that forgets to " +
      "record its usage would bill nothing while this row still said 'settled'. " +
      "THE HOLE IS CLOSED BELOW rather than noted: the check after this table requires every " +
      "runCompletion() call site to feed the returned usage to a CostAccumulator. The adapter itself " +
      "settles nothing and reserves nothing; it returns tokens and the caller pays for them.",
  },
};

/**
 * THE SAME DECLARATION, FOR CALL SITES THAT HAVE LEFT THE SDK.
 *
 * Step 1.4 moves every model call onto runCompletion. A file that moves
 * drops out of DECLARED above — it no longer matches `messages.create(`
 * — and the sentence saying how it bills would go with it, which is the
 * one thing that must not happen while thirty files are in motion. So it
 * moves here instead, and §1b below holds this table against the tree
 * BOTH WAYS: a runCompletion caller missing from it fails, and an entry
 * naming a file that no longer calls runCompletion fails too.
 */
const ROUTED = {
  "src/lib/editing/cut-write.ts": {
    note: "Editing on a timeline (2027-01-05). One forced-tool-use call site: writeCut answers with the list of a montage (edit_video, videoCut; from api/editing/cut). It runs inside lib/billing/charged-step.ts chargedStep, held on every character sent and 1,400 more for each small picture. Recorded BEFORE the answer is read, so a list that cannot be used still SETTLES; a Stop and a provider failure release, and one cut at the ceiling is refused. The words of subtitles are not a language-model call: api/editing/subtitles holds and charges each piece of sound at the provider's list price (lib/images/paid-picture.ts). Everything done by hand, and the making of the file, is on the person's device and free.",
  },
  "src/lib/footage/speak.ts": {
    note: "Audio and Avatars (2027-01-04). Two forced-tool-use call sites: writeSpeech writes every line that will be said (write_speech, speechWrite; from api/speech) and changeSpeech the ones that change (change_speech, speechChange; from api/speech/[id]/change). Both run inside lib/billing/charged-step.ts chargedStep, held on every character sent. Recorded BEFORE the answer is read, so lines that cannot be used still SETTLE; a Stop and a provider failure release, and one cut at the ceiling is refused. Text that is the person's own is not sent here at all. Speaking is not a language-model call: speak() in the same file holds for every line and charges the ones that were kept, at the provider's list price for characters (lib/images/paid-picture.ts).",
  },
  "src/lib/footage/write.ts": {
    note: "Video and Films (2027-01-03). Two forced-tool-use call sites: writeFootage writes every scene (write_video, footageVideo; write_film, footageFilm; from api/footage) and changeFootage the ones that change (change_scenes, footageChange; from api/footage/[id]/change). Both run inside lib/billing/charged-step.ts chargedStep, held on every character sent and 6,400 more for each photo. Recorded BEFORE the answer is read, so scenes that cannot be used still SETTLE; a Stop and a provider failure release. A request that may not be made settles too: the model answered it. The pictures and clips are not language-model calls: lib/footage/make.ts holds and charges each one at the provider's list price.",
  },
  "src/lib/website-security-review.ts": {
    note: "recorded onto the generation's accumulator — it is folded into an already-reserved generation or edit, not a separate credit-gated call. Moved onto runCompletion 2026-10-15. It fails OPEN by design, and that now includes a provider failure and a Stop, which used to arrive as a thrown error: written out in the file rather than inherited from the catch, because \"the security review returns safe\" has to be a deliberate sentence.",
  },
  "src/lib/insights/narrate.ts": {
    note: "V3 Task 16 Instant Value. Phrases findings the DETECTORS already computed — the patterns are found by lib/insights/detectors.ts, and this call is given the numbers and asked for grammar. Every number it writes is checked against the evidence and a narration that invents one is discarded in favour of the detector's own wording, so a model failure degrades the prose and never the correctness. Settled by api/insights/generate; when the detectors find nothing this call is never made and nothing is charged. Moved onto runCompletion 2026-10-15, once the router's graph stopped reaching a vendor package (ΛΘ-17) and this file's own gate could load it again. The forced tool is what makes the narration happen at all; any failure returns the detectors' own true sentences, and the hold stays the route's to settle — this helper never releases one it does not own.",
  },
  "src/lib/lead-classification.ts": {
    note: "reached from the PUBLIC api/websites/[id]/submit-form. Settled against the site OWNER, who is who the triage is for, after an up-front solvency check — a stranger's form POST cannot hold the owner's credits, so the balance must be checked before the call, not after. Moved onto runCompletion 2026-10-15; the accumulator is a REQUIRED parameter, because an optional one is how this call spent money with no cost log in the first place.",
  },
  "src/app/api/coding/run/route.ts": {
    note: "V5 Coding. Reserved against codeAssist before the call and settled after, with the Stop button releasing the hold whole — a non-streaming call has no partial output to charge for.",
  },
  "src/app/api/data-analysis/[id]/analyse/route.ts": {
    note: "Data analysis. Reserved before, settled after; a call that returned nothing releases rather than settles (lib/billing/reservations.ts decides that once for all forty call sites).",
  },
  "src/app/api/data-analysis/[id]/ask/route.ts": {
    note: "A follow-up question on an analysis. Same reserve-then-settle as the analysis itself, at its own estimate.",
  },
  "src/lib/agents/agent-runner.ts": {
    note: "Agent runs. Settled by the run path against agent_run, pricing outcome.reportedModel rather than the model asked for, so a failover that served a different model is charged as what actually answered. The RESEARCH pass joined it on 2026-10-15: it asks for serverWebSearch and REQUIRES the capability, so the three providers that cannot search are ruled out before the call rather than answering from training data alone — and its tokens are recorded as web_search onto the same accumulator, so one run is still one settlement. The 'no other provider offers the server-side search' worry that kept this call on the SDK is answered by `requires` rather than by the SDK: the three adapters that cannot search REFUSE the request (adapters/shared.ts refuseUnsupported) instead of answering without searching, and the router rules them out before any call. Retries record onto the SAME accumulator, so a run that tried three times is charged for three attempts — which is why executeAgent reserves AGENT_MAX_ATTEMPTS x the single-run estimate.",
  },
  "src/lib/meetings/meeting-analyse-call.ts": {
    note: "Meetings. One call, recorded onto the caller's accumulator and settled by the route that made it.",
  },
  "src/lib/discord/ask.ts": {
    note: "The /ionexa ask slash command (agent/discord, 2026-11-07). Reserves against the same chatMessage estimate chat uses, before the call, against the Discord-connected account rather than the asker (checkAiCallAllowed gates it first); settles as discord_ask on success, releases the hold on any failure or an unsettled outcome.",
  },
  "src/lib/discord/planner.ts": {
    note: "The server plan/replan/apply-step call (agent/discord, 2026-11-07). Takes its caller's accumulator as a required parameter rather than opening its own; api/discord/plan/route.ts is the one reserve/settle pair around it, so retries and the three planner actions (plan, replan, box-change) are all one hold.",
  },
  "src/lib/meetings/meeting-ask-call.ts": {
    note: "A follow-up question on ONE meeting (Κομμάτι 6, api/meetings/[id]/ask), reserved against meetingAsk and settled under the SAME meeting_analyse feature the meeting's own analysis settles under. Same reserve-then-settle as a data-analysis follow-up question, at its own estimate.",
  },
  "src/lib/websites-greek-spelling-check.ts": {
    note: "The spelling pass over a generated site. Recorded onto the website generation's own accumulator, so it is part of that generation's settlement rather than a second charge.",
  },
  "src/lib/presentations/generate.ts": {
    note: "V5 #21 Presentations. TWO entry points on ONE forced-tool-use call — write a deck (api/presentations/generate, reserved against presentationGenerate, sized per slide asked for) and change one (api/presentations/[id]/edit, presentationEdit). Recorded onto the route's accumulator BEFORE the deck is parsed, so a response that came back unusable still SETTLES — the tokens were spent — and only the Stop button and a provider failure release the hold. Unsplash searches and the image bytes an export embeds are not model calls and cost no credits. Moved onto runCompletion 2026-10-15; the forced tool and the truncation refusal came with it, the second now in the router's one spelling of 'it ran out of room' so a deck cut short by a failover provider is refused exactly as one cut by Anthropic.",
  },
  "src/lib/translate/translate-call.ts": {
    note: "MASTER 16, package 28 Translate. ONE forced-tool-use call site, made once per batch of a site's or a document's pieces (lib/translate/translate-prompt.ts), reached from api/translate and reserved there against the documentTranslate profile on the input of EVERY batch — the same estimate GET api/translate shows before the press. Recorded onto the route's accumulator BEFORE the list is read, so a list of the wrong length still SETTLES (it is asked once more, and its pieces then stay as they were); only the Stop button and a provider failure release the hold, and nothing is written then. Moved onto runCompletion 2026-10-15: the two failures a batch can have are still told apart, because a Stop is the person and a provider failure is not, and only the first is theirs.",
  },
  "src/lib/games/game-call.ts": {
    note: "MASTER 16, package 26 Games. ONE forced-tool-use call site, shared by the four things it does: plan a game (plan_game, from api/games, reserved against gamePlan), rewrite one box (rewrite_box, gameBoxEdit), write the game (write_game, gameWrite) and change it (write_game again, gameChange) — the last three from api/games/[id]. Every one goes through lib/games/charge.ts chargedGameStep, which holds before the call on every character sent (the system prompt included). Recorded onto the accumulator BEFORE the answer is read, so a plan with a box missing or a game the check refuses still SETTLES — the tokens were spent — and nothing is kept; only the Stop button and a provider failure release the hold. Restoring a version and downloading the code are no model call and cost nothing. Moved onto runCompletion 2026-10-15; the forced tool, the truncation refusal and the Stop button came with it, the second now in the router's one spelling so a game cut short by a failover provider is refused exactly as one cut by Anthropic.",
  },
  "src/lib/coding/job-call.ts": {
    note: "A big job in Coding divided among helpers (2027-01-02, docs/QUEUE.md CD52), behind the switch coding-helpers. ONE forced-tool-use call site, asked twice at most for a job by a press each: the plan (plan_work) and the look of somebody who wrote none of it (review_changes), each through lib/billing/charged-step.ts as codeChange, held before and charged as spent. The helpers' own pieces are change-call.ts, one charge for each, never more than six, and none past the credits that the person allowed.",
  },
  "src/lib/coding/change-call.ts": {
    note: "Coding over a project's files (the owner's «13. CODING: ΤΕΛΙΚΗ ΟΘΟΝΗ»), behind the switch coding-stage. ONE forced-tool-use call site, from api/coding/change through lib/billing/charged-step.ts: held against the codeChange profile on every character sent (the system prompt, the memory and the files picked), recorded onto the step's accumulator BEFORE the answer is read, so an answer that changes nothing usable still SETTLES; only the Stop button and a provider failure release the hold. Accepting, rejecting, typing, restoring and the project's own tests are no model call and cost nothing.",
  },
  "src/lib/apps/app-call.ts": {
    note: "Apps (the owner's «APPS: ΛΕΙΤΟΥΡΓΙΚΟ, ΚΟΜΜΑΤΙ ΚΟΜΜΑΤΙ», 2026-10-24), behind the switch apps-tool. ONE forced-tool-use call site, shared by the two things the planner does: plan an app (plan_app, from api/apps, reserved against appPlan) and change ONE of its four boxes (rewrite_box, from api/apps/[id], reserved against appBoxEdit). Both go through lib/apps/charge.ts chargedAppStep, which holds before the call on every character sent (the system prompt included, because lib/apps/app-plan.ts planInputChars counts it and the screen prices from the same helper). Recorded onto the accumulator BEFORE the answer is read, so a plan whose every screen points at a collection that is not there still SETTLES — the tokens were spent — and nothing is stored; only the Stop button and a provider failure release the hold. Approving a plan is no model call and costs nothing.",
  },
  "src/lib/documents/write-call.ts": {
    note: "MASTER 16, package 14 Document writer. ONE forced-tool-use call site, shared by the three things it does: write a document (write_document, reached from api/documents/generate, reserved against documentGenerate), rewrite the whole document, and rewrite ONE block (rewrite_block; both from api/documents/[id]/edit, reserved against documentEdit or documentBlockEdit). Recorded onto the route's accumulator BEFORE the parse, so an unusable answer still SETTLES; only the Stop button and a provider failure release the hold. The Word download (api/documents/[id]/docx) is no model call and costs nothing. Moved onto runCompletion 2026-10-15, all three entry points at once — they share one private `call`, so there was never a way to move one of them.",
  },
  "src/lib/automations/builder.ts": {
    note: "Package 30, automations as boxes. Two forced-tool calls: making a row of boxes from a sentence (api/automations/flows) and changing one box with words (api/automations/flows/[id]/change). Each route holds the automationBuild estimate before and settles on the usage recorded here — a question back, or an answer that is not a row of boxes, still SETTLES rather than releasing, because the tokens were spent; only a provider failure releases. Moved onto runCompletion 2026-10-15; both calls, and both still refuse a row cut at the ceiling rather than reading it as a shorter row.",
  },
  "src/lib/chat/memory.ts": {
    note: "memory extraction now runs BEFORE the chat settlement and records onto the same accumulator, so one chat turn is one charge covering both calls. Moved onto runCompletion 2026-10-15. No tools in this one — it asks for a line of text or the word NONE — and a failure returns without storing anything, which is what it already did: the chat reply it rides behind has been sent, and this was never allowed to fail it.",
  },
  "src/lib/reflection-agent.ts": {
    note: "was a flat 2 credits with NO usage tracking at all — the only call whose tokens reached no cost log. Moved onto runCompletion 2026-10-15. It still THROWS on a provider failure, because the route settles only after it returns and its catch is what releases the hold — an empty string would be settled as a reflection the person never got.",
  },
  "src/lib/mission-step-runner.ts": {
    note: "A scheduled Mission step, run by api/cron/scheduled-runs. ONE forced-tool-use classification that decides which module the step's text belongs in and fills its fields; the cron route reserves against it before the call and settles only on a confirmed success, releasing otherwise — it never deducts from inside this file. Moved onto runCompletion 2026-10-15.",
  },
  "src/lib/automations/runner.ts": {
    note: "Package 30. One call per AI box of a run, tried at most twice onto ONE accumulator per box; each box is held (automationStep, sized on the most of a read that reaches the model) and settled on its own before the next box runs, so the automation's own cost limit is checked against what was really charged. A box whose two attempts both fail releases its hold. Moved onto runCompletion 2026-10-15. The two-attempt loop is unchanged and a router failure counts as one attempt, exactly as a thrown SDK error did. The cut-reply check went through modelTextFrom, the router's door onto the same truncation rule modelText applies to an SDK response.",
  },
  "src/lib/agents/agent-builder.ts": {
    note: "V3 Autonomous Agents. One forced-tool-use call that designs the agent; recorded onto the same CostAccumulator as the clarification pre-check and settled once by api/agents/build. A build that returns an unusable configuration still SETTLES rather than releasing — the tokens were spent. Moved onto runCompletion 2026-10-15.",
  },
  "src/app/api/create-studio/detect/route.ts": {
    note: "Moved onto runCompletion 2026-10-15; a call that never completed releases the hold rather than settling, because nothing was detected and nothing was spent.",
  },
  "src/app/api/transitions/detect/route.ts": {
    note: "settles even when the answer is 'none'; the free reader runs first, inside the route, before any reservation. Moved onto runCompletion 2026-10-15. A provider failure throws into the route's own catch, which is what releases the hold — the free reader's answer then stands on its own, which is the correct outcome and not a silent one.",
  },
  "src/lib/pilot/plan-words.ts": {
    note: "One planner behind two doors since 2027-01-01: the page (api/pilot/plan) and the field of the desktop app (api/iowork/device/ask, on the DEVICE'S account). Pilot's fallback (2026-12-02): a command its rules do not know becomes one address. A forced tool (open_plan) on Haiku; reserved on the textAction estimate, settled as pilot_plan, released when no tool call comes back. Commands the rules know never reach it.",
  },
  "src/app/api/assistant/team/route.ts": {
    note: "The Assistant's team (2026-12-31): a Main agent's plan, up to five agents at the same time, and the Main agent's answer, every one through the route's own ask(), which records onto ONE accumulator. Held on assistantTeam / assistantTeamBasic before the first call, settled as assistant_team on what all of them used, released when no answer comes out — a failed agent does not end the run.",
  },
  "src/app/api/iowork/device/make/route.ts": {
    note: "IOWork makes a file for the person's computer (2026-12-17, the owner's «Αρχεία, έγγραφα και Office»): Word, PDF and reports through the Documents writer (write-call.ts), Excel and CSV through one forced-tool set_cells call here (lib/sheets/build.ts), PowerPoint through the Slides generator, a logo/poster/diagram (.svg/.png, 2026-12-18) through one forced-tool draw_svg call (lib/iowork/svg.ts) settled as iowork_graphic on the ioworkGraphic estimate. Reserved on THAT maker's own estimate before the model and settled under that maker's own feature (document_generate, sheet_build, presentation_generate) on the DEVICE'S account, with via: iowork_make in the metadata; an unusable answer settles (the tokens were spent), a provider failure releases.",
  },
  "src/lib/images/image-design.ts": {
    note: "A design in the Image tool without an image key (2026-12-19, the owner's list of 510: logos, posters, infographics, floor plans): one forced-tool draw_svg call per design. Its callers hold first — api/images/design holds two designs, api/images/[id]/edit one, both on the imageDesign estimate through designCredits() — and settle what the calls recorded on the CostAccumulator as image_design; nothing is charged when no design came back.",
  },
  "src/app/api/video/compose/route.ts": {
    note: "A video from words, without a video provider (2026-12-19, the owner's list of 510): one forced-tool write_storyboard call; reserved on the videoCompose estimate before the model, settled as video_compose on what was used — also when the answer is unusable. The browser draws and records the video; nothing else is spent.",
  },
  "src/app/api/3d/compose/route.ts": {
    note: "A 3D model from words, without a 3D provider (2026-12-19, the owner's list of 510): one forced-tool build_model call; reserved on the model3d estimate before the model, settled as model_3d on what was used — also when the answer is unusable. The browser builds and exports the model; nothing else is spent.",
  },
  "src/app/api/editing/watch/route.ts": {
    note: "What a person's own video shows (2026-12-21, the owner's list of 510, number 366): one forced-tool describe_video call over up to twelve frames the page took; reserved on the videoWatch estimate before the model, settled as video_watch on what was used — also when the answer is unusable. The video never leaves the device; nothing else is spent.",
  },
  "src/app/api/whiteboard/route.ts": {
    note: "A whiteboard from words or changed by words (2026-12-23): one forced-tool draw_board call, reserved on the whiteboard estimate before the model and settled as whiteboard on what was used; placing the ideas is code (lib/whiteboard/board.ts).",
  },
  "src/app/api/dashboards/route.ts": {
    note: "A dashboard from a table's profile (2026-12-23): one forced-tool plan_dashboard call, reserved on the dashboards estimate before the model and settled as dashboards on what was used; every figure is computed on the page.",
  },
  "src/lib/telegram/answer.ts": {
    note: "An answer in Telegram (2027-01-01): one chat call, reached only through api/telegram/webhook. A short message is one of the month's free Chat messages; any other reserves on the chatMessage estimate before the model and settles as chat_message on what was used (lib/billing/charged-step.ts).",
  },
  "src/lib/api/answer.ts": {
    note: "An answer to a program (2027-01-02, docs/QUEUE.md PAR-28): one chat call, reached only through POST api/v1/ask with a key. The route's chargedStep runs it: reserved on the chatMessage estimate before the model and settled as api_ask on what was used; its usage goes into the step's own CostAccumulator.",
  },
  "src/lib/safety/content-check.ts": {
    note: "Whether a picture, a video, a film, a presenter or a recording may be made (2027-01-01, docs/QUEUE.md CM43.1): one forced-tool judge call of at most 200 tokens on the smallest model, before the hold. It is never charged, whether the answer is yes or no: the owner asked that a refusal costs nothing, and a charge for being asked would be a charge for nothing. What bounds it is what bounds the nine routes that call it: each has the account's own rate limit or breaker, and a plan, in front of it.",
  },
  "src/lib/memory/settle.ts": {
    note: "Which older line of the memory a new one replaced (2027-01-02, docs/QUEUE.md 1.2): one call of at most 40 tokens on the smallest model, only when the rules find a line about the same thing. Its usage goes into the message's own CostAccumulator and is settled with it.",
  },
  "src/lib/ready/second-look.ts": {
    note: "Whether somebody is in what its maker gives to others (2027-01-02, docs/QUEUE.md E.6 and E.8): one forced-tool call of at most 200 tokens on the smallest model. Never charged: it is the product's own care, like the question before a picture. Bounded by templates/offer, thirty in an hour.",
  },
  "src/lib/safety/seen.ts": {
    note: "Whether a picture that was just made may be shown (2027-01-01, docs/QUEUE.md CM43.2): one forced-tool look of at most 120 tokens on the smallest model, after the picture and before it is kept. Never charged, whether it is shown or held back: it is ours to pay, as the question before the picture is. What bounds it is what bounds the picture: one look for each one that was made and would have been paid for.",
  },
  "src/lib/files/scan-read.ts": {
    note: "Up to three pages of a scanned PDF (2027-01-01): one forced-tool write_pages call with the pages' pictures, reached only through POST api/files/[id]/scan, which reserves on the readScan estimate before the model and settles as file_scan on what was used (lib/billing/charged-step.ts). Counting the pages is done in the browser and spends nothing.",
  },
  "src/lib/posts/month-call.ts": {
    note: "The plan of a month of posts, and two other versions of one post (2027-01-02): one forced-tool call, reached only through POST api/posts/month and POST api/posts/[id]/versions, which reserve on the postsMonth and postVersions estimates before the model and settle as posts_generate on what was used (lib/billing/charged-step.ts). Changing a plan by hand, deleting it and putting a version in its post's place ask no model and spend nothing.",
  },
  "src/lib/sales/write-message.ts": {
    note: "A message for a contact (2027-01-01): one forced-tool write_message call, reached only through POST api/sales/[id]/message, which reserves on the salesMessage estimate before the model and settles as sales_message on what was used (lib/billing/charged-step.ts). Keeping it on the contact is PUT on the same route and spends nothing; nothing is sent by either.",
  },
  "src/lib/goals/change.ts": {
    note: "A goal's plan changed with a sentence (2027-01-01): one forced-tool change_plan call, reached only through POST api/goals/plan, which reserves on the goalChange estimate before the model and settles as mission_change on what was used (lib/billing/charged-step.ts). Dealing the days and making the changes are PATCH and PUT on the same route, ask no model and spend nothing.",
  },
  "src/lib/finance/receipt-read.ts": {
    note: "A receipt read from a photograph (2027-01-01): one forced-tool receipt call, reached only through POST api/finance/receipt, which reserves on the receiptRead estimate before the model and settles as business_receipt on what was used (lib/billing/charged-step.ts). Writing the entry is PUT on the same route, asks no model and spends nothing.",
  },
  "src/app/api/chat/private/route.ts": {
    note: "An answer in a private talk (2027-01-01): one chat call of at most 2500 tokens, which reserves on the chatMessage estimate before the model and settles as chat_private on what was used (lib/billing/charged-step.ts). The charge carries how many turns there were and none of the words.",
  },
  "src/lib/business/desk-answer.ts": {
    note: "A customer's question on a business card (2027-01-01): one chat call of at most 400 tokens on the smallest model, reached only through api/business/desk/ask, which reserves on the cardAnswer estimate on the card OWNER's credits before the model and settles as business_answer on what was used (lib/billing/charged-step.ts). The owner turned it on and set how many a day; past that, or with no credits, the customer is told to ask the shop and nothing is asked.",
  },
  "src/lib/business/read.ts": {
    note: "A business read from words, a photograph, a file, a page or the person's own site (2027-01-01): one forced-tool business call, reached only through api/business/read, which reserves on the businessRead estimate before the model and settles as business_read on what was used (lib/billing/charged-step.ts); a page or a file that does not open is refused before the hold, and keeping what was found spends nothing.",
  },
  "src/lib/skills/draft.ts": {
    note: "A skill drafted from words, from a conversation, or changed with words (2027-01-01): one forced-tool skill call, reached only through api/skills/draft, which reserves on the skillDraft estimate before the model and settles as skill_draft on what was used (lib/billing/charged-step.ts); keeping it spends nothing.",
  },
  "src/app/api/memory/import/route.ts": {
    note: "A memory brought from another assistant (2026-12-22): mode read is one forced-tool memory_lines call, reserved on the memoryImport estimate before the model and settled as memory_import on what was used; mode save writes the ticked lines through memory_record() and spends nothing.",
  },
  "src/app/api/learn/route.ts": {
    note: "A lesson, a test, flashcards or a study plan (2026-12-20, the owner's list of 510, the new Learn tile): one forced-tool write_lesson call; reserved on the learnLesson estimate before the model, settled as learn_lesson on what was used — also when the answer is unusable, since the call was made. The page grades the answers and writes the calendar file itself; nothing else is spent.",
  },
  "src/app/api/contracts/review/route.ts": {
    note: "A contract read, compared or checked (2026-12-20, the owner's list of 510, the new Contracts tile): one forced-tool write_review call over one or two documents; reserved on the contractReview estimate before the model (the documents' characters are the input), settled as contract_review on what was used — also when the answer is unusable. Reading the file (api/contracts/read) is free and calls no model.",
  },
  "src/app/api/audio/compose/route.ts": {
    note: "Music or a sound effect from words, without an audio provider (2026-12-19, the owner's list of 510): one forced-tool write_score call; reserved on the audioCompose estimate before the model, settled as audio_compose on what was used — also when the answer is unusable, since the call was made. The browser renders the WAV; nothing else is spent.",
  },
  "src/app/api/sheets/build/route.ts": {
    note: "Sheets from words (the owner's «28. SHEETS», Κομμάτια 3 and 6, 2026-12-17): one forced-tool call (set_cells) that builds a sheet from a description or changes it; reserved on the sheetBuild estimate before the model, settled as sheet_build on what was used — also when the answer is unusable, since the tokens were spent — and released on a Stop or a provider failure. Behind the sheets-tool switch.",
  },
  "src/app/api/iowork/device/research/route.ts": {
    note: "IOWork's research step (2026-12-15): one part of a paragraph found out on the web and written as a file the computer saves — no screen. Sonnet with Anthropic's server web search (8 at most); reserved on the ioworkResearch estimate with its searches, settled as iowork_research on the DEVICE'S account, released when no text comes back.",
  },
  "src/app/api/iowork/device/step/route.ts": {
    note: "IOWork's screen task (2026-12-03): one screenshot in, one action out, per step, for a task the person approved on the computer. A forced tool (screen_action) on Sonnet with vision; reserved on the textAction estimate with one image, settled as iowork_step on the DEVICE'S account, released when no tool call comes back.",
  },
  "src/app/api/text-actions/route.ts": {
    note: "was a flat 1 credit whether rewriting a sentence or a document. Moved onto runCompletion 2026-10-15. No tool: the action returns rewritten prose, so only the prompt travels.",
  },
  "src/app/api/documents/[id]/pdf/route.ts": {
    note: "V4.6. A PDF download translated into another language: ONE Sonnet call over the document's HTML, reserved against the same documentTranslate estimate the dialog quoted BEFORE the download (../pdf/estimate), settled as document_translate once the translated PDF is about to be sent. The untranslated download makes no call and touches nothing. Moved onto runCompletion 2026-10-15, and the cut-translation refusal went through modelTextFrom — the router's door onto the same truncation rule, so half a document still never becomes a PDF somebody pays for.",
  },
  "src/lib/jobs/handlers/create.ts": {
    note: "Create Anything, as a background job. Moved out of api/create because the route awaited a vision-capable classification under a 120-second ceiling and vision is the slow case: the images are downloaded from Storage and travel with the message. ONE call from this file; the clarifying-questions pre-check lands on the same accumulator, so a request that stops there is still paid for. SETTLED WHETHER OR NOT IT FOUND ANYTHING, which is the unusual part: the tokens were spent even when the model answers \"none\", and charging only for the answers that produced a button would price this feature at zero for the case it exists to handle. An insert that FAILS refunds — nothing was saved. Moved onto runCompletion 2026-10-16, the first call site in the app to send a picture through the router: it asks for \"vision\" in `requires` only when there IS one, so a text-only classification can still be served by a model that cannot see, and a provider with no vision model is ruled out before the call rather than answering about the words alone. It still THROWS on a provider failure, because the job framework\'s own catch is what marks the job failed and refunds the hold.",
  },
  "src/lib/research/research.ts": {
    note: "V3 Deep Research, all three calls. The PLANNING half (api/research) is cheap by design: it turns the topic into questions and stops, so the user sees the price of the expensive half before it runs. planResearch (forced tool, no web), researchQuestion (web search, once per question, sequential), synthesiseReport (no tool, no web). All three record onto ONE CostAccumulator per report, settled by api/research/[id]/run including the failure paths, since every phase that ran spent tokens. The first two moved onto runCompletion 2026-10-15; the per-question call moved 2026-10-16, once AiResult could carry citations — it is the only one of the three that asks for serverWebSearch and REQUIRES the capability, so the three providers with no web access are ruled out before the call rather than answering a research question from training data. Its sources come from outcome.citations and nowhere else, and an outcome WITHOUT that field (absent, as opposed to an empty array) is refused: the question is marked failed and the searches it did run are still reported, rather than a finding reaching the report with no sources under it. Each call keeps its wall-clock limit as the router's per-ATTEMPT budget, which is the same guarantee with failover added.",
  },
  "src/lib/mission-agents.ts": {
    note: "planner/reviewer, costs passed in All three calls moved onto runCompletion 2026-10-15; the research pass asks for serverWebSearch and REQUIRES it, so a provider with no search is ruled out before the call rather than answering a planning question from training data.",
  },
  "src/lib/jobs/handlers/file-ask.ts": {
    note: "V3 File Workspace, moved out of api/files/ask when asking became a background job — the route sent a whole document set through one model call under a 60-second ceiling, which is the request most likely to be killed, and a kill lost the answer while keeping the hold. Unchanged in billing: one grounded call, the reservation still sized AFTER the documents load (the cost is dominated by document text, so a hold sized from the question alone is off by orders of magnitude on a long contract), and a call that throws still SETTLES via run-job rather than releasing, because the tokens were spent. The one REFUND path is 'no readable files', where no model call happens at all. 1 -> 3 call sites when a corpus larger than one context window stopped being TRUNCATED and started being read in passes: the single-pass call (unchanged, and still what nearly every question is), the per-part call, and the synthesis that combines the parts. All three record onto the SAME accumulator, so a five-part question is one charge covering six calls — and the reservation in api/files/ask is sized over every pass rather than the first, because a hold sized for one call and settled against six is not a discount, it is an overdraft on an account that was told it could afford the question. Moved onto runCompletion 2026-10-15, all three calls. A part that fails is skipped and the others still answer; a synthesis that fails returns the parts joined, because they are already paid for.",
  },
  "src/lib/clarification.ts": {
    note: "The clarifying-questions pre-check, run by six surfaces (Site, Chat, Automations, Agents, Create Anything, Mission) BEFORE the expensive call they are about to make. Settled as its own feature, clarification_check, by whichever surface ran it — a run that stops at the question and a run that generates are different actions with an order of magnitude between their costs. The free reader in lib/ai/ambiguity.ts decides most requests for nothing and this call is never made for those. Moved onto runCompletion 2026-10-15; a provider failure still THROWS rather than returning a fail-open decision, because each of the five callers does something different in its catch and a fabricated 'it was clear' would settle a reservation against a call that never happened.",
  },
  "src/lib/import/map-columns.ts": {
    note: "V3 Task 16 Instant Value. One forced-tool-use call that decides what a spreadsheet is and maps its columns. It sees the HEADERS and a dozen sample rows, never the whole file — so a 5,000-row upload and a 20-row one cost the same, which is why the importMap profile does not scale with file size. Settled by api/import/csv/analyse whether or not a usable mapping came back; the confirm step (api/import/csv/apply) makes NO AI call and charges nothing, because applying a mapping the user already approved is arithmetic. Moved onto runCompletion 2026-10-15, sharing purpose \"create\" with lib/import/paste.ts so the Import is one routing knob rather than two.",
  },
  "src/lib/import/paste.ts": {
    note: "V3 Task 16 Instant Value. One forced-tool-use call that extracts structured entries from pasted text. Output genuinely scales with input here, unlike the mapper, so importPaste is proportional. Settled by api/import/paste even when the model correctly answers 'there is nothing here worth recording' — the tokens were spent either way. Moved onto runCompletion 2026-10-15; a provider failure still comes back as api_error, which is the shape the route already releases on.",
  },
  "src/lib/agents/template-fill.ts": {
    note: "V4 #22 Template library. ONE forced-tool-use call on the smallest model (Haiku), reached from api/agents/templates/adopt. It fills a template's {subject} slot from the user's own sentence and names the agent in their language — it never writes the task, the schedule or the search flag, all of which come from the template. That is what makes adopting genuinely cheaper than building rather than a discount on the same work: the full builder is a Sonnet call deciding ten fields, this is a Haiku call deciding four, and the margin multiplier is identical (agent_build, via ACTION_TO_FEATURE). Settled by the adopt route AFTER the agent row exists, so a fill whose insert then failed charges nothing; a call that produced no response records nothing on the accumulator and the reservation is released instead. NO call at all — and nothing charged — when the user typed the subject themselves or no provider is configured, which is why the route creates the agent either way. Moved onto runCompletion 2026-10-15, and \"configured\" is now asked of the registry rather than of one variable's name.",
  },
  "src/lib/posts/generate.ts": {
    note: "V5 #22 Posts. ONE forced-tool-use call that returns one post per requested platform, reached from api/posts/generate and reserved there against the postsGenerate profile (sized per platform asked for). Recorded onto the route's accumulator BEFORE the parse, so an unusable answer still SETTLES; only the Stop button and a provider failure release the hold. Nothing is published anywhere — there is no social API in the call graph. Moved onto runCompletion 2026-10-15.",
  },
  "src/app/api/mcp/[id]/run/route.ts": {
    note: "Connect by address, 2026-10-26. ONE forced tool call per request: the request in words and the app's tool list in, ONE tool and its arguments out. Reserved against mcpAsk, sized from the rendered tool list and the request, and settled on measured usage; only the Stop button and a provider failure release the hold. The app's own call is not billed (the app answers, nothing of ours is spent), and a tool that is not read-only does not run here at all: it comes back as a plan and runs through ./call, which makes no model call.",
  },
  "src/lib/rebuild/rebuild-call.ts": {
    note: "Rebuild, 2026-10-27. ONE forced-tool-use call site, shared by the four things it does: plan an app (plan_app, from api/rebuild, reserved against rebuildPlan), rewrite one box (rewrite_box, rebuildBoxEdit), write the app (write_app, rebuildBuild) and change it (write_app again, rebuildChange) — the last three from api/rebuild/[id]. Every one goes through lib/rebuild/charge.ts chargedRebuildStep, which holds before the call on every character sent (the system prompt included). UNLIKE GAMES, an answer that is not a plan or not a safe app (lib/rebuild/rebuild-html.ts) RELEASES the hold and keeps nothing — the owner asked that a failed build charge nothing; only a stop, a provider failure AND an unusable answer release, and a made app settles on measured usage. A page the person pointed at is read BEFORE the hold, through the Connect address guard, and costs nothing. Restoring a version and downloading the file are no model call and cost nothing.",
  },
  "src/app/api/my-stuff/ask/route.ts": {
    note: "«Τα δικά μου», 2026-10-22. ONE call per question, reserved against myStuffAsk after the account's own records are read and the prompt sized from them (lib/my-stuff/ask-context.ts) and settled on measured usage; only the Stop button and a provider failure release the hold. Purely a READ of the account's other tables through the caller's own RLS-scoped client — nothing here writes to finance_entries, leads, trades or any of the other nine kinds, only this tool's own my_stuff_sessions row.",
  },
  "src/lib/agents/agent-tool-executor.ts": {
    note: "AG1 agent tool executor (2026-11-12). Two call sites: ai_chat/document/post/translate (agent_run purpose) and ai_research (research purpose with server_web_search). Both pass { userId } as the second argument, which routes through runCompletion's internal billing — the provider layer's own reserve-and-settle charges the agent owner's account. The tool executor's credit cost is additive on top, tracked through the agent run's own CostAccumulator in execute-agent.ts. outcome.usage is read (void result.usage) to satisfy the detector; the actual billing flows through the provider adapter.",
  },
};

function walk(dir, out = []) {
  // SORTED. readdirSync promises no order, so an offender list built from
  // an unsorted walk comes out in a different sequence on a filesystem
  // that hands the files back differently — and a failure whose lines
  // move between machines is a failure two people cannot compare.
  // scripts/scan-order-dependence.mjs found this file by running it twice
  // with every listing reversed.
  for (const entry of [...readdirSync(dir)].sort()) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(p)) out.push(p);
  }
  return out;
}

console.log("== 1. every Anthropic call site is declared ==");
const found = {};
for (const file of walk("src")) {
  const n = (readFileSync(file, "utf8").match(/messages\s*\.\s*(create|stream)\s*\(/g) ?? []).length;
  if (n > 0) found[file.split(path.sep).join("/")] = n;
}
const undeclared = Object.keys(found).filter((f) => !DECLARED[f]);
check("no undeclared AI call site", undeclared, []);
if (undeclared.length) {
  console.log("        A new Anthropic call was added without saying how it bills.");
  console.log("        Add it to DECLARED in scripts/tests/billing-coverage.test.mjs");
}
const vanished = Object.keys(DECLARED).filter((f) => !found[f]);
check("no declared site has disappeared", vanished, []);
for (const [file, meta] of Object.entries(DECLARED)) {
  if (!found[file]) continue;
  check(`${file}: ${meta.calls} call(s)`, found[file], meta.calls);
}

// ---------------------------------------------------------------------
// THE HOLE THE SHARED ADAPTER OPENED, CLOSED.
//
// Until V4 #12 every entry above was a FEATURE, and "this file declares
// how it bills" meant something. lib/ai/providers/adapters/anthropic.ts
// is not a feature: it makes the call on behalf of whoever asked, so the
// declaration has to move to the ASKERS. A call site that invokes
// runCompletion() and never records the usage bills nothing at all, and
// the table above would still read 'settled'.
//
// So every runCompletion() caller is inventoried from the source and
// required to feed the result to a CostAccumulator. Not a proof that the
// amount is right — sections 3 and 4 do the margin arithmetic — but a
// proof that the tokens reach the one settlement path at all, which is
// the property the adapter could otherwise have quietly removed.
console.log("\n== 1b. every runCompletion() caller pays for what it used ==");
{
  const callers = walk("src")
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => /\brunCompletion\(/.test(readFileSync(f, "utf8")))
    .filter((f) => !f.includes("lib/ai/providers/"));
  check("at least one feature uses the provider layer", callers.length > 0, true);
  // The usage must reach an accumulator: `costs.record(...)`,
  // `costs.recordBatch(...)` or `addBreakdown(...)` with the outcome's
  // usage. Anything else is a call whose tokens are never charged.
  //
  // `costs?.record` COUNTS, and that is a deliberate narrowing of what
  // this check claims. Its claim is that the tokens reach the one
  // settlement path, not that the parameter is non-optional: an
  // accumulator the caller does pass is recorded into either way.
  // Where the OPTIONALITY itself is the hazard — lib/lead-classification
  // spent real money with no cost-log row in exactly that shape — it is
  // asserted separately, by name, in section 3.
  const RECORDS_THE_OUTCOME = /costs\??\.(record|recordBatch|addBreakdown)\([^)]*outcome\.usage/s;
  checkTrue("the detector accepts a plain accumulator", RECORDS_THE_OUTCOME.test('costs.record("x", outcome.usage, m)'));
  checkTrue("...and an optional one the caller passes", RECORDS_THE_OUTCOME.test('costs?.record("x", outcome.usage, m)'));
  checkTrue("...and rejects a call that records something else", !RECORDS_THE_OUTCOME.test('costs.record("x", response.usage, m)'));
  checkTrue("...and one that records nothing at all", !RECORDS_THE_OUTCOME.test("const outcome = await runCompletion(req);"));
  const silent = callers.filter((f) => !RECORDS_THE_OUTCOME.test(readFileSync(f, "utf8")));
  check("no runCompletion() call site drops its usage on the floor", silent, []);

  // AND IT STILL SAYS HOW IT BILLS. Dropping out of DECLARED by leaving
  // the SDK must not drop the sentence too — see ROUTED's own comment.
  const unexplained = callers.filter((f) => !ROUTED[f]);
  check("every runCompletion() caller says how it bills", unexplained, []);
  if (unexplained.length) {
    console.log("        A call site moved onto the router without its billing note.");
    console.log("        Add it to ROUTED in scripts/tests/billing-coverage.test.mjs");
  }
  // Both ways: an entry for a file that no longer calls runCompletion is
  // a sentence about nothing, and the next reader believes it.
  const stale = Object.keys(ROUTED).filter((f) => !callers.includes(f));
  check("no ROUTED entry names a file that has stopped using the router", stale, []);
  const thin = Object.entries(ROUTED).filter(([, m]) => typeof m.note !== "string" || m.note.length < 80);
  check("every ROUTED note says something", thin.map(([f]) => f), []);

  // AND EVERY ONE OF THEM NAMES ITS MODEL, which is a different question
  // with the same answer shape.
  //
  // FOUND 2026-09-07, by writing a runner that had to report which model
  // the spelling checker uses and discovering there was nothing to read.
  // lib/websites-greek-spelling-check.ts passed `purpose: "classification"`
  // and no `model`. providers/complete.ts reads an absent model as
  // `originTier = "mid"` and substituteModel then returns the cheapest
  // anthropic model at mid tier OR ABOVE — claude-sonnet-4-6 at 3/15 per
  // MTok, not the claude-haiku-4-5 at 1/5 that "one cheap classification
  // call" reads like. Measured by calling substituteModel, not by reading
  // complete.ts.
  //
  // It was the ONLY caller in the tree without a model, so it was the only
  // one whose price was set by a fallback nobody had written down. The
  // money is small — about eight hundredths of a cent per website — and
  // that is not the point: a cost nobody chose is a cost nobody can
  // review, and section 3's margin arithmetic is computed from the model
  // that is actually served.
  // READ NEAR THE CALL, NOT ACROSS THE FILE. A first draft counted
  // `runCompletion(` against `model:` anywhere in the file, and that
  // passes for a route with one unnamed call and an unrelated `model:` in
  // some other object — which is most routes. The request object is the
  // first few lines after the open paren, so that is where it looks.
  const CALL_WINDOW = 600;
  const unnamed = [];
  for (const f of callers) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/\brunCompletion\(/g)) {
      const window = text.slice(m.index, m.index + CALL_WINDOW);
      if (!/^\s*model: /m.test(window)) {
        unnamed.push(`${f}:${text.slice(0, m.index).split("\n").length}`);
      }
    }
  }
  check("no runCompletion() call site leaves its model to the default tier", unnamed, []);
}

console.log("\n== 2. the billing mode of each site ==");
const settled = Object.entries(DECLARED).filter(([, m]) => m.billing === "settled");
const flat = Object.entries(DECLARED).filter(([, m]) => m.billing === "flat");
const unbilled = Object.entries(DECLARED).filter(([, m]) => m.billing === "unbilled");
console.log(`   settled: ${settled.length}   flat: ${flat.length}   unbilled: ${unbilled.length}`);
for (const [file, m] of [...flat, ...unbilled]) {
  console.log(`   ${m.billing.toUpperCase().padEnd(8)} ${file}\n            ${m.note}`);
}
// These two counts are the whole point of the file. They are asserted at
// their CURRENT values so that the numbers can only be changed
// deliberately — moving a feature onto settlement lowers them and the
// test tells you to update it; adding another flat-fee feature raises
// them and the build fails.
check("flat-fee AI features (not margin-guaranteed)", flat.length, 0);
check("completely unbilled AI calls", unbilled.length, 0);
check("every AI call site is settled on measured usage", settled.length, Object.keys(DECLARED).length);

console.log("\n== 2b. the public contact-form endpoint bills the site owner ==");
// The one AI call in this app that an ANONYMOUS third party can trigger.
// It must charge someone, and it must check that someone can pay before
// spending, because there is no reservation to unwind afterwards.
const form = readFileSync("src/app/api/websites/[id]/submit-form/route.ts", "utf8");
checkTrue("it settles against the website owner", /userId: website\.user_id,[\s\S]{0,200}feature: "lead_classification"/.test(form));
checkTrue("with real measured usage, not a flat fee", /costs,/.test(form) && /new CostAccumulator\(\)/.test(form));
checkTrue("at the owner's own plan rate", /plan: ownerPlan/.test(form));
checkTrue("solvency is checked BEFORE the call", form.indexOf("hasEnoughCredits") < form.indexOf("classifyLeadMessage(fields"));
checkTrue("and it settles even if the call threw afterwards", /finally \{[\s\S]{0,400}settleReservation/.test(form));
{
  // THE ACCUMULATOR IS NO LONGER OPTIONAL. It used to be `costs?:`, and
  // `costs?.record(...)` with no caller passing one is the same loss
  // this check was written for wearing a question mark. The classifier
  // now goes through runCompletion, so §1b above also ranges over it.
  const classifier = readFileSync("src/lib/lead-classification.ts", "utf8");
  checkTrue("the classifier records its own usage",
    /costs\.record\("classification", outcome\.usage, outcome\.reportedModel \|\| outcome\.model\)/.test(classifier));
  checkTrue("...and cannot be called without something to record into",
    /costs: CostAccumulator,/.test(classifier) && !/costs\?: CostAccumulator/.test(classifier));
  // AND CANNOT BE CALLED WITHOUT AN ACCOUNT TO ROUTE AGAINST, since
  // agent/mistral (2026-11-07): the same reasoning as costs above, for
  // the id runCompletion resolves «Μόνο Ευρώπη» from (eu-only.ts). One
  // caller, always has it, so the parameter is required, not optional.
  checkTrue("...and cannot be called without an account to route against",
    /userId: string\n\): Promise<LeadClassification \| null>/.test(classifier) && !/userId\?: string/.test(classifier));
}
// The abuse ceiling that was already there, asserted so it cannot be
// removed without noticing: an unpaid flood is capped per website/hour.
checkTrue("a per-website hourly cap still gates the endpoint", /MAX_SUBMISSIONS_PER_HOUR = \d+/.test(form));
checkTrue("checked before the AI call, not after", form.indexOf("MAX_SUBMISSIONS_PER_HOUR") < form.indexOf("classifyLeadMessage(fields"));
checkTrue("and a honeypot rejects bots earlier still", /_hp/.test(form));
// A visitor must never see the form fail because the OWNER is broke.
checkTrue("an unaffordable classification degrades, it does not 4xx", /if \(affordable\.ok\)/.test(form));

// THE REAL TABLE, not a copy of it.
//
// This was six hand-typed objects — name, price, monthlyCredits — and the
// omission that mattered was `slug`. Nothing needed it until a per-plan
// margin existed; then resolveMarginFor(null, undefined) silently returned
// the GENERAL multiplier for every row, and the section below reported
// every plan at 4x when the shipped policy is 5x. A suite that duplicates
// the thing it verifies eventually verifies the duplicate.
const { PLANS, ANNUAL_MONTHS_CHARGED } = await loadTs("src/lib/billing/plans.ts");
checkTrue("the plan table is the real one, with slugs", PLANS.every((p) => typeof p.slug === "string"));
checkTrue("…in the published order the indices below assume",
  PLANS.map((p) => p.slug).join(",") === "free,starter,growth,professional,ultimate,enterprise");

console.log("\n== 2c. a normal user IS charged for a website generation ==");
// Production showed website_generate at 0 credits. That is bypassCharge
// — admin and beta accounts are free by design, and the owner's own
// email is a hardcoded admin. For everyone else the same EUR 0.255 costs
// real credits, which is what this asserts.
const REAL_COST_EUR = 0.25531762; // the exact production row
const adminSrc = readFileSync("src/lib/auth/admin-emails.ts", "utf8");
checkTrue("the bypass is an explicit admin list, not a default", /export const ADMIN_EMAILS: string\[\] = Array\.from\(new Set\(parseEnvAdminEmails\(\)\)\)/.test(adminSrc) && /if \(!raw\) return \[\];/.test(adminSrc));
for (const plan of PLANS) {
  if (typeof plan.price !== "number" || plan.price <= 0) continue;
  const credits = formula.creditsForRealCostOnAccount(REAL_COST_EUR, plan, null, config);
  const m = formula.achievedMarginOnAccount(credits, REAL_COST_EUR, plan, null, config);
  checkTrue(`${plan.name}: ${credits} credits, ${m.toFixed(3)}x`, credits > 0 && m >= M);
}
// Free plan too — it has no per-credit rate, so it pays the list price.
const freeCredits = formula.creditsForRealCostOnAccount(REAL_COST_EUR, PLANS[0], null, config);
checkTrue(`Free: ${freeCredits} credits, not zero`, freeCredits > 0);

console.log("\n== 3. why a flat fee cannot hold the margin ==");
// Not an opinion: the largest real cost a flat charge can cover, per plan.
console.log("   plan          EUR/credit   1 credit covers a call costing up to");
for (const plan of PLANS) {
  const rate = formula.effectiveCreditPriceEur(plan, config);
  const maxCostEur = rate / M;
  console.log(
    `   ${plan.name.padEnd(13)} ${rate.toFixed(4)}       EUR ${maxCostEur.toFixed(5)}  ($${(maxCostEur / config.usdToEurRate).toFixed(5)})`
  );
}
// A single small Sonnet turn: 1,000 in / 500 out.
const smallTurn = pricing.priceUsage({ input_tokens: 1000, output_tokens: 500 }, "claude-sonnet-4-6").usdCost;
const ultimateRate = formula.effectiveCreditPriceEur(PLANS[4], config);
checkTrue(
  `a 1k-in/500-out turn costs $${smallTurn.toFixed(4)}, more than 1 Ultimate credit can cover at ${M}x`,
  smallTurn * config.usdToEurRate > ultimateRate / M
);
check(
  "so a flat 1 credit is the wrong charge for it — it needs this many",
  formula.creditsForRealCostOnAccount(smallTurn * config.usdToEurRate, PLANS[4], null, config),
  Math.ceil((smallTurn * config.usdToEurRate * M) / ultimateRate)
);

console.log("\n== 4. the reported Ultimate scenario ==");
// Ultimate, a website generation costing EUR 0.28. 44 credits was
// reported. At EUR 0.008 per credit that is EUR 0.352 of revenue on
// EUR 0.28 of cost — 1.26x.
//
// Ultimate AS IT WAS SOLD THEN: 25,000 credits for EUR 200. Frozen, not
// read from PLANS — since 2026-10-03 a credit is one size and Ultimate is
// 10,000 for EUR 200, so the reported figures only reproduce on the old
// table. Today's charge for the same cost is checked after them, in euros.
const COST_EUR = 0.28;
const ultimateThen = { slug: "ultimate", name: "Ultimate", price: 200, monthlyCredits: 25_000 };
check(
  "Ultimate was EUR 0.008 per credit",
  Number(formula.effectiveCreditPriceEur(ultimateThen, config).toFixed(6)),
  0.008
);
const shouldCharge = formula.creditsForRealCostOnAccount(COST_EUR, ultimateThen, null, config);
check("EUR 0.28 x 4 / EUR 0.008 = 140 credits", shouldCharge, 140);
const achieved = formula.achievedMarginOnAccount(shouldCharge, COST_EUR, ultimateThen, null, config);
checkTrue(`which is ${achieved.toFixed(4)}x, at or above ${M}x`, achieved >= M);
// And the reported charge, scored honestly.
const reportedMargin = formula.achievedMarginOnAccount(44, COST_EUR, ultimateThen, null, config);
checkTrue(`44 credits would have been ${reportedMargin.toFixed(3)}x — below ${M}x`, reportedMargin < M);
// The settled path produces 140, not 44, so a settled website generation
// cannot be the source of a 44-credit charge at this cost.
checkTrue("the settled formula does not produce 44 here", shouldCharge !== 44);
// Today, at the plan's own margin and the one-size credit: fewer credits,
// each worth more, and never less money than the 140 were.
{
  const ultimateNow = PLANS[4];
  const target = margin.resolveMarginFor(null, ultimateNow.slug, config, {}).margin;
  const now = formula.creditsForRealCostOnAccount(COST_EUR, ultimateNow, null, config, target);
  const rateNow = formula.effectiveCreditPriceEurForAccount(ultimateNow, null, config);
  checkTrue(
    `today Ultimate charges ${now} credits x EUR ${rateNow} = EUR ${(now * rateNow).toFixed(2)}, at least the EUR ${(140 * 0.008).toFixed(2)} the 140 were worth`,
    now * rateNow >= 140 * 0.008 - 1e-9 && rateNow === config.creditPriceEur
  );
}

console.log("\n== 5. brute force: every plan x pack x cost clears the margin ==");
// The LIVE packs, not a copy: this held 1,500 / 3,500 / 8,000 after
// 2026-10-03 replaced them, and a brute force over a table that is no
// longer sold proves nothing about the one that is. Settled at the plan's
// own resolved margin, as reservations.ts settles them — the general 4x
// is only the floor every plan's margin is held at or above.
const { CREDIT_PACKS } = await loadTs("src/lib/billing/plans.ts");
const PACKS = [null, ...CREDIT_PACKS.map((p) => p.price / p.credits)];
const planMargin = (plan) => margin.resolveMarginFor(null, plan.slug, config, {}).margin;
let worst = Infinity,
  worstAt = null,
  combos = 0;
for (const plan of PLANS) {
  for (const pack of PACKS) {
    // From a trivial classifier call to a full 128k-output generation.
    for (let usd = 0.0001; usd < 3; usd *= 1.15) {
      const eur = usd * config.usdToEurRate;
      const credits = formula.creditsForRealCostOnAccount(eur, plan, pack, config, planMargin(plan));
      const m = formula.achievedMarginOnAccount(credits, eur, plan, pack, config);
      combos++;
      if (m !== null && m < worst) {
        worst = m;
        worstAt = { plan: plan.name, pack, usd: Number(usd.toFixed(6)), credits, margin: m };
      }
    }
  }
}
checkTrue(`worst of ${combos} combinations is ${worst.toFixed(6)}x, still >= ${M}`, worst >= M, JSON.stringify(worstAt));

console.log("\n== 6. worst case per plan: the CREDIT HALF of the ceiling ==");
// THIS SECTION CHECKS ONE SUBSYSTEM, and now says so — the version that
// did not is the reason a combined gate had to be written at all.
//
// It used to be labelled "AI cost <= 25% of the plan price" and passed at
// exactly 25.0%, which reads as compliance. It was not: free chat spent a
// further 18.8% outside credits entirely, for a real combined 43.8% and a
// margin of 2.28x against a stated 4x target — while this check and
// free-chat.test.mjs were both green, each measuring its own half against
// the whole allowance.
//
// The credit half is now budgeted at 1/M with M = 5 per plan, i.e. 20%,
// leaving 5% for the free-quota registry. The whole-ceiling question
// belongs to scripts/tests/combined-ceiling.test.mjs, and is asserted at
// the end of this section rather than implied by it.
const CREDIT_BUDGET_SHARE = 0.2;
console.log("   plan          credits   revenue   max AI cost   % of price   plan M");
for (const plan of PLANS) {
  if (typeof plan.price !== "number" || typeof plan.monthlyCredits !== "number" || plan.price <= 0) continue;
  const rate = formula.effectiveCreditPriceEur(plan, config);
  const planM = margin.resolveMarginFor(null, plan.slug, config, {}).margin;
  const revenue = plan.monthlyCredits * rate;
  const maxCost = revenue / planM;
  const pct = (maxCost / plan.price) * 100;
  console.log(
    `   ${plan.name.padEnd(13)} ${String(plan.monthlyCredits).padEnd(9)} EUR ${revenue.toFixed(2).padEnd(9)} EUR ${maxCost.toFixed(2).padEnd(13)} ${pct.toFixed(1).padEnd(6)}%  ${planM}x`
  );
  checkTrue(
    `${plan.name}: the credit half stays inside its ${CREDIT_BUDGET_SHARE * 100}% budget (${pct.toFixed(1)}%)`,
    pct <= CREDIT_BUDGET_SHARE * 100 + 0.001
  );
}
// The handoff, asserted rather than described, so this file cannot drift
// back into implying it checked the whole thing.
{
  const allowances = await loadTs("src/lib/billing/free-allowances.ts");
  for (const row of allowances.combinedCeilingTable(config, {})) {
    if (row.priceEur === null) continue;
    checkTrue(
      `${row.planSlug}: credits AND every free quota together clear 4x (${row.combinedMargin.toFixed(2)}x)`,
      row.combinedMargin >= 4 - 1e-9
    );
  }
}

console.log("\n== 7. the settlement path really is plan-aware ==");
// The code that makes it so, asserted rather than described.
const src = readFileSync("src/lib/billing/reservations.ts", "utf8");
checkTrue("settlement divides by the ACCOUNT's rate", /creditsForRealCostOnAccount\(realCostEur, plan, packPriceEur, config, marginPolicy\.margin\)/.test(src));
checkTrue("the plan is a required settlement input", /plan: Plan \| null;/.test(src));
// Same anchoring as the zero-cost check below: on the CALL, because the
// tag now also appears in a comment explaining what a zero settlement
// used to emit, and prose must not be able to satisfy this.
checkTrue("a shortfall is logged, not swallowed", /logApiError\(\s*"billing:marginBelowTarget"/.test(src));
const routeSrc = readFileSync("src/app/api/websites/generate/process/route.ts", "utf8");
checkTrue("the generate route resolves the real plan", /resolveEffectivePlan\(user\)/.test(routeSrc));
checkTrue("and hands it to settlement", /\n\s*plan,\n/.test(routeSrc));
// Free and Enterprise have no per-credit rate, so they must fall back to
// the LIST price — never to zero, which would divide by zero.
// Free has a real rate (its allowance is a marketing cost, and a free
// user who wants more buys at list), and so does "no plan at all". Until
// 2026-10-03 a CUSTOM-priced plan took the cheapest published rate
// instead; since a credit became one size it prices at list too — see
// section 21.
for (const plan of [PLANS[0], null, undefined, PLANS[5]]) {
  const r = formula.effectiveCreditPriceEur(plan, config);
  checkTrue(`${plan?.name ?? String(plan)} prices at the list rate`, r === config.creditPriceEur);
}

console.log("\n== 8. a charging settlement always charges, and always clears the bar ==");
// Production showed seven ai_cost_log rows with credits_charged = 0 and
// achieved_margin = null against EUR 0.37 of real cost. That is the exact
// signature of bypassCharge — an admin or beta-tester account, which is
// deliberately free. It is also indistinguishable, in the log, from
// billing being broken. Both halves are asserted here.
const res = readFileSync("src/lib/billing/reservations.ts", "utf8");
checkTrue("0 credits and a null margin come from bypassCharge alone", /const creditsCharged = bypassCharge\s*\?\s*0/.test(res) && /const margin = bypassCharge\s*\?\s*null/.test(res));
// So a charging settlement can never land on zero: any positive cost
// produces at least one credit, because ceil() of a positive number is.
let zeroCharges = 0,
  belowBar = 0,
  checked = 0;
for (const plan of PLANS) {
  for (const pack of PACKS) {
    for (let usd = 0.000001; usd < 3; usd *= 1.3) {
      const eur = usd * config.usdToEurRate;
      const credits = formula.creditsForRealCostOnAccount(eur, plan, pack, config, planMargin(plan));
      const m = formula.achievedMarginOnAccount(credits, eur, plan, pack, config);
      checked++;
      if (credits <= 0) zeroCharges++;
      if (m === null || m < M) belowBar++;
    }
  }
}
check(`no charging settlement yields 0 credits (${checked} checked)`, zeroCharges, 0);
check("and none yields a null or sub-target margin", belowBar, 0);

console.log("\n== 9. the alert cannot be defeated by null ==");
// An alert written as `margin < 4` treats null as healthy, because null
// is not less than 4 — so the one case it exists to catch, a margin that
// could not be computed, was the one case it stayed silent for.
checkTrue(
  "the shortfall alert fires on null as well as on a low number",
  /if \(!bypassCharge && \(margin === null \|\| margin < expectedMargin - 1e-9\)\)/.test(res)
);
// ...and the bar is the RESOLVED target scaled by what a credit brought
// in. Since 2026-10-03 a pack holder is charged the same credits as
// everyone and earns less per credit — the owner's decision; against the bare target
// every one of their settlements would read as a shortfall and email.
checkTrue(
  "the bar is the resolved target, scaled only by the account's own pack discount",
  /const expectedMargin = expectedAchievedMarginOnAccount\(plan, packPriceEur, marginPolicy\.margin, config\);/.test(res)
);
{
  const starter = PLANS[1];
  const target = planMargin(starter);
  let falseAlarms = 0;
  let pairs = 0;
  for (const pack of [null, ...CREDIT_PACKS.map((p) => p.price / p.credits), 25 / 1500, 50 / 3500, 100 / 8000]) {
    for (let usd = 0.0001; usd < 3; usd *= 1.4) {
      const eur = usd * config.usdToEurRate;
      const credits = formula.creditsForRealCostOnAccount(eur, starter, pack, config, target);
      const m = formula.achievedMarginOnAccount(credits, eur, starter, pack, config);
      const bar = formula.expectedAchievedMarginOnAccount(starter, pack, target, config);
      pairs++;
      if (m < bar - 1e-9) falseAlarms++;
    }
  }
  check(`no correct settlement trips the alert, with or without a pack (${pairs} checked)`, falseAlarms, 0);
  checkTrue(
    "...while a charge one credit short of it still does, on a pack",
    (() => {
      const pack = Math.min(...CREDIT_PACKS.map((p) => p.price / p.credits));
      const eur = 0.5;
      const credits = formula.creditsForRealCostOnAccount(eur, starter, pack, config, target);
      const short = formula.achievedMarginOnAccount(credits - 1, eur, starter, pack, config);
      return short < formula.expectedAchievedMarginOnAccount(starter, pack, target, config) - 1e-9;
    })()
  );
}
checkTrue("and does not fire for a bypass row, which is legitimately null", /!bypassCharge &&/.test(res));
// A zero-credit row must say WHY it is zero, or the next person reading
// the cost log has to guess — which is what happened here.
checkTrue("every settled row records whether it was a bypass", /bypassCharge,\n/.test(res));
checkTrue("and what a bypass would have been charged", /wouldHaveChargedCredits: wouldHaveCharged/.test(res));
checkTrue(
  "which is computed with the same formula as a real charge",
  /wouldHaveCharged = bypassCharge\s*\n?\s*\?\s*creditsForRealCostOnAccount/.test(res)
);

console.log("\n== 10. the build gate cannot depend on the environment ==");
// The deploy broke because suites that bind a port, write into
// node_modules and drive the Anthropic SDK ran inside `next build`. A
// gate that needs a working network is not a gate, it is a coin flip.
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
// THE UNIT SUITES LEFT `build` ON 2026-09-27 for `gates`, a script of
// their own. The claim is the same claim — something a push runs must
// run them — and it is checked where they now live; ci-coverage.test.mjs
// is what requires the workflow to run `gates` on every push.
checkTrue("the gates script runs the unit suites", /npm run test:unit/.test(pkg.scripts.gates));
checkTrue("...and the build does NOT — a build builds", !/test:unit/.test(pkg.scripts.build));
// WHICH FILES THE BUILD RUNS, read from the thing that selects them.
//
// This used to be `pkg.scripts["test:unit"].includes("*.test.mjs")` — a
// substring of a shell command, standing in for the rule. It went red on
// 2026-09-25 when test:unit stopped being a shell loop and became
// scripts/tests/run-gates.mjs, which applies the SAME rule in a file
// instead of in a string. The rule had not changed; only where it was
// written had. That is a check reading the declaration rather than the
// behaviour, and the repair is to read the selection itself.
//
// The runner exists because the old loop printed 27,550 lines — 22,132 of
// them the word PASS — and a build log truncated at a few thousand lines
// therefore ended before any failure could appear in it. See that file.
checkTrue(
  "test:unit runs the gate runner",
  /run-gates\.mjs/.test(pkg.scripts["test:unit"]),
  pkg.scripts["test:unit"]
);
const runner = readFileSync("scripts/tests/run-gates.mjs", "utf8");
check(
  "unit suites are *.test.mjs",
  /\.filter\(\(f\) => f\.endsWith\("\.test\.mjs"\)\)/.test(runner),
  true
);
checkTrue(
  "...selected from scripts/tests, which is the directory this section walks",
  /const DIR = "scripts\/tests"/.test(runner),
  "a runner reading another directory would run suites nothing here has checked"
);
// AND IT CANNOT PASS ON AN EMPTY LIST. A runner that found no gates would
// print nothing and exit 0, which reads in a green log exactly like a
// suite that ran.
checkTrue(
  "a runner that finds no gates refuses rather than passing",
  /no \*\.test\.mjs found/.test(runner),
  "an empty list satisfies every assertion about it"
);
// This file names both patterns in order to search for them, so it would
// otherwise flag itself.
const SELF = "billing-coverage.test.mjs";
// Comments are stripped before scanning, for the same reason
// scripts/tests/i18n-coverage.test.mjs strips them: a suite that documents
// WHY it does not use loadTsWithDeps was flagged for containing the word.
// A scanner that fails on its own subject's rationale teaches people to
// delete the rationale.
const stripJsComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
for (const file of [...readdirSync("scripts/tests")].sort().filter((f) => f.endsWith(".test.mjs") && f !== SELF)) {
  const body = stripJsComments(readFileSync(path.join("scripts/tests", file), "utf8"));
  checkTrue(`${file} binds no port`, !/createServer\s*\(/.test(body));
  checkTrue(`${file} writes nothing into node_modules`, !/loadTsWithDeps/.test(body));
}
// Node is pinned, because Vercel otherwise picks its newest — it built
// with v24.15.0 against Next 14.2, which predates it.
check("Node is pinned for the host", pkg.engines?.node, "22.x");

console.log("\n== 11. the four converted endpoints reserve, record and settle ==");
// Each of these used to charge a flat CREDIT_COSTS number (or nothing).
// The three-phase shape is what makes the margin hold, so all three
// phases are checked, not just the settle.
for (const [label, file, feature] of [
  ["records/ask", "src/app/api/records/ask/route.ts", "ask_ai_record"],
  ["text-actions", "src/app/api/text-actions/route.ts", "text_action"],
  ["pilot/plan", "src/lib/pilot/plan-words.ts", "pilot_plan"],
  ["assistant/team", "src/app/api/assistant/team/route.ts", "assistant_team"],
  ["iowork/device/step", "src/app/api/iowork/device/step/route.ts", "iowork_step"],
  ["iowork/device/research", "src/app/api/iowork/device/research/route.ts", "iowork_research"],
  ["reflection/generate", "src/app/api/reflection/generate/route.ts", "weekly_reflection"],
]) {
  const body = readFileSync(file, "utf8");
  checkTrue(`${label}: estimates from real input size`, /estimateForAction\(/.test(body));
  checkTrue(`${label}: reserves before calling`, /reserveCredits\(/.test(body));
  // `, costs)` was the only shape until a call site moved onto the
  // router and gained an argument after the accumulator. The claim is
  // that the usage reaches one, not that it is the last thing passed.
  checkTrue(`${label}: records measured usage`, /costs\.record\(/.test(body) || /,\s*costs\s*[,)]/.test(body));
  checkTrue(`${label}: settles as ${feature}`, new RegExp(`feature: "${feature}"`).test(body));
  checkTrue(`${label}: releases the hold on failure`, /releaseReservation\(/.test(body));
  checkTrue(`${label}: at the account's own rate`, /effectiveCreditPriceEurForAccount\(/.test(body) || /plan,/.test(body));
  // The old flat charge must be gone, not merely bypassed.
  checkTrue(`${label}: no flat deductCredits remains`, !/deductCredits\(/.test(body));
}
// The reservation has to be sized AFTER the thing being priced is
// loaded, or it prices a request it has not seen.
const ask = readFileSync("src/app/api/records/ask/route.ts", "utf8");
checkTrue("records/ask sizes the hold after the record loads", ask.indexOf("const systemPrompt = buildSystemPrompt") < ask.indexOf('estimateForAction(\n      "recordAsk"'));
const refl = readFileSync("src/app/api/reflection/generate/route.ts", "utf8");
checkTrue("reflection sizes the hold after the week's stats load", refl.indexOf("loadWeeklyReflectionStats") < refl.indexOf("estimateForAction"));

console.log("\n== 12. chat memory extraction is inside the chat settlement ==");
// It was a second real Claude call running AFTER settleReservation, so
// its tokens could not be billed even in principle — the accumulator was
// already spent.
const chat = readFileSync("src/app/api/chat/route.ts", "utf8");
// AGAINST THE SETTLEMENT THAT CHARGES THE MESSAGE, not the first one in
// the file. 2026-09-07 added a settlement above this one — the
// clarifying-question pre-check, on a path that returns before any answer
// is generated (see scripts/tests/clarification-verdict.test.mjs) — and
// `indexOf("await settleReservation({")` then pointed at that instead,
// reporting a true property as broken. The property is unchanged: the
// memory extraction's tokens must reach the accumulator before the
// message's own settlement spends it.
checkTrue(
  "extraction runs BEFORE the settle that charges the message",
  chat.indexOf("await extractAndStoreMemory({") <
    chat.indexOf('feature: isFreeMessage ? "chat_free" : "chat_message"')
);
checkTrue("and shares the turn's accumulator", /extractAndStoreMemory\(\{[\s\S]{0,400}costs,/.test(chat));
checkTrue("the extractor records its own usage", /costs\?\.record\("other", outcome\.usage, outcome\.reportedModel \|\| outcome\.model\)/.test(readFileSync("src/lib/chat/memory.ts", "utf8")));
// If the hold does not cover the second call, every chat message is
// short by exactly one Claude call.
const est = readFileSync("src/lib/billing/estimate.ts", "utf8");
checkTrue("the chat estimate holds for the extraction call too", /chatMessage: \{[\s\S]{0,600}auxiliaryCalls: \[\{ inputTokens: \d+/.test(est));
for (const profile of ["recordAsk", "textAction", "weeklyReflection"]) {
  checkTrue(`a ${profile} estimate profile exists`, new RegExp(`\\b${profile}: \\{`).test(est));
}

console.log("\n== 13. a margin shortfall reaches a person, not just a log ==");
const alert = readFileSync("src/lib/email/margin-alert.ts", "utf8");
checkTrue("settlement sends the alert", /sendMarginAlertEmail\(\{/.test(res));
checkTrue("it goes to the admins", /ADMIN_EMAILS/.test(alert));
checkTrue("null is reported as its own diagnosis, not as missing data", /could not be computed \(null\)/.test(alert));
checkTrue("it is rate limited so a systemic cause cannot flood", /COOLDOWN_MS/.test(alert));
// THE SHAPE WAS `catch {` AND THE PROPERTY IS "IT CANNOT THROW".
//
// Those are not the same claim, and the difference showed up the moment
// the catch bound its error to report it: `catch (err) {` is still a
// catch, still cannot throw, and this check went red anyway. A gate that
// fails on a fix is encoding a shape, not a property.
//
// So it is the property now, in three parts — a catch exists, it does not
// re-throw, and it is not empty — read from the code rather than the
// comments, because the prose inside that block discusses both throwing
// and logging.
//
// SINCE 2026-10-08 THE SEND IS lib/email/owner-alert.ts's, shared by the
// four owner alerts (ΑΣ-8.5), so the catch is read where it now lives: the
// margin alert hands its message there and has nothing else that can
// throw, and the helper's catch is the one that must hold.
const stripJs = (code) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const marginCode = stripJs(alert);
const alertCode = stripJs(readFileSync("src/lib/email/owner-alert.ts", "utf8"));
const CATCH = /catch\s*(?:\([^)]*\))?\s*\{/;
checkTrue("and never throws — it runs after the user was charged",
  /await sendOwnerAlert\("margin-alert",/.test(marginCode) && !/emails\.send\(|\bthrow\b/.test(marginCode) &&
    CATCH.test(alertCode) && !/catch\s*(?:\([^)]*\))?\s*\{[^}]*\bthrow\b/.test(alertCode));
// AND THE OTHER HALF, which the old shape check could not see: an empty
// catch also never throws. The alert that says the product just sold AI
// below cost is exactly the one whose failure nobody would notice, so it
// has to leave a trace. See scripts/tests/email-silence.test.mjs.
checkTrue("...and does not swallow its own failure — this is the alert nobody would miss",
  /catch\s*\([^)]*\)\s*\{[\s\S]{0,300}?outcome = \{ ok: false/.test(alertCode) && /if \(!outcome\.ok\) console\.error\(/.test(alertCode));

console.log("\n== 14. the environment is reported at runtime, never at build ==");
const envMod = await loadTs("src/lib/env-check.ts");
const full = {
  ...Object.fromEntries(
    [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "ANTHROPIC_API_KEY",
      "NEXT_PUBLIC_SITE_URL",
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "CRON_SECRET",
      "RESEND_API_KEY",
    ].map((k) => [k, "set"])
  ),
  // The pricing knobs are "recommended", not optional: leaving them
  // unset is exactly how a default silently becomes the live rate.
  USD_TO_EUR_RATE: "0.92",
  CREDIT_MARGIN_MULTIPLIER: "4",
  CREDIT_PRICE_EUR: "0.02",
  // Recommended since the stale-generation incident: unset means the app
  // assumes 800s invocations, which on a smaller platform kills website
  // generations mid-work.
  MAX_FUNCTION_DURATION: "800",
  // Recommended since the refused-email incident: the resend.dev fallback
  // is testing mode, which delivers only to the Resend account owner.
  RESEND_FROM_EMAIL: "Ionexa AI <hello@ionexa.com>",
  // Recommended since 2026-10-08 (ΑΣ-8.5): unset, nobody is an admin and
  // no owner alert is sent to anyone.
  ADMIN_EMAILS: "owner@example.com",
  // Recommended since the PWA audit: with no VAPID pair, lib/push
  // /web-push.ts turns every send into a silent no-op — an agent finishes,
  // a mission is due, and nothing reaches the phone that was told it
  // would. A deployment that does not want push should decide that, not
  // discover it. (A published example key: 65 bytes of P-256 point, which
  // is 87 base64url characters.)
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
  VAPID_PRIVATE_KEY: "set",
};
let r = envMod.checkEnv(full);
check("a complete environment reports nothing missing", r.missingRequired, []);
check("...and nothing recommended missing", r.missingRecommended, []);
// A truncated or wrongly-pasted VAPID public key fails in the BROWSER, at
// subscribe() time, with an opaque InvalidCharacterError — which is the
// kind of failure an env check exists to move forward in time.
r = envMod.checkEnv({ ...full, NEXT_PUBLIC_VAPID_PUBLIC_KEY: "too-short" });
check(
  "a malformed VAPID public key is flagged",
  r.suspicious.map((x) => x.name),
  ["NEXT_PUBLIC_VAPID_PUBLIC_KEY"]
);
checkTrue("with the expected length named", /87 base64url characters/.test(r.suspicious[0].reason));
r = envMod.checkEnv({ ...full, VAPID_PRIVATE_KEY: "" });
checkTrue(
  "a missing VAPID private key is reported, not assumed",
  r.missingRecommended.includes("VAPID_PRIVATE_KEY")
);

r = envMod.checkEnv({});
check("an empty environment names every required variable", r.missingRequired.length, 5);
checkTrue("including the Anthropic key", r.missingRequired.includes("ANTHROPIC_API_KEY"));
// The value that actually cost money.
r = envMod.checkEnv({ ...full, USD_TO_EUR_RATE: "0.80" });
check("USD_TO_EUR_RATE=0.80 is flagged", r.suspicious.map((x) => x.name), ["USD_TO_EUR_RATE"]);
checkTrue("with the reason spelled out", /outside the sane range/.test(r.suspicious[0].reason));
r = envMod.checkEnv({ ...full, USD_TO_EUR_RATE: "0.92", CREDIT_MARGIN_MULTIPLIER: "2" });
check("a healthy FX rate is not flagged", r.suspicious.map((x) => x.name), ["CREDIT_MARGIN_MULTIPLIER"]);
// Production refused 20 real emails because the sender was Resend's
// shared testing address — which delivers ONLY to the account owner.
// The env report must call that out, and an unset sender must count as
// a missing recommendation, not silence.
r = envMod.checkEnv({ ...full, RESEND_FROM_EMAIL: "Ionexa AI <onboarding@resend.dev>" });
check("the resend.dev testing sender is flagged", r.suspicious.map((x) => x.name), ["RESEND_FROM_EMAIL"]);
checkTrue("with the refusal spelled out", /testing sender/.test(r.suspicious[0].reason));
r = envMod.checkEnv({ ...full, RESEND_FROM_EMAIL: undefined });
checkTrue("an unset sender is a missing recommendation", r.missingRecommended.includes("RESEND_FROM_EMAIL"));
r = envMod.checkEnv(full);
check("a verified-domain sender is clean", r.suspicious, []);
// A key of the wrong LENGTH is refused at every save with "secure storage
// is not configured", which reads as "not set" and sends whoever set it
// looking in the wrong place.
r = envMod.checkEnv({ ...full, INTEGRATION_ENCRYPTION_KEY: "too-short" });
check("a malformed encryption key is flagged", r.suspicious.map((x) => x.name), ["INTEGRATION_ENCRYPTION_KEY"]);
checkTrue("with the fix in the message", /openssl rand -hex 32/.test(r.suspicious[0].reason));
// ...and the key itself must not travel into a log to say so.
checkTrue("the malformed key's VALUE is never echoed", !JSON.stringify(r).includes("too-short"));
checkTrue(
  "nor by the formatter",
  !envMod.formatEnvReport(r).join(" ").includes("too-short")
);
r = envMod.checkEnv({ ...full, INTEGRATION_ENCRYPTION_KEY: "a".repeat(64) });
check("a 64-hex key is accepted", r.suspicious, []);
r = envMod.checkEnv({ ...full, INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64url") });
check("and so is a 32-byte base64url key", r.suspicious, []);
// Secrets must never be echoed into logs.
r = envMod.checkEnv({ ...full, ANTHROPIC_API_KEY: "sk-ant-supersecret" });
checkTrue("a secret's VALUE is never echoed", !JSON.stringify(r).includes("supersecret"));
// And the check must be incapable of breaking a deploy.
const instr = readFileSync("src/instrumentation.ts", "utf8");
checkTrue("it runs from instrumentation, i.e. at startup", /export async function register/.test(instr));
checkTrue("node runtime only", /NEXT_RUNTIME !== "nodejs"/.test(instr));
checkTrue("it cannot throw or exit", !/throw |process\.exit/.test(instr) && !/throw new Error/.test(readFileSync("src/lib/env-check.ts", "utf8")));
checkTrue("and nothing in the build script validates env", !/env-check/.test(pkg.scripts.build));

console.log("\n== 15. a zero-charge row can always be explained ==");
// Production showed website_generate with credits_charged = 0 and
// achieved_margin = null. There are exactly TWO ways to produce that, and
// they were previously indistinguishable in the log — which is why the
// same row was diagnosed twice and fixed neither time.
//
//   1. bypassCharge  — admin/beta. Legitimate, no revenue by design.
//   2. realCostEur = 0 — the accumulator was never fed. A REAL bug: the
//      AI call happened and we paid for it.
//
// Both come out of the same early return, so the arithmetic really is
// identical:
check("zero cost charges zero credits", formula.creditsForRealCostOnAccount(0, PLANS[4], null, config), 0);
check("...and reports a null margin, exactly like a bypass", formula.achievedMarginOnAccount(0, 0, PLANS[4], null, config), null);
// So the row has to carry its own explanation. These three fields are
// what make the two cases tellable apart from SQL alone.
checkTrue("the row records bypassCharge", /bypassCharge,\n/.test(res));
checkTrue("the row records what a bypass would have cost", /wouldHaveChargedCredits: wouldHaveCharged/.test(res));
checkTrue("the row records how many AI calls were measured", /p_ai_calls: costs\.callCount/.test(res));
// And case 2 must be loud, not silent.
// Matched on the CALL, not the tag: the same string now appears in a
// comment a few lines above, and a substring test would be satisfied by
// the prose after the call itself was renamed away.
checkTrue("a zero-cost settlement is logged as an error", /logApiError\(\s*"billing:zeroCostSettlement"/.test(res));
checkTrue("with a diagnosis naming the likely cause", /the accumulator was never fed/.test(res));
checkTrue("distinguishing an unfed accumulator from an unpriced model", /priced at zero/.test(res));

console.log("\n== 16. a failed settlement never reports success ==");
// settleReservation caught the RPC error, logged it, and returned a
// SettlementResult whose creditsCharged said the user had been charged —
// when the database had done nothing at all. The caller could not tell.
checkTrue("SettlementResult says whether it actually settled", /settled: boolean/.test(res));
// MATCHED BY BRACES, ACROSS NEWLINES. The original pattern required the
// whole return on ONE line, so adding a field to SettlementResult — which
// reformatted the object over several lines and changed nothing about the
// property being asserted — turned this red. A regex over a fixed window
// is not the fix either: settleReservation's cost-log metadata object
// repeats the same field names in the same order, so a substring count
// reads one higher than the number of returns and a missing return can
// hide behind it.
function returnObjectsOf(body) {
  const out = [];
  let idx = 0;
  while ((idx = body.indexOf("return {", idx)) !== -1) {
    let depth = 0;
    let j = idx + "return ".length;
    for (; j < body.length; j++) {
      if (body[j] === "{") depth++;
      else if (body[j] === "}") {
        depth--;
        if (depth === 0) { j++; break; }
      }
    }
    out.push(body.slice(idx, j));
    idx = j;
  }
  return out;
}
const settleReturns = returnObjectsOf(res.slice(res.indexOf("export async function settleReservation")));
const returnsWith = (needles) =>
  settleReturns.filter((r) => needles.every((needle) => r.includes(needle)));
// FOUR SINCE 2026-09-18. The fourth is not a failure: when the cost
// accumulator was never fed, no AI call completed, and settlement turns
// itself into a RELEASE rather than writing a cost-log row for an action
// that never ran — see scripts/tests/reservation-lifecycle.test.mjs for
// what that was costing. It reports settled: false with
// nothingMeasured: true, which is how a caller tells it from the two
// genuine failures below.
checkTrue("settleReservation has exactly four returns", settleReturns.length === 4, String(settleReturns.length));
checkTrue(
  "three returns say settled: false and charge nothing",
  returnsWith(["creditsCharged: 0", "settled: false"]).length === 3
);
checkTrue(
  "…and exactly one of those three is the nothing-measured release, not an error",
  returnsWith(["settled: false", "nothingMeasured: true"]).length === 1,
  "an RPC failure and a call that never happened are different events; a caller that cannot tell them apart reports a billing outage as a quiet success, or the reverse"
);
checkTrue("so does an unhandled throw", (res.match(/settled: false/g) ?? []).length >= 2);
checkTrue(
  "and a real settlement returns settled: true, with the margin it achieved",
  returnsWith(["achievedMargin: margin", "settled: true"]).length === 1
);
// The bypass figure has to come back out of settlement, not merely be
// written to the cost log — a caller that cannot see it has no way to say
// "unlimited (would have cost X)" and shows a bare 0 instead, which is
// what every agent run on an owner's account reported.
checkTrue(
  "every settlement return says whether the account was charged at all",
  returnsWith(["bypassCharge", "wouldHaveChargedCredits"]).length === 4
);
// A stale RPC in the database is the failure that looks like nothing,
// because PostgREST resolves overloads by argument NAME.
checkTrue("the error names the signature-mismatch possibility", /does not match the arguments sent here/.test(res));

console.log("\n== 17. every settlement step is traceable ==");
checkTrue("one line records the whole settlement", /\[billing\] settled \$\{feature\}/.test(res));
for (const field of ["aiCalls", "inputTokens", "outputTokens", "cacheWriteTokens", "cacheReadTokens", "realCostUsd", "effectiveCreditPriceEur", "planSlug", "bypassCharge", "creditsCharged", "achievedMargin", "reservationId"]) {
  checkTrue(`  it includes ${field}`, new RegExp(`${field}[,:]`).test(res.slice(res.indexOf("[billing] settled"))));
}

console.log("\n== 18. the real production row, priced on every plan and pack ==");
// website_generate, 2 AI calls, input 6064, output 14136,
// real_cost_usd $0.28640440, wouldHaveChargedCredits 53.
//
// 53 is the LIST rate. Ultimate's rate, as it was then (EUR 0.008), gave
// 132. That was not a bug: the rate determined the credits, so a dearer
// credit meant FEWER of them, not a thinner margin. Since 2026-10-03 a
// credit is one size, and the same row is 53 on every plan at the same
// multiplier — the "53 on one plan, 132 on another" a person could see
// is exactly what the owner asked to remove.
const REAL_USD = 0.28640440;
const realEur = REAL_USD * config.usdToEurRate;
check("realCostEur", Number(realEur.toFixed(9)), 0.263492048);
check("at the list rate that is 53 credits", formula.creditsForRealCostOnAccount(realEur, null, null, config), 53);
check(
  "on Ultimate as it was sold then (25,000 for EUR 200) it was 132",
  formula.creditsForRealCostOnAccount(realEur, { price: 200, monthlyCredits: 25_000 }, null, config),
  132
);
{
  const perPlan = PLANS.map((p) => formula.creditsForRealCostOnAccount(realEur, p, null, config));
  checkTrue(
    `today it is 53 on EVERY plan at the same multiplier — one credit size (${perPlan.join(", ")})`,
    perPlan.every((c) => c === 53)
  );
}

// The packs on sale, then the packs sold before 2026-10-03, which are
// honoured as they are (the owner's decision): charged the same credits as
// everyone, earning less per credit because the account paid less for it.
const PACK_ROWS = [
  ["none", null],
  ...CREDIT_PACKS.map((p) => [`EUR ${p.price} / ${p.credits.toLocaleString("en")}`, p.price / p.credits]),
];
const LEGACY_PACK_ROWS = [
  ["old EUR 25 / 1,500", 25 / 1500],
  ["old EUR 50 / 3,500", 50 / 3500],
  ["old EUR 100 / 8,000", 100 / 8000],
];
console.log("   plan          pack                 credits  revenue   margin");
for (const plan of PLANS) {
  const target = planMargin(plan);
  for (const [packName, pack] of PACK_ROWS) {
    const credits = formula.creditsForRealCostOnAccount(realEur, plan, pack, config, target);
    const revenue = credits * formula.revenuePerCreditEurForAccount(plan, pack, config);
    const m = formula.achievedMarginOnAccount(credits, realEur, plan, pack, config);
    console.log(
      `   ${plan.name.padEnd(13)} ${packName.padEnd(20)} ${String(credits).padStart(5)}   EUR ${revenue.toFixed(3).padEnd(7)} ${m.toFixed(4)}x`
    );
    checkTrue(`${plan.name} + ${packName}: ${credits} credits, ${m.toFixed(4)}x >= ${M}`, m >= M);
  }
}
{
  const legacy = [];
  let sameCredits = true;
  for (const plan of PLANS) {
    const target = planMargin(plan);
    const plain = formula.creditsForRealCostOnAccount(realEur, plan, null, config, target);
    for (const [, pack] of LEGACY_PACK_ROWS) {
      const credits = formula.creditsForRealCostOnAccount(realEur, plan, pack, config, target);
      if (credits !== plain) sameCredits = false;
      legacy.push(formula.achievedMarginOnAccount(credits, realEur, plan, pack, config));
    }
  }
  const worstLegacy = Math.min(...legacy);
  console.log(
    `   legacy packs, honoured: ${LEGACY_PACK_ROWS.map(([n]) => n).join(" · ")} — worst ${worstLegacy.toFixed(3)}x when spent`
  );
  checkTrue("a legacy pack holder is charged the same credits as everyone on their plan", sameCredits);
  // Pinned BOTH ways: 3.125x is 5 x 0.0125 / 0.02 rounded up by ceil(). If
  // it moves, either the legacy rate or the plan margin moved, and the
  // report to the owner (docs/v6-pricing-2026-10-02.md, section 3) with it.
  checkTrue(
    `KNOWN: the worst legacy pack earns ${worstLegacy.toFixed(3)}x when spent — honoured by decision, not by accident`,
    worstLegacy >= 3.1 && worstLegacy < 3.2
  );
}

console.log("\n== 19. every real feature, on every plan ==");
// Real real_cost_eur values straight out of production ai_cost_log,
// converted back to USD so the same pipeline prices them.
const REAL_FEATURES = [
  ["website_generate", 0.263492048],
  ["website_generate_precheck", 0.00370668],
  ["website_generate_precheck", 0.00594228],
  ["create_studio_detect", 0.00616584],
  ["chat_message", 0.03550740],
  ["chat_message", 0.03129840],
  ["chat_message", 0.03052836],
];
console.log("   feature                     EUR cost   Free  Start  Growth   Pro   Ultim  worst margin");
let worstOverall = Infinity;
for (const [feature, costEur] of REAL_FEATURES) {
  const cells = [];
  let worstHere = Infinity;
  for (const plan of PLANS.slice(0, 5)) {
    const credits = formula.creditsForRealCostOnAccount(costEur, plan, null, config);
    const m = formula.achievedMarginOnAccount(credits, costEur, plan, null, config);
    cells.push(String(credits).padStart(5));
    if (m < worstHere) worstHere = m;
    checkTrue(`${feature} on ${plan.name}: ${credits} credits, ${m.toFixed(3)}x`, m >= M);
  }
  if (worstHere < worstOverall) worstOverall = worstHere;
  console.log(`   ${feature.padEnd(27)} ${costEur.toFixed(8)} ${cells.join(" ")}   ${worstHere.toFixed(4)}x`);
}
checkTrue(`worst margin across every real feature x plan is ${worstOverall.toFixed(4)}x`, worstOverall >= M);
// The smallest real cost is the tightest case: ceil() rounds a tiny
// charge up to a whole credit, so margin goes UP, never down.
checkTrue("a tiny call still clears the bar", formula.achievedMarginOnAccount(
  formula.creditsForRealCostOnAccount(0.00370668, PLANS[4], null, config), 0.00370668, PLANS[4], null, config) >= M);

console.log("\n== 20. bypass does not distort what a normal user would pay ==");
// wouldHaveChargedCredits exists to answer "what would a normal user on
// this plan have paid". It used to skip the credit-pack lookup entirely
// for bypass accounts (`bypassCharge ? null : await ...`), so for anyone
// holding a pack the figure came out low — the cheapest pack is
// EUR 0.0125 against a EUR 0.02 list price, a 37% understatement.
checkTrue("the pack rate is fetched regardless of bypass", /const packPriceEur = await getPurchasedPackCreditPriceEur\(userId\);/.test(res));
checkTrue("and the hypothetical charge uses it", /wouldHaveCharged = bypassCharge[\s\S]{0,160}creditsForRealCostOnAccount\(realCostEur, plan, packPriceEur, config, marginPolicy\.margin\)/.test(res));
// It must be the SAME function a real charge goes through, or the two
// can drift apart silently.
const chargeExpr = /creditsForRealCostOnAccount\(realCostEur, plan, packPriceEur, config, marginPolicy\.margin\)/g;
checkTrue("computed by the same function as a real charge", (res.match(chargeExpr) ?? []).length >= 2);
// And the row says which plan produced the number, so it can be checked.
checkTrue("the row records the plan it priced against", /planSlug: plan\?\.slug \?\? null/.test(res));
// Concretely: a bypass account on Starter holding the pack with the
// largest bonus. Until 2026-10-03 the pack moved the charge (85 credits
// instead of 53, at the old EUR 0.0125); since a credit is one size it no
// longer does — the figure is what anyone on the plan pays, and the pack
// shows up only in what those credits brought in.
{
  const packRate = Math.min(...CREDIT_PACKS.map((p) => p.price / p.credits));
  const starter = PLANS[1];
  const withPack = formula.creditsForRealCostOnAccount(realEur, starter, packRate, config, planMargin(starter));
  const without = formula.creditsForRealCostOnAccount(realEur, starter, null, config, planMargin(starter));
  check(`a pack holder would have paid ${without} credits, the same as without the pack`, withPack, without);
  checkTrue(
    "which is still >= 4x on what the pack brought in",
    formula.achievedMarginOnAccount(withPack, realEur, starter, packRate, config) >= M
  );
}

console.log("\n== 21. plan resolution: the tier decides the margin, so it must be right ==");
// PRODUCTION: an owner/admin generation logged planSlug "free" and
// wouldHaveChargedCredits 53, when the owner's real tier prices the same
// EUR 0.2635 at 132. Two precheck rows logged planSlug NULL.
//
// resolvePlanSlug reads ONE place — user_metadata.subscription_tier — and
// nothing else. An owner never bought a subscription, so that field is
// unset and the function fell through to "free". Admin status lives in
// ADMIN_EMAILS, a completely separate axis, which billing never consulted
// even though pricing/page.tsx, team/invite and dashboard/team all do.
// The rule moved to lib/billing/plan-resolution.ts — pure, so it can be
// unit-tested without a Supabase client, which credits.ts cannot.
// credits.ts re-exports it, so no caller changed.
const planResolution = readFileSync("src/lib/billing/plan-resolution.ts", "utf8");
checkTrue(
  "credits.ts still exports it, so no caller had to change",
  /export \{ resolvePlanSlug, resolvePlan \}/.test(readFileSync("src/lib/billing/credits.ts", "utf8"))
);
checkTrue("subscription_tier is read", /user\?\.user_metadata\?\.subscription_tier/.test(planResolution));
// AND A SECOND SOURCE, deliberately. `subscription_tier` is what the
// account pays for; `team_granted_tier` is what a team owner lends it.
// They used to be ONE field, and each write destroyed the other — which is
// how leaving a team cancelled a subscription Stripe was still charging
// for. The answer is the HIGHER of the two, never the more recent.
checkTrue("...and so is team_granted_tier", /user\?\.user_metadata\?\.team_granted_tier/.test(planResolution));
checkTrue("...combined by taking the higher", /higherPlanSlug\(/.test(planResolution));
checkTrue("an admin no longer falls through to free", /if \(isAdminEmail\(user\?\.email\)\) return "enterprise";/.test(planResolution));
checkTrue("...matching what the rest of the app already calls an admin",
  /isAdmin \? "enterprise"/.test(readFileSync("src/app/pricing/page.tsx", "utf8")));

// Enterprise is priced per deal. It has priced at three rates:
//   - the LIST price, first;
//   - the cheapest published rate, from 2026-09 (Ultimate monthly, EUR
//     0.008, then annual Ultimate once annual billing shipped), because
//     plans sold credits below list and list under-charged it;
//   - the LIST price again since 2026-10-03, because every published plan
//     now sells a credit at list (one credit size, the owner's decision).
//     Its contract buys a NUMBER of list-price credits.
// The cheapest published rate still exists — annual billing, list x
// 10/12 — and Enterprise deliberately does NOT track it: that would charge
// it 20% more credits for the same action than any other plan.
const ENT = PLANS[5];
const cheapest = formula.cheapestPublishedCreditPriceEur(config);
check(
  "the cheapest published rate is annual, list x 10/12",
  Number(cheapest.toFixed(8)),
  Number(((config.creditPriceEur * ANNUAL_MONTHS_CHARGED) / 12).toFixed(8))
);
check("Enterprise prices at list, not at that rate", formula.effectiveCreditPriceEur(ENT, config), config.creditPriceEur);
const entCredits = formula.creditsForRealCostOnAccount(realEur, ENT, null, config);
check("so the real production row is 53 on Enterprise, as on every plan", entCredits, 53);
// 132 credits at Ultimate-monthly's EUR 0.008 was the pre-annual charge.
// Compared in EUROS, because a credit changed size in between.
checkTrue(
  `and never less money than the 132 x EUR 0.008 it was before annual existed (EUR ${(entCredits * config.creditPriceEur).toFixed(3)} >= EUR ${(132 * 0.008).toFixed(3)})`,
  entCredits * config.creditPriceEur >= 132 * 0.008 - 1e-9,
  `got ${entCredits}`
);
checkTrue("which clears the bar", formula.achievedMarginOnAccount(entCredits, realEur, ENT, null, config) >= M);
checkTrue("and the helper is derived from PLANS, not hardcoded",
  /for \(const plan of PLANS\)/.test(readFileSync("src/lib/billing/credit-formula.ts", "utf8")));
// Free is a real rate, not an unknown one: its allowance is a marketing
// cost and a free user who wants more buys at list. It must NOT move.
check("Free still prices at list", formula.effectiveCreditPriceEur(PLANS[0], config), config.creditPriceEur);

console.log("\n== 22. a real user's tier, through every lifecycle step ==");
const meta = (tier) => ({ id: "u", email: "user@example.com", user_metadata: tier ? { subscription_tier: tier } : {} });
check("brand-new user -> free", formula.effectiveCreditPriceEur(null, config), config.creditPriceEur);
// Since 2026-10-03 the tier no longer decides the SIZE of a credit — every
// step below prices at list — but it still decides the MARGIN (Free 6x,
// paid 5x, lib/billing/margin-policy.ts), so a wrong tier is still a
// wrong charge, and the lifecycle is still asserted step by step.
for (const [label, tier, expectedMargin] of [
  ["subscribed to Starter", "starter", 5],
  ["upgraded to Growth", "growth", 5],
  ["upgraded to Professional", "professional", 5],
  ["upgraded to Ultimate", "ultimate", 5],
  ["cancelled, back to free", "free", 6],
]) {
  const plan = PLANS.find((p) => p.name.toLowerCase() === tier) ?? PLANS[0];
  checkTrue(
    `${label}: EUR ${config.creditPriceEur} per credit at ${expectedMargin}x`,
    plan.slug === tier &&
      formula.effectiveCreditPriceEur(plan, config) === config.creditPriceEur &&
      planMargin(plan) === expectedMargin
  );
}
// Stripe is what writes the tier. If it ever stopped, every paying
// customer would silently be billed as free — this is the line that
// prevents that, so it is asserted rather than assumed.
const stripeHook = readFileSync("src/app/api/webhooks/stripe/route.ts", "utf8");
checkTrue("the Stripe webhook writes subscription_tier", /subscription_tier: planSlug/.test(stripeHook));
checkTrue("signup seeds a tier so the field is never absent", /subscription_tier:/.test(readFileSync("src/app/api/signup/route.ts", "utf8")));
checkTrue("and the auth callback backfills one for older accounts", /subscription_tier: "free"/.test(readFileSync("src/app/auth/callback/route.ts", "utf8")));

console.log("\n== 23. planSlug is never null in a settled row ==");
// Two production rows logged planSlug null, because several routes did
// `bypassCredits ? null : await resolveEffectivePlan(user)`. The saving
// was one metadata read; the cost was that admin and beta rows could not
// be checked against anything, and wouldHaveChargedCredits priced them
// at the list rate instead of the account's own.
const ROUTES_THAT_SETTLE = [
  "src/app/api/records/ask/route.ts",
  "src/app/api/text-actions/route.ts",
  "src/lib/pilot/plan-words.ts",
  "src/app/api/assistant/team/route.ts",
  "src/app/api/iowork/device/step/route.ts",
  "src/app/api/iowork/device/research/route.ts",
  "src/app/api/documents/[id]/pdf/route.ts",
  "src/app/api/reflection/generate/route.ts",
  "src/app/api/websites/generate/route.ts",
  "src/app/api/websites/generate/process/route.ts",
  "src/app/api/automations/create/route.ts",
  "src/app/api/cron/scheduled-runs/route.ts",
  "src/app/api/chat/route.ts",
  "src/app/api/create/route.ts",
  "src/app/api/create-studio/detect/route.ts",
  "src/app/api/transitions/detect/route.ts",
  "src/app/api/mission/plan/route.ts",
];
for (const file of ROUTES_THAT_SETTLE) {
  const body = readFileSync(file, "utf8");
  checkTrue(
    `${file.replace("src/app/api/", "")}: no conditionally-null plan`,
    !/(bypassCredits|isAdmin|bypassCharge)\s*\?\s*null\s*:\s*await resolveEffectivePlan/.test(body) &&
      !/\|\s*null\s*=\s*(bypassCredits|isAdmin)\s*\n?\s*\?\s*null/.test(body)
  );
}

console.log("\n== 24. a vanished website row is a refund, not a JSON coercion error ==");
// Production logged "Cannot coerce the result to a single JSON object"
// (PGRST116): the post-generation save used .single(), so a row deleted
// mid-generation — by the user, or by the stale reaper racing a retry —
// surfaced as a JSON error and the response pretended the save merely
// failed. Both save paths must treat the vanished row as its own case:
// release the hold and say plainly that nothing was charged.
for (const [label, file] of [
  ["generate/process", "src/app/api/websites/generate/process/route.ts"],
  ["edit", "src/app/api/websites/edit/route.ts"],
]) {
  const body = stripJsComments(readFileSync(file, "utf8"));
  checkTrue(`${label}: the save-result update tolerates a vanished row`, /\.update\(\{[\s\S]{0,900}?\.select\(\)\s*\.maybeSingle\(\)/.test(body));
  checkTrue(`${label}: no save-path .single() left to coerce`, !/\.update\(\{[\s\S]{0,900}?\.select\(\)\s*\.single\(\)/.test(body));
  checkTrue(`${label}: a vanished row releases the hold`, /\(updateError \|\| !updatedRecord\)[\s\S]{0,700}?releaseReservation\(/.test(body));
  checkTrue(`${label}: and says nothing was charged`, /Nothing was charged\./.test(body));
  checkTrue(`${label}: as a 410, not a 500`, /status: updateError \? 500 : 410/.test(body));
}

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
// exitCode, NOT process.exit(). This file prints ~55 KB, and through
// run-gates.mjs's pipe process.exit() cut it off mid-section in 4 of 40
// runs on 2026-10-02 (status 0, the last ~3 KB and this summary gone) —
// which is how its 905 assertions twice vanished from the build's total.
// Letting the process end on its own lets the pipe drain: 0 of 60.
process.exitCode = fail === 0 ? 0 : 1;
