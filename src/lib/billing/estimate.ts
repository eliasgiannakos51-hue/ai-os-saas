import { pricingForModel, WEB_SEARCH_USD_PER_QUERY } from "@/lib/billing/model-pricing";
import { creditsForRealCostOnRate, reserveAmount, usdToEur } from "@/lib/billing/credit-formula";
import { resolveMarginFor, ACTION_TO_FEATURE } from "@/lib/billing/margin-policy";
import type { PricingConfig } from "@/lib/billing/pricing-config";

// Pre-action cost estimation, in the same units the settlement uses, so
// the number shown before submit and the number actually charged are
// directly comparable.
//
// The estimate exists for two jobs: showing the user what they are about
// to spend, and deciding how much to reserve. It is NOT what gets
// charged — settlement always uses measured usage. That split is the
// whole point: an estimate can be wrong without costing anyone anything,
// because the difference is released.
//
// Every estimate is built from the same primitive — a token count — so
// bigger inputs mechanically produce bigger estimates. There is no
// per-feature flat number anywhere in this file.

// ~4 characters per token for English prose. Real tokenisation varies by
// content, which is exactly why this feeds an ESTIMATE and never a
// charge.
export const CHARS_PER_TOKEN = 4;

// A standard-resolution vision block. Anthropic's own guidance is
// roughly (width x height) / 750 tokens, capped around 1600 for a
// full-size image; 1600 is used so the estimate leans high rather than
// low, since an under-estimate is what would produce a failed reserve
// mid-action.
export const TOKENS_PER_REFERENCE_IMAGE = 1600;

export type EstimateInput = {
  model: string;
  /** Characters of user-supplied text (description, goal, message). */
  inputChars: number;
  /** Fixed prompt overhead: system prompt, context blocks, tool schemas. */
  systemPromptTokens: number;
  /** Reference/attachment images sent to vision. */
  imageCount?: number;
  /** Expected characters of generated output. */
  expectedOutputChars: number;
  /** Extra AI calls this action always makes (clarification check,
   *  classifier, security review...), each with its own rough token cost. */
  auxiliaryCalls?: { inputTokens: number; outputTokens: number }[];
  /** Web searches the model may run, if the tool is wired in. */
  expectedWebSearches?: number;
  /**
   * Extra "continue where you left off" rounds the action may need when a
   * single call's output ceiling isn't enough (Website Builder allows
   * MAX_CONTINUATION_ROUNDS = 1, see lib/website-builder.ts).
   *
   * These are not free repeats of the first call — each round re-sends
   * everything written so far as INPUT, so the input cost grows with each
   * round while the output is split across them. Ignoring them is what
   * made the first version of this estimator hold far less than the
   * generation went on to cost, which defeats the point of reserving.
   */
  continuationRounds?: number;
};

export type CostEstimate = {
  estimatedUsd: number;
  estimatedCredits: number;
  /** estimatedCredits plus the configured buffer — what gets held. */
  reserveCredits: number;
};

export function estimateActionCost(
  input: EstimateInput,
  config: PricingConfig,
  // What a credit is worth for THIS account (plan rate, or the cheapest
  // credit-pack rate they bought — see effectiveCreditPriceEurForAccount).
  // Settlement divides the real cost by this, so the estimate has to as
  // well: dividing by the list price here while charging at the plan rate
  // made an Ultimate estimate read 61 credits for a generation that then
  // charged 658, and reserved far less than it went on to cost.
  effectiveCreditPriceEur?: number,
  // The resolved per-feature/per-plan margin (lib/billing/margin-policy.ts).
  // Settlement multiplies the real cost by this, so the estimate has to as
  // well — a Free-plan action settles at 6x, and an estimate stuck on the
  // general 4x would reserve a third short on every one of them.
  marginMultiplier?: number
): CostEstimate {
  const p = pricingForModel(input.model);

  const userInputTokens = Math.ceil(Math.max(0, input.inputChars) / CHARS_PER_TOKEN);
  const imageTokens = Math.max(0, input.imageCount ?? 0) * TOKENS_PER_REFERENCE_IMAGE;
  const outputTokens = Math.ceil(Math.max(0, input.expectedOutputChars) / CHARS_PER_TOKEN);

  const auxInput = (input.auxiliaryCalls ?? []).reduce((s, c) => s + Math.max(0, c.inputTokens), 0);
  const auxOutput = (input.auxiliaryCalls ?? []).reduce((s, c) => s + Math.max(0, c.outputTokens), 0);

  const firstCallInputTokens =
    userInputTokens + imageTokens + Math.max(0, input.systemPromptTokens) + auxInput;

  // Continuation rounds. Round k re-sends the first call's input PLUS
  // everything generated so far, and the output is split across the
  // rounds. Modelling the extra input as (round share of the output)
  // accumulating is what makes a large generation's estimate track the
  // real cost instead of pricing it as though it were a single call.
  const rounds = Math.max(0, Math.floor(input.continuationRounds ?? 0));
  let continuationInputTokens = 0;
  if (rounds > 0) {
    const perRoundOutput = outputTokens / (rounds + 1);
    for (let k = 1; k <= rounds; k++) {
      continuationInputTokens += firstCallInputTokens + perRoundOutput * k;
    }
  }

  const totalInputTokens = firstCallInputTokens + Math.ceil(continuationInputTokens);
  const totalOutputTokens = outputTokens + auxOutput;

  const estimatedUsd =
    (totalInputTokens / 1_000_000) * p.inputPerMTok +
    (totalOutputTokens / 1_000_000) * p.outputPerMTok +
    Math.max(0, input.expectedWebSearches ?? 0) * WEB_SEARCH_USD_PER_QUERY;

  const estimatedCredits = creditsForRealCostOnRate(
    usdToEur(estimatedUsd, config),
    effectiveCreditPriceEur ?? config.creditPriceEur,
    config,
    marginMultiplier
  );

  return {
    estimatedUsd,
    estimatedCredits,
    reserveCredits: reserveAmount(estimatedCredits, config),
  };
}

