import type { PlanSlug } from "@/lib/billing/plans";
import {
  MARGIN_MULTIPLIER_MIN,
  MARGIN_MULTIPLIER_MAX,
  resolvePricingConfig,
  type PricingConfig,
} from "@/lib/billing/pricing-config";

// Margin POLICY: which multiplier a given settlement uses, beyond the
// single global CREDIT_MARGIN_MULTIPLIER.
//
// Two independent override axes, both env-tunable without a deploy:
//
//   per FEATURE  CREDIT_MARGIN_<FEATURE>   e.g. CREDIT_MARGIN_DEEP_RESEARCH=8
//   per PLAN     CREDIT_MARGIN_<PLAN>      e.g. CREDIT_MARGIN_FREE=6
//
// THE COMBINATION RULE, stated once and enforced in resolveMarginFor:
//
//   applied = max(general, plan margin, feature override)
//   and never below MARGIN_MULTIPLIER_MIN (4).
//
// max(), not "feature beats plan" or vice versa: each axis exists to
// guarantee a floor (a feature that must earn more; a plan that must earn
// more), and taking anything but the highest floor would let one override
// silently cancel the other's guarantee. The same reasoning as
// effectiveCreditPriceEurForAccount taking the MINIMUM price: always
// combine in the direction that cannot under-charge.
//
// Values outside [4, 10] are ignored with a warning and the general
// default used instead — same policy as CREDIT_MARGIN_MULTIPLIER itself:
// below 4 can lose money, above 10 is almost certainly a typo, and a
// silent clamp would look like the setting worked.

/**
 * Per-plan margin DEFAULTS — these apply even with no env set.
 *
 * EVERY PAID PLAN IS 5, and the reason is the combined ceiling rather than
 * anything about the plans themselves.
 *
 * The credit subsystem's worst case is exactly 1/M of revenue. At M = 4
 * that is 25% — the WHOLE ceiling — which leaves nothing at all for the
 * free quotas that also spend real Anthropic money outside credits. That
 * is not a theoretical objection: Professional and Ultimate sat at M = 4
 * while free chat burned a further 18.8%, for a combined 43.8% and a real
 * margin of 2.28x against a stated 4x target.
 *
 * M = 5 hands the credit half exactly 20% and leaves 5% for the quota
 * registry (see DECLARED_ALLOWANCE_SHARES in lib/billing/ceiling.ts).
 * 20 + 5 = 25, and scripts/tests/combined-ceiling.test.mjs fails the build
 * if that ever stops adding up.
 *
 * Free stays at 6, higher than the paid plans rather than lower: it has no
 * revenue to take a share of, so its allowance is a flat acquisition cost
 * and a higher multiplier makes that cost smaller. Lowering it to 5 for
 * symmetry would have INCREASED what the free tier spends.
 */
export const PLAN_MARGIN_DEFAULTS: Record<PlanSlug, number> = {
  free: 6,
  starter: 5,
  growth: 5,
  professional: 5,
  ultimate: 5,
  enterprise: 5,
};

const PLAN_MARGIN_ENV_KEYS: Record<PlanSlug, string> = {
  free: "CREDIT_MARGIN_FREE",
  starter: "CREDIT_MARGIN_STARTER",
  growth: "CREDIT_MARGIN_GROWTH",
  professional: "CREDIT_MARGIN_PROFESSIONAL",
  ultimate: "CREDIT_MARGIN_ULTIMATE",
  enterprise: "CREDIT_MARGIN_ENTERPRISE",
};

/**
 * Related settlement feature strings that share one documented env var —
 * so CREDIT_MARGIN_CHAT covers both the paid and the free-allowance
 * settlement rows, and CREDIT_MARGIN_WEBSITE_GENERATE covers the pre-check
 * route as well as the worker. An exact per-feature key
 * (CREDIT_MARGIN_<FEATURE, uppercased>) always wins over the group key, so
 * every individual feature stays tunable.
 */
export const FEATURE_MARGIN_GROUPS: Record<string, string> = {
  chat_message: "CREDIT_MARGIN_CHAT",
  chat_free: "CREDIT_MARGIN_CHAT",
  // A question from a program of somebody's own (lib/api/answer.ts): the estimate is Chat's, and the charge is Chat's too.
  api_ask: "CREDIT_MARGIN_CHAT",
  website_generate: "CREDIT_MARGIN_WEBSITE_GENERATE",
  website_generate_precheck: "CREDIT_MARGIN_WEBSITE_GENERATE",
  deep_research: "CREDIT_MARGIN_DEEP_RESEARCH",
  research_plan: "CREDIT_MARGIN_DEEP_RESEARCH",
  agent_run: "CREDIT_MARGIN_AGENT_RUN",
  // The Assistant's team is agents working, priced as agents working.
  assistant_team: "CREDIT_MARGIN_AGENT_RUN",
  scheduled_agent_run: "CREDIT_MARGIN_AGENT_RUN",
  // The clarifying-questions pre-check rounds, split out of their parent
  // feature so a €0.001 row and a €0.03 row stop being averaged together
  // (see lib/jobs/handlers/agent-build.ts). Grouped back onto the parent's
  // env var so tuning a feature's margin still means one variable, not
  // one per round.
  agent_build_precheck: "CREDIT_MARGIN_AGENT_BUILD",
  create_precheck: "CREDIT_MARGIN_CREATE",
};