// Per-feature shapes. These describe the STRUCTURE of each action (how
// many auxiliary calls it makes, how big its system prompt is) — not a
// price. The price still comes from the token maths above, so a bigger
// request is always more expensive within every profile.
//
// System prompt sizes are measured, not guessed: the Website Builder's
// composed prompt is ~12,000 characters (see the 14/14 prompt-coverage
// check in this session), i.e. ~3,000 tokens.
export const ACTION_PROFILES = {
  websiteGenerate: {
    systemPromptTokens: 3000,
    // clarification pre-check + off-topic classifier + AI security review
    auxiliaryCalls: [
      { inputTokens: 700, outputTokens: 150 },
      { inputTokens: 500, outputTokens: 80 },
      { inputTokens: 4000, outputTokens: 300 },
    ],
    // Generated single-file sites in this app run ~20k-60k characters,
    // and a detailed description reliably lands at the top of that range
    // rather than the bottom. The earlier low-end figures made the RESERVE
    // smaller than what settlement then charged — measured at 22 held vs
    // 26 charged on a simple site and 61 held vs 264 charged on a complex
    // one — which is precisely the case a hold exists to prevent. Sized
    // from the upper end instead: over-holding costs the user nothing
    // (the remainder is released at settlement), under-holding lets a
    // balance go negative.
    baseOutputChars: 36000,
    outputCharsPerInputChar: 9,
    // MAX_CONTINUATION_ROUNDS in lib/website-builder.ts, which is 1 — and
    // its loop is `for (round = 0; round <= MAX_CONTINUATION_ROUNDS)`, so
    // one initial call plus up to ONE continuation.
    //
    // Reduced from 4 → 2 → 1 to fit within Vercel Pro's 300s function
    // timeout. Each continuation re-sends everything so far as INPUT, so
    // fewer rounds means a smaller hold — but the worst-case output for a
    // 5-page site (75,000 chars at 15k/page) is unchanged, so
    // baseOutputChars was bumped from 34k → 36k to keep the hold above
    // the settlement for that case.
    //
    // The two numbers are kept in step by
    // scripts/tests/module-charges.test.mjs, which reads both files: a
    // comment claiming they agree is what let them disagree.
    continuationRounds: 1,
  },
  websiteEdit: {
    systemPromptTokens: 2900,
    auxiliaryCalls: [{ inputTokens: 4000, outputTokens: 300 }],
    baseOutputChars: 4000,
    outputCharsPerInputChar: 3,
  },
  chatMessage: {
    systemPromptTokens: 1000,
    // The memory-extraction call that follows every reply when chat
    // memory is on (lib/chat/memory.ts). It reads the user message plus
    // the whole assistant reply and writes a sentence or two. It is now
    // settled as part of the same turn, so the hold has to cover it —
    // otherwise the reservation is short by exactly one Claude call on
    // every message.
    auxiliaryCalls: [{ inputTokens: 1200, outputTokens: 60 }],
    baseOutputChars: 2000,
    outputCharsPerInputChar: 2,
  },
  createAnything: {
    systemPromptTokens: 1200,
    auxiliaryCalls: [{ inputTokens: 700, outputTokens: 150 }],
    baseOutputChars: 800,
    outputCharsPerInputChar: 1,
  },
  missionPlan: {
    systemPromptTokens: 1400,
    auxiliaryCalls: [
      // clarification pre-check
      { inputTokens: 700, outputTokens: 150 },
      // the Research Agent pass that now runs before planning (see
      // lib/mission-agents.ts's researchGoal) — its own prompt plus the
      // search results it reads back. The searches themselves are priced
      // separately via expectedWebSearches at the call site, since
      // Anthropic bills those per query rather than per token.
      { inputTokens: 3000, outputTokens: 400 },
    ],
    // Steps carry an outcome, a time estimate and up to 4 sub-steps each
    // now, so a plan is several times the text it used to be.
    baseOutputChars: 2600,
    outputCharsPerInputChar: 2,
  },
  // Create Studio's type detection: one small forced-tool-use call that
  // returns a type, a title and a one-sentence restatement — nothing
  // longer. No auxiliary calls, because the restatement it produces IS
  // the clarification step (the user sees it and can edit it before
  // anything is created), so the separate clarification pre-check the
  // other entry points run would be asking the same question twice.
  // THE PAID TRANSITION DETECTOR, and it is smaller than createStudioDetect
  // on purpose: it reads an answer the app has already produced and
  // returns one id from a closed list of five plus a confidence. There is
  // no title, no restatement, nothing to write — 128 output tokens is
  // generous for a forced tool call whose whole payload is two fields.
  //
  // NO AUXILIARY CALL. The free reader (lib/transitions/destinations.ts)
  // has already run and found nothing; that is the precondition for this
  // route existing at all, and it costs nothing, so there is no
  // pre-check to price here.
  //
  // `inputChars` IS THE ANSWER, NOT THE QUESTION. The call site passes
  // the assistant's reply, which is the long thing — a 6,000-character
  // answer is the case worth pricing, not the 40-character prompt.
  transitionDetect: {
    systemPromptTokens: 600,
    auxiliaryCalls: [],
    baseOutputChars: 120,
    outputCharsPerInputChar: 0,
  },
  createStudioDetect: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 0,
  },
  // Creating an automation makes exactly one AI call — the clarifying-
  // questions pre-check (see api/automations/create/route.ts). The row
  // itself is written without a model call, and every future RUN is
  // charged separately by the cron. Modelling it as anything bigger would
  // quote the user for work this action does not do.
  automationCreate: {
    systemPromptTokens: 0,
    auxiliaryCalls: [{ inputTokens: 700, outputTokens: 150 }],
    baseOutputChars: 0,
    outputCharsPerInputChar: 0,
  },
  // Building an autonomous agent from one sentence (api/agents/build) —
  // the clarifying-questions pre-check plus one forced-tool-use call that
  // returns the configuration. Small and bounded: the tool schema caps
  // what can come back, so the output does not scale with the request the
  // way a generation does.
  agentBuild: {
    systemPromptTokens: 1400,
    auxiliaryCalls: [{ inputTokens: 700, outputTokens: 150 }],
    baseOutputChars: 900,
    outputCharsPerInputChar: 1,
  },
  // ONE execution of an agent (api/cron/agent-runs, api/agents/[id]/run).
  //
  // The auxiliary call is the research pass — modelled unconditionally
  // even though it only runs for agents with needsWebSearch, because this
  // profile sizes a RESERVATION and a hold that is too small is the one
  // failure mode a hold exists to prevent. The searches themselves are
  // priced separately through expectedWebSearches at the call site, since
  // Anthropic bills those per query rather than per token. The unused
  // remainder is released at settlement, so over-holding costs the user
  // nothing.
  // THREE PROFILES, ONE PER DEPTH TIER (lib/agents/agent-depth.ts).
  //
  // `agentRun` was one profile because every agent ran identically. It
  // still exists, unchanged, and is still what an agent with no depth
  // recorded is priced at — which is correct, because the standard tier
  // IS what those agents do.
  //
  // Each number below is read off the tier's real caps rather than
  // chosen: the auxiliary call is that tier's research pass at its
  // research-token ceiling, there is one per research round, and
  // baseOutputChars is the tier's output ceiling in characters
  // (outputTokens x CHARS_PER_TOKEN). A profile tuned to hit a price
  // instead would be a hold that does not cover what the run does.
  // THE ASSISTANT'S TEAM (2026-12-31, app/api/assistant/team/route.ts): the
  // Main agent's plan, five members at their token ceiling — the researcher's
  // reading counted in its input — and the Main agent's answer at its own
  // ceiling (lib/assistant/team.ts: 900, 2,000 and 3,500 tokens). Held for
  // the largest team; a smaller one settles for what it used.
  assistantTeam: {
    systemPromptTokens: 700,
    auxiliaryCalls: [
      { inputTokens: 900, outputTokens: 900 },
      { inputTokens: 9000, outputTokens: 2000 },
      { inputTokens: 900, outputTokens: 2000 },
      { inputTokens: 900, outputTokens: 2000 },
      { inputTokens: 900, outputTokens: 2000 },
      { inputTokens: 900, outputTokens: 2000 },
      { inputTokens: 11000, outputTokens: 0 },
    ],
    baseOutputChars: 14000,
    outputCharsPerInputChar: 0,
  },
  // Sixteen at once (BIG_TEAM in lib/assistant/team.ts): 2,600 to hand out the
  // work, 1,300 each, four of them reading the web, and all sixteen read once.
  assistantTeamBig: {
    systemPromptTokens: 700,
    auxiliaryCalls: [
      { inputTokens: 1000, outputTokens: 2600 },
      { inputTokens: 36000, outputTokens: 5200 },
      { inputTokens: 11000, outputTokens: 15600 },
      { inputTokens: 24000, outputTokens: 0 },
    ],
    baseOutputChars: 14000,
    outputCharsPerInputChar: 0,
  },
  // The same with the two agents of the Basic package.
  assistantTeamBasic: {
    systemPromptTokens: 700,
    auxiliaryCalls: [
      { inputTokens: 900, outputTokens: 900 },
      { inputTokens: 5000, outputTokens: 2000 },
      { inputTokens: 900, outputTokens: 2000 },
      { inputTokens: 5000, outputTokens: 0 },
    ],
    baseOutputChars: 14000,
    outputCharsPerInputChar: 0,
  },
  // ONE AI BOX OF AN AUTOMATION'S RUN (MASTER 16, package 30): one call,
  // the box's instruction plus what the boxes above it read, answered in
  // at most RUN_MAX_TOKENS (lib/automations/runner.ts, 1,500 tokens —
  // ~6,000 characters, the ceiling, as for agentRun).
  automationStep: {
    systemPromptTokens: 400,
    auxiliaryCalls: [],
    baseOutputChars: 6000,
    outputCharsPerInputChar: 0,
  },
  // Making an automation from words, or changing one box with words: one
  // forced-tool call (lib/automations/builder.ts, at most 1,500 tokens).
  automationBuild: {
    systemPromptTokens: 900,
    auxiliaryCalls: [],
    baseOutputChars: 6000,
    outputCharsPerInputChar: 0,
  },
  // A Discord server plan from words, or one box of it changed with words:
  // one forced-tool call (lib/discord/planner.ts, at most PLAN_MAX_TOKENS,
  // 6,000 tokens — ~24,000 characters, the ceiling, since a plan of fifty
  // channels and twenty roles is what the cap allows).
  discordPlan: {
    systemPromptTokens: 1200,
    auxiliaryCalls: [],
    baseOutputChars: 24000,
    outputCharsPerInputChar: 0,
  },
  agentRun: {
    systemPromptTokens: 800,
    auxiliaryCalls: [{ inputTokens: 900, outputTokens: 900 }],
    // MAX_OUTPUT_TOKENS in lib/agents/agent-runner.ts is 3,000 — ~12,000
    // characters. Sized at the ceiling rather than the typical briefing
    // for the same reason as websiteGenerate's baseOutputChars.
    baseOutputChars: 12000,
    outputCharsPerInputChar: 2,
  },
  // simple: 1 research pass at 1,500 tokens, 1,500-token answer.
  agentRunSimple: {
    systemPromptTokens: 800,
    auxiliaryCalls: [{ inputTokens: 400, outputTokens: 1500 }],
    baseOutputChars: 6000,
    outputCharsPerInputChar: 2,
  },
  // standard: 1 research pass at 1,500 tokens, 3,000-token answer.
  agentRunStandard: {
    systemPromptTokens: 800,
    auxiliaryCalls: [{ inputTokens: 400, outputTokens: 1500 }],
    baseOutputChars: 12000,
    outputCharsPerInputChar: 2,
  },
  // deep: TWO research passes at 2,500 tokens each — the second is given
  // the first's findings, which is why its input allowance is larger —
  // and a 4,000-token answer.
  agentRunDeep: {
    systemPromptTokens: 1000,
    auxiliaryCalls: [
      { inputTokens: 600, outputTokens: 2500 },
      { inputTokens: 900, outputTokens: 2500 },
    ],
    baseOutputChars: 16000,
    outputCharsPerInputChar: 2,
  },
  // Filling a TEMPLATE's slots from the user's own sentence
  // (api/agents/templates/adopt). One small call on the smallest model:
  // read a request and a pattern, return the subject and a name. This is
  // what makes "use this one" genuinely cheaper than "build a new one"
  // rather than merely priced as if it were.
  agentTemplateFill: {
    systemPromptTokens: 500,
    auxiliaryCalls: [],
    baseOutputChars: 600,
    outputCharsPerInputChar: 0,
  },
  // Ask AI about a record (api/records/ask). The user's question is
  // short; the INPUT is dominated by the record itself, which the route
  // serialises in full and passes as inputChars. That is exactly why a
  // flat 1-credit charge was wrong here — the price has to track the
  // size of the thing being asked about, and a large record is an order
  // of magnitude more input than a chat message.
  recordAsk: {
    systemPromptTokens: 900,
    auxiliaryCalls: [],
    baseOutputChars: 1200,
    outputCharsPerInputChar: 1,
  },
  // Rewrite/expand/summarise a piece of text (api/text-actions). Output
  // scales with input almost 1:1 — "expand this" can return more than it
  // was given, so the ratio is deliberately not below 1.
  textAction: {
    systemPromptTokens: 400,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 2,
  },
  // One IOWork research step (api/iowork/device/research, 2026-12-15):
  // web searches whose results come back as input on every turn, then one
  // written answer saved as a file. The input is sized at the call site
  // for a full set of results; the answer does not grow with them. The
  // searches are priced per query through expectedWebSearches.
  // A LOGO OR GRAPHIC drawn as SVG for the computer (2026-12-18, the
  // owner's list «Δημιουργία λογοτύπων / αφισών / διαγραμμάτων»): one
  // forced-tool call whose answer is the SVG markup — a few thousand
  // characters for a logo, more for a poster or a diagram.
  // ONE DESIGN IN THE IMAGE TOOL (2026-12-19): the same forced draw_svg
  // call as ioworkGraphic, on a canvas sized for the chosen aspect.
  // MUSIC OR AN EFFECT AS A SCORE (api/audio/compose, 2026-12-19): one
  // forced write_score call; a minute of four tracks is about 800 notes,
  // some 40,000 characters of JSON.
  // A video or a film written as scenes (api/footage). The caller counts the system prompt
  // and the message into inputChars; the output is the scenes, some 650 characters each:
  // at most eight for an everyday video, and a script with some twenty shots for a film.
  footageVideo: {
    systemPromptTokens: 900,
    auxiliaryCalls: [],
    baseOutputChars: 5000,
    outputCharsPerInputChar: 0,
  },
  footageFilm: {
    systemPromptTokens: 1000,
    auxiliaryCalls: [],
    baseOutputChars: 24000,
    outputCharsPerInputChar: 0,
  },
  footageChange: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 1500,
    outputCharsPerInputChar: 0,
  },
  // What is said in a voice-over or a podcast (api/speech), line by line: five minutes are
  // some 4,200 characters, twenty some 17,000. The caller counts everything it sends.
  speechWrite: {
    systemPromptTokens: 600,
    auxiliaryCalls: [],
    baseOutputChars: 5500,
    outputCharsPerInputChar: 0,
  },
  // A montage in words (api/editing/cut): the list of its shots, whole when any of them
  // changes. The caller counts everything it sends, the small pictures too.
  videoCut: {
    systemPromptTokens: 1100,
    auxiliaryCalls: [],
    baseOutputChars: 3000,
    outputCharsPerInputChar: 0,
  },
  speechChange: {
    systemPromptTokens: 500,
    auxiliaryCalls: [],
    baseOutputChars: 600,
    outputCharsPerInputChar: 0,
  },
  // A VIDEO AS A STORYBOARD (api/video/compose, 2026-12-19): one forced
  // write_storyboard call — scenes, SVG illustrations and optional music,
  // up to about 60,000 characters of JSON.
  videoCompose: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 60000,
    outputCharsPerInputChar: 0,
  },
  // A 3D MODEL AS PARTS (api/3d/compose, 2026-12-19): one forced
  // build_model call; up to 300 parts, some 40,000 characters of JSON.
  model3d: {
    systemPromptTokens: 600,
    auxiliaryCalls: [],
    baseOutputChars: 40000,
    outputCharsPerInputChar: 0,
  },
  // A LESSON, TEST, FLASHCARDS OR STUDY PLAN (api/learn, 2026-12-20): one
  // forced write_lesson call; a 40-question test or a 26-week plan is
  // some 30,000 characters of JSON.
  // WHAT A VIDEO SHOWS (api/editing/watch, 2026-12-21): one forced
  // describe_video call over up to twelve frames; the route counts each
  // frame as 1,800 characters of input, the answer is short.
  // A MEMORY FROM ANOTHER ASSISTANT (api/memory/import, 2026-12-22): one
  // forced memory_lines call over at most 20,000 pasted characters; the
  // answer is at most forty short lines.
  // A WHITEBOARD (api/whiteboard, 2026-12-23): one forced draw_board call;
  // an edit sends the board's ideas back with the instruction. At most 60
  // ideas and their links come back.
  whiteboard: {
    systemPromptTokens: 400,
    auxiliaryCalls: [],
    baseOutputChars: 9000,
    outputCharsPerInputChar: 0,
  },
  // A DASHBOARD (api/dashboards, 2026-12-23): one forced plan_dashboard
  // call over the data's profile (never its rows); at most twelve tiles.
  dashboards: {
    systemPromptTokens: 400,
    auxiliaryCalls: [],
    baseOutputChars: 5000,
    outputCharsPerInputChar: 0,
  },
  // A SKILL DRAFTED (api/skills/draft, 2027-01-01): one forced call; a name, when, and up to fifteen steps.
  skillDraft: {
    systemPromptTokens: 350,
    auxiliaryCalls: [],
    baseOutputChars: 2500,
    outputCharsPerInputChar: 0,
  },
  // A BUSINESS READ FROM WORDS, A PHOTOGRAPH, A FILE OR A PAGE (api/business/read, 2027-01-01): one forced call; a price list is what makes it long.
  businessRead: {
    systemPromptTokens: 1_300,
    auxiliaryCalls: [],
    baseOutputChars: 3500,
    outputCharsPerInputChar: 0.25,
  },
  // A MONTH OF POSTS PLANNED, OR CHANGED WITH WORDS (api/posts/month, 2027-01-02): days in, a topic and a sentence for each out.
  postsMonth: {
    systemPromptTokens: 600,
    auxiliaryCalls: [],
    baseOutputChars: 5200,
    outputCharsPerInputChar: 0,
  },
  // TWO OTHER VERSIONS OF ONE POST (api/posts/[id]/versions, 2027-01-02).
  postVersions: {
    systemPromptTokens: 250,
    auxiliaryCalls: [],
    baseOutputChars: 2000,
    outputCharsPerInputChar: 0,
  },
  // A GOAL'S PLAN CHANGED WITH ONE SENTENCE (api/goals/plan, 2027-01-01): the steps in, a short list of changes out.
  goalChange: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 900,
    outputCharsPerInputChar: 0,
  },
  // A MESSAGE FOR A CONTACT (api/sales/[id]/message, 2027-01-01): the business and the contact in, one short message out.
  salesMessage: {
    systemPromptTokens: 300,
    auxiliaryCalls: [],
    baseOutputChars: 1100,
    outputCharsPerInputChar: 0,
  },
  // UP TO THREE PAGES OF A SCAN (api/files/[id]/scan, 2027-01-01): three pictures in, their words out.
  readScan: {
    systemPromptTokens: 300,
    auxiliaryCalls: [],
    baseOutputChars: 6_500,
    outputCharsPerInputChar: 0,
  },
  // A RECEIPT READ FROM A PHOTOGRAPH (api/finance/receipt, 2027-01-01): one picture in, one forced call of six short fields out.
  receiptRead: {
    systemPromptTokens: 750,
    auxiliaryCalls: [],
    baseOutputChars: 350,
    outputCharsPerInputChar: 0,
  },
  // A QUESTION ANSWERED ON A BUSINESS CARD (api/business/desk/ask, 2027-01-01): a page of facts in, one to three sentences out, by the smallest model. Its card's owner pays.
  cardAnswer: {
    systemPromptTokens: 300,
    auxiliaryCalls: [],
    baseOutputChars: 350,
    outputCharsPerInputChar: 0,
  },
  memoryImport: {
    systemPromptTokens: 350,
    auxiliaryCalls: [],
    baseOutputChars: 8000,
    outputCharsPerInputChar: 0,
  },
  videoWatch: {
    systemPromptTokens: 300,
    auxiliaryCalls: [],
    baseOutputChars: 6000,
    outputCharsPerInputChar: 0,
  },
  learnLesson: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 30000,
    outputCharsPerInputChar: 0,
  },
  // A CONTRACT REVIEW, COMPARISON OR CHECKLIST (api/contracts/review,
  // 2026-12-20): one forced write_review call over up to two documents;
  // the documents are the input, the findings some 20,000 characters.
  contractReview: {
    systemPromptTokens: 800,
    auxiliaryCalls: [],
    baseOutputChars: 20000,
    outputCharsPerInputChar: 0,
  },
  audioCompose: {
    systemPromptTokens: 600,
    auxiliaryCalls: [],
    baseOutputChars: 40000,
    outputCharsPerInputChar: 0,
  },
  imageDesign: {
    systemPromptTokens: 900,
    auxiliaryCalls: [],
    baseOutputChars: 9000,
    outputCharsPerInputChar: 0,
  },
  ioworkGraphic: {
    systemPromptTokens: 900,
    auxiliaryCalls: [],
    baseOutputChars: 9000,
    outputCharsPerInputChar: 0,
  },
  // PERSONAL EMAILS TO A LIST (2026-12-18): one forced-tool call that
  // writes up to MAX_LIST_EMAILS short emails from the person's file.
  ioworkEmails: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 25 * 900,
    outputCharsPerInputChar: 0,
  },
  ioworkResearch: {
    systemPromptTokens: 500,
    auxiliaryCalls: [],
    baseOutputChars: 12000,
    outputCharsPerInputChar: 0,
  },
  // Downloading a document as a PDF in ANOTHER language
  // (api/documents/[id]/pdf?lang=). The input is the whole document's
  // HTML and the output is the same HTML translated, so output tracks
  // input at about one-to-one — a Chinese translation of a Greek text is
  // shorter in characters and longer in tokens, and 1.2 covers both. The
  // dialog quotes THIS estimate before the download, which is the whole
  // point: a translation charges, and it says the amount first.
  documentTranslate: {
    systemPromptTokens: 250,
    auxiliaryCalls: [],
    baseOutputChars: 200,
    outputCharsPerInputChar: 1.2,
  },
  // Weekly Reflection (api/reflection/generate). The input is a whole
  // week of the user's activity, assembled by the route, so like
  // recordAsk it is the context and not the prompt that sets the cost.
  weeklyReflection: {
    systemPromptTokens: 1200,
    auxiliaryCalls: [],
    baseOutputChars: 3000,
    outputCharsPerInputChar: 1,
  },
  // Mapping a spreadsheet's columns (api/import/csv/analyse). The model
  // sees the HEADERS and a dozen sample rows, never the whole file, so
  // the input is bounded by the sample and not by the upload — a 5,000-
  // row file and a 20-row file cost the same to map, which is why this
  // profile does not scale with the file size.
  importMap: {
    systemPromptTokens: 1800,
    auxiliaryCalls: [],
    baseOutputChars: 1200,
    outputCharsPerInputChar: 0,
  },
  // Extracting entries from pasted text (api/import/paste). The output
  // genuinely scales with the input here — a longer business plan
  // contains more entries — so unlike the mapper this one is
  // proportional.
  importPaste: {
    systemPromptTokens: 1800,
    auxiliaryCalls: [],
    baseOutputChars: 800,
    outputCharsPerInputChar: 1,
  },
  // Phrasing findings the detectors already computed
  // (api/insights/generate). Small and bounded: the model is handed a
  // handful of facts and asked for grammar, so the cost is set by the
  // number of findings and not by how much data they were computed from.
  insightNarrate: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 1500,
    outputCharsPerInputChar: 1,
  },
  // Ask my documents (api/files/ask). Like recordAsk, the question is
  // short and the INPUT is everything — the route passes the selected
  // documents' text as inputChars, and a 200-page contract is three
  // orders of magnitude more input than the question about it. This is
  // the profile where a flat price would be most obviously wrong.
  fileAsk: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 1500,
    // The answer does NOT grow with the documents — a question about a
    // 300-page manual has the same length answer as one about a memo.
    // Charging output proportional to input here would quote a user
    // hundreds of credits for a two-sentence reply.
    outputCharsPerInputChar: 0,
  },
  // One Deep Research run (api/research/process). The most expensive
  // single action in the product, and the only one whose estimate has to
  // be shown and confirmed before it starts.
  //
  // The shape: one planning call, then one call PER research question
  // that runs web searches, then one synthesis call over everything the
  // searches returned. The per-question calls are modelled as auxiliary
  // calls at the CEILING number of questions, not the typical one,
  // because this profile sizes a hold — and RESEARCH_MAX_QUESTIONS in
  // lib/research/research.ts is 6.
  deepResearch: {
    systemPromptTokens: 1600,
    auxiliaryCalls: [
      // Planning: small in, a list of questions out.
      { inputTokens: 900, outputTokens: 600 },
      // Six research passes. Each re-sends the topic and gets back a
      // summary of what its searches found; the searches themselves are
      // priced separately per query through expectedWebSearches, since
      // Anthropic bills those per search rather than per token.
      { inputTokens: 1500, outputTokens: 2500 },
      { inputTokens: 1500, outputTokens: 2500 },
      { inputTokens: 1500, outputTokens: 2500 },
      { inputTokens: 1500, outputTokens: 2500 },
      { inputTokens: 1500, outputTokens: 2500 },
      { inputTokens: 1500, outputTokens: 2500 },
    ],
    // The synthesis call's own output: a full report.
    baseOutputChars: 16000,
    outputCharsPerInputChar: 1,
  },
  // One section of a finished report, changed (api/research/[id]/edit). One
  // call and no search: the report, its findings and the change go up —
  // lib/research/stage.ts's sectionEditChars counts them, for the screen and
  // the route alike — and a section of a few paragraphs comes back.
  researchSection: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 900,
    outputCharsPerInputChar: 0.05,
  },
  // Reading a dataset's PROFILE and saying what it means
  // (api/data-analysis/[id]/analyse). The model never sees a row — it is
  // handed the column types, the statistics and the correlations that
  // lib/data-analysis/profile.ts computed, plus a handful of sample rows
  // for flavour. So the input is bounded by the number of COLUMNS, not by
  // the size of the upload: a 50,000-row file and a 200-row file with the
  // same columns cost the same to analyse, which is the honest shape for
  // a price and the reason this profile does not scale with rows.
  dataAnalyse: {
    systemPromptTokens: 1600,
    auxiliaryCalls: [],
    baseOutputChars: 4000,
    outputCharsPerInputChar: 1,
  },
  // One question about a dataset (api/data-analysis/[id]/ask). The
  // question is short; the context is the profile again. The ANSWER does
  // not grow with the file — "which region sold most" is one sentence
  // whatever the row count — so output does not scale with input, for the
  // same reason fileAsk's does not.
  dataQuestion: {
    systemPromptTokens: 1400,
    auxiliaryCalls: [],
    baseOutputChars: 1200,
    outputCharsPerInputChar: 0,
  },
  // «Τα δικά μου» (api/my-stuff/ask) — one question over a bounded set of
  // the account's own rows (lib/my-stuff/ask-context.ts, MAX_CONTEXT_CHARS).
  // The INPUT the call site passes is that rendered context plus the
  // question, so it already reflects how many rows were actually read —
  // SAME SHAPE AS dataQuestion, for the same reason: the answer is a
  // sentence or two about what was found, not a document, so output does
  // not scale with how much context the question happened to read.
  myStuffAsk: {
    systemPromptTokens: 1400,
    auxiliaryCalls: [],
    baseOutputChars: 900,
    outputCharsPerInputChar: 0,
  },
  // Connect by address (api/mcp/[id]/run): one request in words and one
  // app's tool list in, ONE forced tool call out (a tool name and its
  // arguments). The input is the rendered tool list plus the request, so it
  // already reflects how large the app's list was; the answer is a few
  // hundred characters whatever the input, the same shape as myStuffAsk.
  mcpAsk: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 700,
    outputCharsPerInputChar: 0,
  },
  // One coding operation (api/coding/run): generate, explain, find bugs,
  // convert or write tests.
  //
  // OUTPUT SCALES WITH INPUT ABOVE 1, and that is not padding. Two of the
  // five operations RE-EMIT the input: converting a file to another
  // language returns something the same size or larger, and "write tests
  // for this" reliably returns more code than it was given. A ratio at or
  // below 1 would under-reserve exactly the two operations people use on
  // their longest files.
  codeAssist: {
    systemPromptTokens: 1200,
    auxiliaryCalls: [],
    baseOutputChars: 1500,
    outputCharsPerInputChar: 2,
  },
  // A change over a project's files (api/coding/change, the switch
  // "coding-stage"). The caller counts the system prompt and every file it
  // sends into inputChars. What comes back is pieces to replace and not
  // whole files, so it hardly grows with what was sent.
  codeChange: {
    systemPromptTokens: 400,
    auxiliaryCalls: [],
    baseOutputChars: 4000,
    outputCharsPerInputChar: 0.03,
  },
  // One presentation deck (api/presentations/generate) — V5 #21. One
  // forced-tool call that returns every slide; no auxiliary call, because
  // the deck's own first slide restates the brief and the person sees the
  // whole result before anything else is spent.
  //
  // THE INPUT IS NOT THE BRIEF. A deck's cost is set by how many slides
  // were asked for, not by how long the description is: a two-line brief
  // for twenty slides costs ten times a two-line brief for two, and an
  // estimator that read the brief alone would hold the same amount for
  // both. So the call site passes deckEstimateInputChars() from
  // lib/presentations/deck.ts — the brief's own characters plus
  // SLIDE_OUTPUT_CHARS (1,000) per slide asked for — and the ratio of 1
  // turns each slide's allowance back into expected output.
  //
  // That prices the per-slide allowance on BOTH sides of the call: as
  // output (correct — that is what a slide is) and once more as input
  // (an over-statement, since the brief is the only real input). At
  // Sonnet's 3:15 input:output rate the over-statement is a fifth of the
  // output figure, and it is in the safe direction: the hold is released
  // at settlement, and a hold that is short is the failure a hold exists
  // to prevent. The system prompt is measured, not guessed: the rules +
  // conduct + checklist block is ~7,100 characters.
  presentationGenerate: {
    systemPromptTokens: 1800,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 1,
  },
  // ONE CHANGE TO A DECK THAT EXISTS (api/presentations/[id]/edit),
  // added 2026-09-27 so that a deck which came back almost right is a
  // sentence rather than a second generation paid for in full.
  //
  // ITS SHAPE IS NOT presentationGenerate'S, and the difference is the
  // input. A generation sends a brief; an edit sends the WHOLE DECK
  // BACK — every slide's title, bullets, notes and imageQuery — plus the
  // sentence asking for the change. So the call site passes
  // deckEditEstimateInputChars(): the deck's own rendered characters
  // plus the instruction, both of which are real input rather than the
  // per-slide allowance the generator over-states on purpose.
  //
  // The OUTPUT is the same deck again, so the ratio is taken from what
  // was sent rather than from a per-slide allowance: a twelve-slide deck
  // comes back as twelve slides whatever the instruction says, and a
  // ratio of 1 on an input that already IS the deck is the honest
  // statement of that. baseOutputChars covers the title and the shape
  // around the slides.
  //
  // The system prompt is the same one the generator uses — same rules,
  // same conduct block, same checklist — so the token figure is
  // presentationGenerate's, not a second guess at the same string.
  presentationEdit: {
    systemPromptTokens: 1800,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 1,
  },
  // A DOCUMENT FROM A DESCRIPTION (api/documents/generate) — MASTER 16,
  // package 14. The deck's shape: one forced-tool call whose output is the
  // whole document, so the call site passes docEstimateInputChars() from
  // lib/documents/writer.ts — the description and the records plus
  // DOC_OUTPUT_ALLOWANCE_CHARS (9,000, a long two-page document) — and the
  // ratio of 1 turns the allowance into expected output. Over-stated on
  // the input side in the same safe direction as the deck. The system
  // prompt is rules + conduct + checklist, the size of the deck's.
  documentGenerate: {
    systemPromptTokens: 1500,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 1,
  },
  // A SHEET BUILT OR CHANGED IN WORDS (api/sheets/build, 2026-12-17): the
  // sheet as it is goes up (capped at 3,000 cells), and the cells to set
  // come back — up to a whole new table. The call site passes the sheet
  // and the words plus a 12,000-character allowance for a full answer.
  sheetBuild: {
    systemPromptTokens: 700,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 1,
  },
  // THE WHOLE DOCUMENT CHANGED (api/documents/[id]/edit, no block): the
  // document goes up and comes back, presentationEdit's shape.
  documentEdit: {
    systemPromptTokens: 1500,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 1,
  },
  // ONE BLOCK CHANGED: the whole document goes up, so the words fit; one
  // block comes back, at most a paragraph (MAX_PARAGRAPH_CHARS, 2,000) —
  // so the output does not grow with the document.
  documentBlockEdit: {
    systemPromptTokens: 1500,
    auxiliaryCalls: [],
    baseOutputChars: 2200,
    outputCharsPerInputChar: 0,
  },
  // ONE TRANSLATED PARAGRAPH, CHANGED BY WORDS (the standalone Translate
  // tool, package 3, 2026-10-24): only that paragraph and the instruction
  // are sent — not the whole translation, which stays in the browser
  // rather than a stored row until package 8 — so this is sized the same
  // as documentBlockEdit's single paragraph rather than the whole-document
  // weight documentEdit carries.
  textTranslateEdit: {
    systemPromptTokens: 300,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 1,
  },
  // GAMES (MASTER 16, package 26; api/games and api/games/[id]). Each
  // call site passes EVERY character it sends — the system prompt and the
  // message (lib/games/game-plan.ts) — so systemPromptTokens is only the
  // tool schema's few lines. The plan is five boxes of at most 600
  // characters and a title; one box is one box; a written game is held
  // at the most the prompt allows (30,000 characters); a change sends the
  // whole game up and gets the whole game back, so its output tracks its
  // input one to one.
  gamePlan: {
    systemPromptTokens: 100,
    auxiliaryCalls: [],
    baseOutputChars: 3200,
    outputCharsPerInputChar: 0,
  },
  gameBoxEdit: {
    systemPromptTokens: 100,
    auxiliaryCalls: [],
    baseOutputChars: 700,
    outputCharsPerInputChar: 0,
  },
  gameWrite: {
    systemPromptTokens: 100,
    auxiliaryCalls: [],
    baseOutputChars: 30000,
    outputCharsPerInputChar: 0,
  },
  gameChange: {
    systemPromptTokens: 100,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 1,
  },
  // APPS (api/apps and api/apps/[id]; lib/apps/charge.ts), 2026-10-24.
  // The caller counts the system prompt into inputChars itself — the
  // page hands the screen its length so the hint and the hold count the
  // same characters (lib/apps/app-plan.ts planInputChars) — so
  // systemPromptTokens is only the tool schema's lines, as Games has it.
  //
  // The output is a DEFINITION, not prose: a plan of at most six
  // collections with twelve fields each, eight screens and four
  // notifications, written as JSON. Measured 2026-10-24 against the
  // five templates of κομμάτι 9 rendered through lib/apps/app-plan.ts's
  // own tool schema, the largest came to about 2,600 characters, so
  // 3,000 covers the top of that with room. A box change returns one
  // box's slice, which is the data box at its largest — about half.
  appPlan: {
    systemPromptTokens: 150,
    auxiliaryCalls: [],
    baseOutputChars: 3000,
    outputCharsPerInputChar: 0,
  },
  appBoxEdit: {
    systemPromptTokens: 150,
    auxiliaryCalls: [],
    baseOutputChars: 1500,
    outputCharsPerInputChar: 0,
  },
  // REBUILD (api/rebuild and api/rebuild/[id]; lib/rebuild/charge.ts), the
  // same four steps as Games with the same shape: each call site passes
  // EVERY character it sends (the system prompt and the message), so
  // systemPromptTokens is only the tool schema's few lines. The plan is
  // four boxes of at most 700 characters and a title; one box is one box;
  // a written app is held at the most the prompt allows (40,000
  // characters); a change sends the whole app up and gets the whole app
  // back, so its output tracks its input one to one.
  // Κομμάτι 2, 2026-10-29: the capabilities step, before the plan — a
  // handful of short labels, cheaper than the plan itself.
  rebuildFeatures: {
    systemPromptTokens: 100,
    auxiliaryCalls: [],
    baseOutputChars: 500,
    outputCharsPerInputChar: 0,
  },
  rebuildPlan: {
    systemPromptTokens: 100,
    auxiliaryCalls: [],
    baseOutputChars: 3000,
    outputCharsPerInputChar: 0,
  },
  // Κομμάτι 3, 2026-10-29: the «App logic» phase — Apps' own planner
  // (lib/apps/app-call.ts), called as a library; its system prompt is
  // Apps' own (longer than Rebuild's few-line tool schema), its own
  // structured definition is the output, typically compact JSON-shaped
  // text, smaller than the four-box plan it feeds.
  rebuildAppLogic: {
    systemPromptTokens: 250,
    auxiliaryCalls: [],
    baseOutputChars: 1800,
    outputCharsPerInputChar: 0,
  },
  rebuildBoxEdit: {
    systemPromptTokens: 100,
    auxiliaryCalls: [],
    baseOutputChars: 800,
    outputCharsPerInputChar: 0,
  },
  rebuildBuild: {
    systemPromptTokens: 100,
    auxiliaryCalls: [],
    baseOutputChars: 40000,
    outputCharsPerInputChar: 0,
  },
  rebuildChange: {
    systemPromptTokens: 100,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 1,
  },
  // One set of social posts (api/posts/generate) — V5 #22. The same
  // shape as presentationGenerate: one forced-tool call, and the cost is
  // set by WHICH platforms were asked for rather than by the brief, so
  // the call site passes postsEstimateInputChars() — the brief plus each
  // platform's own output allowance (lib/posts/platforms.ts) — and the
  // ratio of 1 turns the allowance back into expected output. Over-stated
  // on the input side by the same argument as the deck, in the same safe
  // direction. The system prompt is measured: rules + conduct + checklist
  // is ~6,000 characters.
  postsGenerate: {
    systemPromptTokens: 1500,
    auxiliaryCalls: [],
    baseOutputChars: 200,
    outputCharsPerInputChar: 1,
  },
  // ONE CALL, AND THE INPUT IS THE WHOLE TRANSCRIPT — which is why this
  // profile's output ratio is the smallest in the table. Seventeen
  // minutes of speech is roughly 15,000 characters in; a summary plus a
  // handful of actions is a few hundred out. A ratio anywhere near 1
  // would price a meeting as though it were rewritten rather than read.
  //
  // The system prompt is measured, not guessed: lib/meetings/
  // meeting-analysis.ts systemPrompt() is ~1,100 characters of rules,
  // which is ~275 tokens; 400 leaves room for the language name and for
  // the rules growing a line.
  meetingAnalyse: {
    systemPromptTokens: 400,
    auxiliaryCalls: [],
    baseOutputChars: 400,
    outputCharsPerInputChar: 0.06,
  },
  // One question about ONE already-transcribed meeting (api/meetings/[id]/
  // ask, Κομμάτι 6). SAME SHAPE AS dataQuestion/myStuffAsk: the input is
  // the transcript again, sized the same way meetingAnalyse's own estimate
  // is, but the answer is a sentence or two whatever the transcript's
  // length — output does not scale with input, for the same reason.
  meetingAsk: {
    systemPromptTokens: 350,
    auxiliaryCalls: [],
    baseOutputChars: 900,
    outputCharsPerInputChar: 0,
  },
} as const;