export function featureMarginEnvKeys(feature: string): string[] {
  const exact = `CREDIT_MARGIN_${feature.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;
  const group = FEATURE_MARGIN_GROUPS[feature];
  return group && group !== exact ? [exact, group] : [exact];
}

// Warned once per (variable, value) per process — margin envs are read on
// every settlement, and a misconfigured one would otherwise write the same
// line thousands of times.
const warned = new Set<string>();

function readMarginEnv(
  variable: string,
  env: Record<string, string | undefined>
): number | null {
  const raw = env[variable];
  if (raw === undefined || raw.trim() === "") return null;
  const parsed = Number(raw);
  const key = `${variable}=${raw}`;
  if (!Number.isFinite(parsed)) {
    if (!warned.has(key)) {
      warned.add(key);
      // eslint-disable-next-line no-console
      console.warn(`[margin-policy] ${variable}="${raw}" ignored (not a finite number) — using the general margin.`);
    }
    return null;
  }
  if (parsed < MARGIN_MULTIPLIER_MIN || parsed > MARGIN_MULTIPLIER_MAX) {
    if (!warned.has(key)) {
      warned.add(key);
      // eslint-disable-next-line no-console
      console.warn(
        `[margin-policy] ${variable}="${raw}" ignored (outside the allowed range ` +
          `${MARGIN_MULTIPLIER_MIN}-${MARGIN_MULTIPLIER_MAX}) — using the general margin.`
      );
    }
    return null;
  }
  return parsed;
}

export type MarginSource = "general" | "plan" | "feature";

export type MarginResolution = {
  /** The multiplier settlement actually applies. */
  margin: number;
  /** Which axis produced the winning value. */
  source: MarginSource;
  /** The inputs, for the cost log — so a row explains its own multiplier. */
  general: number;
  planMargin: number | null;
  planMarginFromEnv: boolean;
  featureMargin: number | null;
};

function isPlanSlug(slug: string): slug is PlanSlug {
  return slug in PLAN_MARGIN_DEFAULTS;
}

/**
 * The one place the combination rule lives. Settlement AND estimation both
 * call this, so the multiplier a user is quoted and the one they are
 * charged come out of one function rather than two formulas.
 *
 * THEY CAN STILL DIFFER, AND ONLY IN ONE WAY. This function reads
 * `env` — the per-feature, per-plan CREDIT_MARGIN_* overrides — through a
 * DEFAULT PARAMETER, and estimation calls it from the browser, where
 * `process.env` holds only the NEXT_PUBLIC_ variables. So an operator who
 * sets CREDIT_MARGIN_<FEATURE>_<PLAN> moves the charge and not the
 * estimate. That is accepted: the estimate is an estimate, settlement
 * charges the measured cost of every sub-call and releases the rest of
 * the hold. It is written down rather than implied because the sentence
 * above used to end "cannot drift apart", which was the stronger claim
 * and the wrong one — scripts/tests/client-env-reach.test.mjs holds the
 * accepted version, with what a browser reads instead.
 */
export function resolveMarginFor(
  feature: string | null | undefined,
  planSlug: string | null | undefined,
  config?: PricingConfig,
  env: Record<string, string | undefined> = process.env
): MarginResolution {
  const c = config ?? resolvePricingConfig();
  const general = c.marginMultiplier;

  let planMargin: number | null = null;
  let planMarginFromEnv = false;
  if (planSlug && isPlanSlug(planSlug)) {
    const fromEnv = readMarginEnv(PLAN_MARGIN_ENV_KEYS[planSlug], env);
    planMarginFromEnv = fromEnv !== null;
    planMargin = fromEnv ?? PLAN_MARGIN_DEFAULTS[planSlug];
  }

  let featureMargin: number | null = null;
  if (feature) {
    for (const key of featureMarginEnvKeys(feature)) {
      const value = readMarginEnv(key, env);
      if (value !== null) {
        featureMargin = value;
        break;
      }
    }
  }

  // max() of everything present, floored at the business minimum. The
  // floor is belt-and-braces: every input is already validated ≥ 4, so it
  // only matters if a future edit weakens one of the inputs.
  let margin = Math.max(general, MARGIN_MULTIPLIER_MIN);
  let source: MarginSource = "general";
  if (planMargin !== null && planMargin > margin) {
    margin = planMargin;
    source = "plan";
  }
  // `>=` so an explicit feature override wins the tie for attribution —
  // the applied number is identical either way.
  if (featureMargin !== null && featureMargin >= margin) {
    margin = featureMargin;
    source = "feature";
  }

  return { margin, source, general, planMargin, planMarginFromEnv, featureMargin };
}

/**
 * Maps ACTION_PROFILES keys (what estimation sites know) onto settlement
 * feature strings (what the margin env vars are named after), so an
 * estimate resolves the same multiplier its settlement will.
 */
export const ACTION_TO_FEATURE: Record<string, string> = {
  websiteGenerate: "website_generate",
  websiteEdit: "website_edit",
  chatMessage: "chat_message",
  createAnything: "create_anything",
  missionPlan: "mission_plan",
  transitionDetect: "transition_detect",
  createStudioDetect: "create_studio_detect",
  automationCreate: "automation_run",
  // Package 30: both settle under the same feature as every automation.
  automationStep: "automation_run",
  automationBuild: "automation_run",
  // The Discord directive (2026-11-05): a server plan, and one box changed.
  discordPlan: "discord_plan",
  agentBuild: "agent_build",
  agentRun: "agent_run",
  assistantTeam: "assistant_team",
  assistantTeamBasic: "assistant_team",
  assistantTeamBig: "assistant_team",
  // Voice. Both settle under one feature so CREDIT_MARGIN_VOICE governs
  // speech in and speech out together — they are the same product
  // decision, and a per-direction key would let one drift.
  voiceTranscribe: "voice",
  voiceSpeak: "voice",
  // The meeting's TRANSCRIPTION settles under "voice" — same provider,
  // same seconds, same meter. Reading the transcript is a separate model
  // call with its own cost shape, so it gets its own key rather than
  // being folded into a margin that was decided about speech.
  meetingAnalyse: "meeting_analyse",
  // A follow-up question about the SAME meeting (Κομμάτι 6) settles under
  // the SAME feature key as reading it in the first place — the same
  // reason dataQuestion shares data_analysis with dataAnalyse rather than
  // getting its own key the way myStuffAsk does: this is a follow-up on
  // one resource already billed under this key, not a standalone tool.
  meetingAsk: "meeting_analyse",
  // Its own key, not folded into document_translate: a single-paragraph
  // edit costs a fraction of a whole translation, and a shared margin key
  // would let that mismatch hide inside one number.
  textTranslateEdit: "text_translate_edit",
  // The three depth tiers settle under the SAME feature as the untiered
  // profile, so CREDIT_MARGIN_AGENT_RUN still governs all of them — a
  // per-tier margin key would let one tier quietly drop below the floor
  // while the feature it belongs to looked configured.
  agentRunSimple: "agent_run",
  agentRunStandard: "agent_run",
  agentRunDeep: "agent_run",
  // Adopting a template is a build, not a run: it produces an agent.
  agentTemplateFill: "agent_build",
  recordAsk: "ask_ai_record",
  textAction: "text_action",
  // IOWork's research step: its own key, priced on searches as well as tokens.
  ioworkResearch: "iowork_research",
  // A logo or graphic IOWork draws as SVG (and PNG) for the computer.
  ioworkGraphic: "iowork_graphic",
  // A design drawn as SVG in the Image tool, without an image provider.
  imageDesign: "image_design",
  // Music or a sound effect written as a score, played in the browser.
  audioCompose: "audio_compose",
  // A lesson, test, flashcards or study plan written as data in Learn.
  learnLesson: "learn_lesson",
  // What a person's own video shows, read from its frames in Editing.
  videoWatch: "video_watch",
  // A memory brought from another assistant, read into lines to review.
  memoryImport: "memory_import",
  // A skill written from words or from a conversation, or changed with words.
  skillDraft: "skill_draft",
  businessRead: "business_read",
  // A business put into other languages (2027-01-01, lib/business/other-languages.ts).
  businessTranslate: "business_translate",
  // A MONTH OF POSTS PLANNED, OR CHANGED WITH WORDS (api/posts/month, 2027-01-02): days in, a topic and a sentence for each out.
  postsMonth: "posts_generate",
  // TWO OTHER VERSIONS OF ONE POST (api/posts/[id]/versions, 2027-01-02).
  postVersions: "posts_generate",
  // A goal's plan, changed with a sentence (2027-01-01, lib/goals/change.ts).
  goalChange: "mission_change",
  // A message for a contact (2027-01-01, lib/sales/write-message.ts).
  salesMessage: "sales_message",
  // The pages of a scan (2027-01-01, lib/files/scan-read.ts).
  readScan: "file_scan",
  // A receipt, read from a photograph into the finances (2027-01-01, lib/finance/receipt-read.ts).
  receiptRead: "business_receipt",
  // A customer's question, answered on a business card (2027-01-01, lib/business/desk-answer.ts).
  cardAnswer: "business_answer",
  // A whiteboard drawn or changed from words.
  whiteboard: "whiteboard",
  // A dashboard planned from a table's profile.
  dashboards: "dashboards",
  // A contract read, compared or checked in Contracts.
  contractReview: "contract_review",
  // A 3D model built from shapes, shown and exported in the browser.
  model3d: "model_3d",
  // A video written as a storyboard, drawn and recorded in the browser.
  videoCompose: "video_compose",
  // Videos and films shot by shot: writing the scenes is one decision, whichever tool asks
  // (a clip itself is charged as video_clip, lib/footage/make.ts).
  footageVideo: "footage_write",
  footageFilm: "footage_write",
  footageChange: "footage_write",
  // What is said in Audio, written; the voices themselves are charged as speech (lib/footage/speak.ts).
  speechWrite: "speech_write",
  videoCut: "video_cut",
  speechChange: "speech_write",
  // Personal emails to a list IOWork opens in the computer's mail app.
  ioworkEmails: "iowork_emails",
  // A PDF download translated into another language: its own feature so
  // the cost log and the margin report can see it apart from the in-editor
  // text actions, and CREDIT_MARGIN_DOCUMENT_TRANSLATE can govern it.
  documentTranslate: "document_translate",
  weeklyReflection: "weekly_reflection",
  importMap: "import_map",
  importPaste: "import_paste",
  insightNarrate: "insight_narrate",
  fileAsk: "file_ask",
  deepResearch: "deep_research",
  researchSection: "deep_research",
  // V4 #19. Both settle under ONE feature, so CREDIT_MARGIN_DATA_ANALYSIS
  // governs the first pass and every follow-up question together — they
  // are the same product decision, and a per-call key would let the
  // cheap one drift below the floor while the feature looked configured.
  dataAnalyse: "data_analysis",
  dataQuestion: "data_analysis",
  // V4 #20.
  codeAssist: "code_assist",
  codeChange: "code_assist",
  // «Τα δικά μου», 2026-10-22: one question over the account's own rows.
  myStuffAsk: "my_stuff_ask",
  // Connect by address, 2026-10-26: the model call that turns a request
  // into one tool call of the person's own app. The app's call is free.
  mcpAsk: "mcp_ask",
  // V5 #21.
  presentationGenerate: "presentation_generate",
  // V5 #22.
  postsGenerate: "posts_generate",
  // MASTER 16, package 14: a written document and both kinds of change to
  // one settle as two features, so a margin can be set on writing apart
  // from changing.
  documentGenerate: "document_generate",
  sheetBuild: "sheet_build",
  documentEdit: "document_edit",
  documentBlockEdit: "document_edit",
  // MASTER 16, package 26: making a game (its plan, then the game) and
  // changing one (a box, or the written game) settle as two features, as
  // the document writer's do.
  gamePlan: "game_generate",
  gameWrite: "game_generate",
  gameBoxEdit: "game_edit",
  gameChange: "game_edit",
  // APPS, 2026-10-24: planning an app and changing one of its four
  // boxes are the same product decision — both are the planner, and the
  // box change is the smaller half of it — so they settle as one
  // feature rather than two that could be priced apart by accident.
  appPlan: "app_generate",
  appBoxEdit: "app_generate",
  // Rebuild, 2026-10-27: planning and writing an app settle as one
  // feature, changing it as another, the way Games does.
  rebuildFeatures: "rebuild_generate",
  rebuildAppLogic: "rebuild_generate",
  rebuildPlan: "rebuild_generate",
  rebuildBuild: "rebuild_generate",
  rebuildBoxEdit: "rebuild_edit",
  rebuildChange: "rebuild_edit",
};