export type ActionProfileKey = keyof typeof ACTION_PROFILES;

/**
 * Convenience wrapper: estimate a known action from its user input size
 * alone. Used by both the client (to display the estimate) and the server
 * (to size the reservation), so the two can never disagree.
 */
export function estimateForAction(
  action: ActionProfileKey,
  params: {
    model: string;
    inputChars: number;
    imageCount?: number;
    expectedWebSearches?: number;
    /** The user's plan slug — lets the estimate resolve the same
     *  per-feature/per-plan margin the settlement will apply. Omitted,
     *  the estimate uses the general multiplier, which under-reserves on
     *  plans with a higher margin — so server call sites pass it. */
    planSlug?: string | null;
  },
  config: PricingConfig,
  effectiveCreditPriceEur?: number,
  marginMultiplier?: number
): CostEstimate {
  const profile = ACTION_PROFILES[action];
  const margin =
    marginMultiplier ??
    resolveMarginFor(ACTION_TO_FEATURE[action] ?? null, params.planSlug ?? null, config).margin;
  return estimateActionCost(
    {
      model: params.model,
      inputChars: params.inputChars,
      imageCount: params.imageCount,
      systemPromptTokens: profile.systemPromptTokens,
      auxiliaryCalls: [...profile.auxiliaryCalls],
      expectedOutputChars:
        profile.baseOutputChars + params.inputChars * profile.outputCharsPerInputChar,
      expectedWebSearches: params.expectedWebSearches,
      continuationRounds: "continuationRounds" in profile ? profile.continuationRounds : 0,
    },
    config,
    effectiveCreditPriceEur,
    margin
  );
}
