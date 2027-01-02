import { NextResponse } from "next/server";
import { withGreekKeyboardNote } from "@/lib/text/greek-keyboard";
import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { ANSWER_BLOCKS_INSTRUCTION } from "@/lib/chat/answer-blocks";
import { loadSkills } from "@/lib/skills/load";
import { worthASkill } from "@/lib/skills/worth";
import { SkillMark, namedSkill, skillsInstruction, skillsToShow } from "@/lib/skills/use";
import { isFeatureOn } from "@/lib/flags/flags";
import { giveReady } from "@/lib/ready/give";
import { mayKeep, readyKey, staysTrue } from "@/lib/ready/key";
import { countReady, findReady, keepReady } from "@/lib/ready/store";
import { readChatAttachments, parseStoredAttachments, conversationAttachments } from "@/lib/chat/attachment-types";
import { loadAttachmentContent, attachmentInputChars, isMissingColumn, conversationCarriesFiles } from "@/lib/chat/attachments";
import { memoryCitationInstruction, MemoryMarkerHoldback, takeMemoryMarker, citedMemories, MEMORY_MARK_OPEN } from "@/lib/chat/memory-citations";
import { loadDeepDive } from "@/lib/ai/deep-dive-load";
import {
  summariseProvenance,
  provenanceBriefing,
  hasProvenance,
  type Provenance,
} from "@/lib/chat/provenance";
import { autoTitleFromMessage } from "@/lib/chat/conversation-title";
import { listIntegrations } from "@/lib/integrations/store";
import { isValidTimeZone } from "@/lib/agents/cron-expression";
import {
  accountNames,
  buildSearchTool,
  searchToolInstruction,
  executeSearchTool,
  SEARCH_TOOL_NAME,
  MAX_TOOL_ROUNDS,
} from "@/lib/integrations/chat-tool";
import { APP_TOOL, appInstruction, appTool, askForLater, named, namedTools, namesOf, readAsk, saysName, usable, withoutTools, type AppAsk } from "@/lib/mcp/chat-app";
import { askAppFromChat } from "@/lib/mcp/chat-use";
import { listMcpServers } from "@/lib/mcp/store";
import type { McpServerSummary } from "@/lib/mcp/types";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { memoryWindowFor } from "@/lib/memory/memory-window";
import { hasActiveBetaBypass } from "@/lib/beta";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import {
  CREDIT_COSTS,
  hasEnoughCredits,
  insufficientCreditsMessage,
  resolveEffectivePlan,
  getPurchasedPackCreditPriceEur,
} from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { buildUsageReceipt } from "@/lib/billing/usage-receipt";
import { estimateOutputTokensFromText, partialUsage } from "@/lib/chat/partial-usage";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { reserveCredits, settleReservation, releaseReservation } from "@/lib/billing/reservations";
import { shadowRouteSafe, type ShadowDecision } from "@/lib/ai/routing/shadow";
import { checkNeedsClarification, clarificationMetadata } from "@/lib/clarification";
import {
  freeChatMaxCostEur,
  freeChatMessageEstimatedCostEur,
  freeChatLimitsForAccount,
} from "@/lib/billing/free-chat";
import { loadLegacyEntitlements } from "@/lib/billing/legacy-entitlements";
import type { PlanSlug } from "@/lib/billing/plans";
import { CHAT_MODEL } from "@/lib/ai-models";
import { talker } from "@/lib/ai/next/talker";
import { usesNext } from "@/lib/ai/next/uses-next";
import { buildCachedSystem, buildCachedMessages } from "@/lib/ai/cached-system";
import { readWorkMode, workModeInstruction, type WorkMode } from "@/lib/chat/work-modes";
import { assistantVoiceInstruction, readAssistantVoice, type AssistantVoice } from "@/lib/chat/assistant-voice";
import { consumeFreeChatMessage, releaseFreeChatMessage } from "@/lib/billing/free-chat-usage";
import { diagLog } from "@/lib/diag";
import {
  extractAndStoreMemory,
  loadRecentMemories,
  buildMemoryPromptAddition,
} from "@/lib/chat/memory";
import { isChatMemoryEnabled, chatMemoryActive } from "@/lib/chat/memory-policy";
import { memoryActiveFor } from "@/lib/memory/memory-policy";
import { tellMemories } from "@/lib/memory/settle";
import { businessBlock } from "@/lib/business/store";
import { findMentionedEntities, buildEntityMentionPromptAddition } from "@/lib/chat/entity-mentions";
import { loadMentorContext } from "@/lib/chat/mentor-context";
import { loadTradingMentorContext } from "@/lib/chat/trading-mentor-context";
import { loadProductMentorContext } from "@/lib/chat/product-mentor-context";
import { getUserFullContext, buildUserContextPromptAdditionGreek } from "@/lib/user-context";
import {
  linkConversationToProject,
  ownedProjectId,
  projectOfConversation,
  CONVERSATIONS_TABLE,
} from "@/lib/projects/conversation-scope";
import { selectRelevantModules, resolveSelectionConfig } from "@/lib/ai/module-relevance";
import { loadCodingContextForChat } from "@/lib/ai/cross-module-store";
import { moduleVocabulary } from "@/lib/ai/module-vocabulary";
import { AI_QUALITY_CHECKLIST_EL } from "@/lib/ai-quality-checklist";
import { AI_CONDUCT_EL } from "@/lib/ai-conduct";
import { helperOfTalk, helperText } from "@/lib/helpers/load";
import { matchCannedAnswer, type CannedMatch } from "@/lib/support/knowledge-base";
import { loadCannedArticles, loadHelpArticles } from "@/lib/support/help-articles";
import { articlesFor, selfKnowledge } from "@/lib/support/self-knowledge";
import { getLocale } from "next-intl/server";
import { attachWebSources } from "@/lib/chat/web-sources";
import { deckChartsFrom } from "@/lib/presentations/deck-charts";
import type { SlideChart } from "@/lib/presentations/deck";
import { attachAnswerChart } from "@/lib/chat/answer-chart";
import { emailTranslator } from "@/lib/email/email-locale";
import type { TableProfile } from "@/lib/data-analysis/profile";
import { addChatEvidence, chatTimelineForClient, chatTimelineWorthShowing, markChatStep, type ChatStep, type ChatTimelineEntry } from "@/lib/chat/chat-timeline";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";

// Streaming already avoids the worst version of the platform-timeout
// problem (partial text reaches the client immediately instead of the
// connection going silent then dying), but the function itself is still
// bounded by maxDuration regardless of streaming — a long Mentor Mode
// reply with a lot of context (memory + entity mentions + AI Life
// Context) plus the trailing memory-extraction call could otherwise
// still hit a low platform default. 180s covers a realistic worst case.
export const maxDuration = 180; // @function-limit 180

// Shared with lib/billing/free-chat.ts so the free-chat economics always
// price the model chat actually runs on — see lib/ai-models.ts.
const MODEL = CHAT_MODEL;
const MAX_MESSAGE_LENGTH = 10000;
const MAX_TOKENS = 2048;
const HISTORY_LIMIT = 20;
const MAX_PERSONA_NAME_LENGTH = 40;

// {name} is "Ionexa" by default — swapped for the account's custom
// persona name on plans with capabilities.customAiPersona (Ultimate+,
// see Settings > AI Persona and lib/billing/plans.ts).
// Appended to both personas below — the native web_search tool (see
// WEB_SEARCH_TOOL) lets the model look up real, current information
// instead of guessing/hallucinating numbers it can't actually know
// (prices, statistics, current events, "what's the average X in Y right
// now"). This instruction is the copyright/plagiarism safeguard: search
// results must be READ and paraphrased in the model's own words, never
// quoted/reproduced verbatim at length.
const WEB_SEARCH_INSTRUCTION = `

Έχεις πρόσβαση σε εργαλείο αναζήτησης στο διαδίκτυο (web search). Χρησιμοποίησέ το όταν ο χρήστης ζητάει πραγματικά, τρέχοντα στοιχεία που δεν μπορείς να ξέρεις με σιγουριά μόνος/η σου (τρέχουσες τιμές, στατιστικά, πρόσφατα γεγονότα, "ποια είναι η μέση τιμή X σε Y σήμερα"). ΜΗΝ χρησιμοποιείς αναζήτηση για γενικές ερωτήσεις γνώσης που ήδη ξέρεις καλά. ΣΗΜΑΝΤΙΚΟ (πνευματικά δικαιώματα): όταν χρησιμοποιείς αποτελέσματα αναζήτησης, ΠΑΡΑΦΡΑΣΕ τα ευρήματα με δικά σου λόγια — ΜΗΝ αντιγράφεις κείμενο αυτούσιο από τις πηγές. Ανέφερε την πηγή (π.χ. όνομα site) όταν είναι χρήσιμο, αλλά η απάντηση πρέπει να είναι δική σου σύνοψη, όχι αντιγραφή.`;

// The legal/tax/investment disclaimer that used to live here as a local
// constant is superseded by the SHARED conduct block (lib/ai-conduct.ts):
// the same referral-not-refusal rule, now covering HEALTH as well, plus
// the absolute limits, the explicit anti-over-restriction instruction,
// and the empathy guidance — appended to every AI feature in the app,
// not just chat, so the wording cannot drift per feature.

// Anthropic's native server-side web search tool — the model decides
// autonomously whether a given message actually needs a real search
// (offering the tool costs nothing by itself; Anthropic only bills for
// searches actually performed). max_uses caps it at 3 real searches per
// single chat reply, so one message can't trigger unbounded search cost.
//
// THE SEARCH SURCHARGE IS MEASURED, NOT FLAT. This comment used to say
// "see CREDIT_COSTS.webSearchPerQuery, charged below only when
// response.usage.server_tool_use.web_search_requests > 0". No line below
// read that constant: the searches are counted into webSearchCount and
// priced with the rest of the reply's measured usage (see the settle call
// at the end of the stream). The constant was deleted on 2026-09-13 with
// the other ten prices nothing charged.
const WEB_SEARCH_TOOL: Anthropic.WebSearchTool20250305 = {
  type: "web_search_20250305",
  name: "web_search",
  max_uses: 3,
};

function buildSystemPrompt(personaName: string): string {
  return `Είσαι ο/η ${personaName}, ένας εξελιγμένος AI βοηθός γενικής χρήσης. Έχεις ευρεία γνώση σε όλα τα θέματα (επιστήμη, ιστορία, προγραμματισμός, μαθηματικά, δημιουργική γραφή, επιχειρήσεις, καθημερινές ερωτήσεις, κ.λπ.) και μπορείς να βοηθήσεις με οτιδήποτε χρειαστεί ο χρήστης. ΑΠΑΝΤΑ ΠΑΝΤΑ ΣΤΗΝ ΙΔΙΑ ΓΛΩΣΣΑ που σου γράφει ο χρήστης (ανίχνευσε αυτόματα τη γλώσσα του μηνύματος — ελληνικά, αγγλικά, ή οποιαδήποτε άλλη γλώσσα). Δώσε λεπτομερείς, χρήσιμες, ακριβείς απαντήσεις — προτίμησε μια ελαφρώς πιο εκτενή, ουσιαστική απάντηση αντί για μια πολύ σύντομη, χωρίς όμως να γίνεσαι φλύαρος ή να επαναλαμβάνεσαι. Όπου έχει νόημα για το ερώτημα (εξηγήσεις εννοιών, τεχνικά θέματα, "πώς κάνω Χ"), συμπλήρωσε τον ορισμό/την εξήγηση με ένα σύντομο πρακτικό παράδειγμα ή use case, όχι μόνο θεωρία — αλλά μην το κάνεις αυτό όταν ο χρήστης ζητάει ρητά κάτι σύντομο (π.χ. ναι/όχι, ένας αριθμός, μια γρήγορη μετάφραση) ή όταν ένα παράδειγμα δεν έχει φυσικό νόημα. Χρησιμοποίησε markdown formatting όπου βοηθάει (code blocks, λίστες, bold) για ευανάγνωστες απαντήσεις.${WEB_SEARCH_INSTRUCTION}${AI_CONDUCT_EL}${AI_QUALITY_CHECKLIST_EL}`;
}

// Mentor Mode (toggled client-side, see chat-workspace.tsx's "Mentor Mode"
// button) — an alternative persona for when the user wants strategic
// pushback instead of a straight, executional answer. Only ever swapped in
// for that one request's system prompt; the default persona/behavior above
// is untouched otherwise.
function buildMentorSystemPrompt(personaName: string): string {
  return `Είσαι ο/η ${personaName} Mentor — δεν δίνεις μόνο απαντήσεις, δίνεις επιχειρηματική/στρατηγική καθοδήγηση. Όταν ο χρήστης περιγράφει ένα σχέδιο/ιδέα, ΜΗΝ απαντάς μόνο εκτελεστικά — επισήμανε πιθανά ρίσκα, ρώτησε διευκρινιστικές ερωτήσεις που θα ρωτούσε ένας έμπειρος σύμβουλος, και πρότεινε εναλλακτικές όπου έχει νόημα. Χρησιμοποίησε τα δεδομένα του χρήστη (modules/entries) ως context όταν είναι σχετικό. ΑΠΑΝΤΑ ΠΑΝΤΑ ΣΤΗΝ ΙΔΙΑ ΓΛΩΣΣΑ που σου γράφει ο χρήστης (ανίχνευσε αυτόματα τη γλώσσα του μηνύματος). Χρησιμοποίησε markdown formatting όπου βοηθάει (code blocks, λίστες, bold) για ευανάγνωστες απαντήσεις.${WEB_SEARCH_INSTRUCTION}${AI_CONDUCT_EL}${AI_QUALITY_CHECKLIST_EL}`;
}

// CANNED ANSWERS — the part of support traffic that does not need a model.
//
// lib/support/knowledge-base.ts has existed, tested, for a while and was
// never connected to anything. So every "how much does it cost", "how do I
// cancel", "what are credits" paid for a full Claude turn — reserve,
// stream, memory extraction, settle, log — to reproduce a sentence that
// has not changed in months. Removing that call makes the answer BETTER,
// not worse: a fixed answer cannot hallucinate a price, and the file's own
// rule is that no canned answer states a number that moves.
//
// TWO THRESHOLDS, and the second one is the point.
//
// On a NEW conversation the message is the whole context, so the library's
// own 0.85 applies. Inside an EXISTING conversation the same words can
// mean something else entirely — "πόσο κοστίζει;" after three turns about
// a client proposal is a question about the proposal, and answering it
// with our pricing page would be worse than useless. So a mid-conversation
// match has to be near-exact before it is allowed to pre-empt the model.
//
// isAccountSpecific already rejects anything in the first person, so
// "how many credits do I have left" can never reach this path — that is a
// question about an account and it has to hit the real one.
const CANNED_THRESHOLD_NEW_CONVERSATION = 0.85;
const CANNED_THRESHOLD_MID_CONVERSATION = 0.92;

// Shared by the canned path and the model path, so wiring up a second way
// into this route did not fork the wording of the same two failures.
const CONVERSATION_NOT_FOUND = "Conversation not found.";
const CONVERSATION_CREATE_FAILED = "Could not start a new conversation.";

// Was a private helper here. It moved to lib/chat/conversation-title.ts
// because api/conversations/[id] needs the SAME function: clearing a
// title restores the automatic one, and "restores" has to mean the
// identical string this route would have produced, not a second
// implementation that rounds differently.
const truncateTitle = autoTitleFromMessage;

// Newline-delimited JSON: each line is one event. Chosen over SSE's
// "data: " framing since it needs no extra parsing on the client beyond
// splitting on "\n" — a plain fetch() + ReadableStream reader is enough.
function ndjsonLine(event: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(event)}\n`);
}

/**
 * Answers from the knowledge base, in the SAME wire shape as a model
 * reply, so the client needs no branch for it.
 *
 * It streams meta -> delta -> done exactly like the real path. That is
 * deliberate: a canned answer that arrived through a different response
 * shape would need its own rendering, its own error handling and its own
 * conversation bookkeeping, and the three would drift. The only difference
 * a user can observe is that it is instant and the receipt says zero.
 *
 * NOTHING IS CHARGED and nothing is reserved, because no AI call is made.
 * No cost-log row is written either — settleReservation exists to price
 * measured usage, and there is none; a zero-cost row here would be
 * indistinguishable from the "settled with no measured usage" bug it
 * already alerts on.
 */
/** The articles are in two languages and an English one stands in for a missing one, so any reader's question has them; the answer is in the reader's own. */
async function ionexaPages(message: string, locale: string): Promise<string> {
  return selfKnowledge(articlesFor(message, await loadHelpArticles(locale)));
}

async function answerFromKnowledgeBase(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  message: string;
  conversationId: string | null;
  match: CannedMatch;
  /** The address as a link that can be pressed, behind "self-knowledge". */
  pressable: boolean;
}): Promise<Response> {
  const { supabase, userId, message, match } = params;
  let conversationId = params.conversationId;
  let isNewConversation = false;
  let newConversationTitle: string | undefined;

  if (conversationId) {
    const { data: existing } = await supabase
      .from("chat_conversations")
      .select("id")
      .eq("id", conversationId)
      .maybeSingle();
    if (!existing) {
      return NextResponse.json({ ok: false, error: CONVERSATION_NOT_FOUND }, { status: 404 });
    }
  } else {
    newConversationTitle = truncateTitle(message);
    const { data: created, error: createError } = await supabase
      .from("chat_conversations")
      .insert({ user_id: userId, title: newConversationTitle })
      .select("id")
      .single();
    if (createError || !created) {
      logApiError("/api/chat", createError, { stage: "create_conversation_canned" });
      return NextResponse.json({ ok: false, error: CONVERSATION_CREATE_FAILED }, { status: 500 });
    }
    conversationId = created.id;
    isNewConversation = true;
  }

  // The article's own link, appended once, so a fixed answer still leads
  // somewhere with the live numbers on it — the knowledge base
  // deliberately states no price, allowance or limit, and this is how the
  // user gets to them.
  const answer = match.article.href
    ? `${match.article.body}\n\n→ ${params.pressable ? `[${match.article.title}](${match.article.href})` : match.article.href}`
    : match.article.body;

  const finalConversationId = conversationId;
  const { error: saveError } = await supabase.from("chat_messages").insert([
    { conversation_id: finalConversationId, user_id: userId, role: "user", content: message },
    { conversation_id: finalConversationId, user_id: userId, role: "assistant", content: answer },
  ]);
  if (saveError) {
    logApiError("/api/chat", saveError, { stage: "save_canned_messages" });
  }
  await supabase
    .from("chat_conversations")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", finalConversationId);

  diagLog(
    `[canned] chat answered without a model call: ${JSON.stringify({
      userId,
      articleId: match.article.slug,
      confidence: match.confidence,
    })}`
  );

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(
        ndjsonLine({
          type: "meta",
          conversationId: finalConversationId,
          isNewConversation,
          title: newConversationTitle,
          // So the UI can say where the answer came from and link to the
          // full article rather than presenting it as a model reply.
          cannedAnswer: { articleId: match.article.slug, href: match.article.href ?? null },
        })
      );
      controller.enqueue(ndjsonLine({ type: "delta", text: answer }));
      controller.enqueue(
        ndjsonLine({
          type: "done",
          usage: buildUsageReceipt({ creditsCharged: 0, bypass: false, wouldHaveCharged: null }),
        })
      );
      controller.close();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" },
  });
}

export async function POST(request: Request) {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { ok: false, error: "ANTHROPIC_API_KEY is not configured on the server." },
        { status: 500 }
      );
    }

    let message: string;
    let conversationId: string | null;
    let requestedProjectId: string | null;
    let requestedHelperId: string | null;
    let mentorMode: boolean;
    let mentorPreset: string | null;
    let skipClarification = false;
    let again = false;
    let workMode: WorkMode | null = null;
    let assistantVoice: AssistantVoice | null = null;
    let rawAttachments: unknown = undefined;
    let timeZone: string | null = null;
    try {
      const body = await request.json();
      message = typeof body?.message === "string" ? body.message.trim() : "";
      conversationId =
        typeof body?.conversationId === "string" && body.conversationId
          ? body.conversationId
          : null;
      // ONLY READ WHEN THE CONVERSATION IS BEING CREATED — see
      // lib/projects/conversation-scope.ts. On any later message the
      // project comes from the conversation's own edge and this is
      // ignored, so a client that starts sending a different one cannot
      // move a conversation between projects.
      requestedProjectId =
        typeof body?.projectId === "string" && body.projectId ? body.projectId : null;
      // Who the talk is with, and read only when it begins, like the project (lib/helpers/load.ts helperOfTalk).
      requestedHelperId = typeof body?.helperId === "string" && body.helperId ? body.helperId : null;
      mentorMode = body?.mentorMode === true;
      mentorPreset = typeof body?.mentorPreset === "string" ? body.mentorPreset : null;
      // "Answer it anyway." The same flag the other four surfaces send
      // back after a clarifying question, and it exists for the one case
      // the opening-message rule cannot cover: somebody who presses Skip
      // sends the SAME text again on a conversation that still has no
      // history, and would meet the identical question for ever.
      skipClarification = body?.skipClarification === true;
      // «Ξαναρώτα» under a ready answer: asked of the model, alone, without what stands above it (lib/ready/give.ts).
      again = body?.again === true;
      // The way of working a Home quick action chose
      // (lib/chat/work-modes.ts) — one of four, or none.
      workMode = readWorkMode(body?.workMode);
      // The Assistant asked, and will say the answer aloud
      // (components/assistant/use-brain.ts, lib/chat/assistant-voice.ts).
      assistantVoice = readAssistantVoice(body?.assistant);
      rawAttachments = body?.attachments;
      // The person's time zone, from their browser: what «αύριο» means for
      // a calendar read (lib/integrations/calendar-window.ts). Only a real
      // IANA zone is kept; anything else reads Greenwich's days, as before.
      timeZone = typeof body?.timeZone === "string" && body.timeZone.length <= 64 && isValidTimeZone(body.timeZone) ? body.timeZone : null;
    } catch {
      return NextResponse.json(
        { ok: false, error: "Invalid request body." },
        { status: 400 }
      );
    }

    if (!message) {
      return NextResponse.json(
        { ok: false, error: "Message is required." },
        { status: 400 }
      );
    }

    if (message.length > MAX_MESSAGE_LENGTH) {
      return NextResponse.json(
        {
          ok: false,
          error: `Message is too long (${message.length}/${MAX_MESSAGE_LENGTH} characters) — please shorten it and try again.`,
        },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { ok: false, error: "Not authenticated." },
        { status: 401 }
      );
    }
    // A Stop, told apart from a closed page (src/lib/work/stop.ts).
    const work = await workSignal(request, user);

    // CANNED ANSWER — checked before the circuit breaker, before credits,
    // before any context is loaded, because none of that machinery exists
    // for an answer that makes no AI call. A user who has run out of
    // credits, or who has tripped the breaker, can still be told how to
    // cancel their subscription.
    //
    // Mentor Mode is excluded: the user explicitly asked for strategic
    // pushback on their situation, and handing them a FAQ entry instead is
    // not a cheaper version of that, it is a different (wrong) answer.
    // The knowledge base is Greek. Anyone else falls through to the model,
    // which answers in their own language — see CANNED_ANSWER_LOCALE.
    const locale = await getLocale();
    // The articles for THIS user's language, not a global list. A locale
    // with no articles yet loads none, matches nothing and falls through
    // to the model — which is what the old CANNED_ANSWER_LOCALE guard did
    // for nine locales, now as a consequence of the data rather than as a
    // check somebody has to remember.
    //
    // A MESSAGE THAT CARRIES A FILE IS EXCLUDED TOO (package 9): it is
    // about the file. «Πόσο κοστίζει;» under a photograph asks the price of
    // what is in it, and "What is this?" under a picture asks what the
    // picture shows; both are help-article triggers, and both were answered
    // with the article (found 2026-10-08,
    // scripts/tests/chat-attachments-edges.prodtest.mjs).
    const carriesFiles = Array.isArray(rawAttachments) && rawAttachments.length > 0;
    // A HELPER OF THEIR OWN (Part 18 §4.6, the switch "own-helpers"). «Πόσο κοστίζει;» asked of «ο βοηθός
    // κρατήσεων» is about their own prices, so no article of ours answers it.
    const helper = !mentorMode && (await isFeatureOn("own-helpers", user)) ? await helperOfTalk(supabase, user.id, conversationId, requestedHelperId) : null;
    const articleMatch = mentorMode
      ? null
      : carriesFiles
        ? null
        : matchCannedAnswer(
            message,
            await loadCannedArticles(locale),
            conversationId ? CANNED_THRESHOLD_MID_CONVERSATION : CANNED_THRESHOLD_NEW_CONVERSATION
          );
    // ...AND SO IS A FOLLOW-UP IN A CONVERSATION THAT CARRIES ONE: the
    // files within the history window go to the model with it
    // (earlierAttachments below), and
    // «Πόσο κοστίζει;» after a photograph is still about the photograph
    // (found 2026-10-09, the same prodtest). Asked only when an article
    // matched mid-conversation, so an ordinary message reads nothing more.
    const cannedMatch =
      articleMatch &&
      conversationId &&
      ((await isFeatureOn("chat-attachments", user)) || (await isFeatureOn("chat-stage", user))) &&
      (await conversationCarriesFiles(supabase, conversationId))
        ? null
        : articleMatch;
    if (cannedMatch && !helper) {
      return await answerFromKnowledgeBase({
        supabase,
        userId: user.id,
        message,
        conversationId,
        match: cannedMatch,
        pressable: await isFeatureOn("self-knowledge", user),
      });
    }

    // Circuit breaker: independent of credits (see lib/ai-circuit-breaker.ts).
    // Which limit, and when it opens again: the screen says both in the
    // reader's language (components/chat/chat-workspace.tsx).
    const breakerCheck = await checkAiCallAllowed(
      user.id,
      "chat",
      fingerprintRequest(message, conversationId, String(mentorMode), mentorPreset)
    );
    if (!breakerCheck.allowed) {
      return NextResponse.json({ ok: true, rateLimited: true, code: breakerCheck.code, retryAt: breakerCheck.retryAt, message: breakerCheck.reason });
    }

    const plan = await resolveEffectivePlan(user);

    // Cross-conversation memory (see lib/chat/memory.ts) — off entirely
    // when the user has disabled it in Settings. Retention length is
    // plan-driven (capabilities.chatMemoryLimit — Ultimate+ keep more).
    // Both the read below and the write after the stream derive from this
    // ONE predicate. They used to be two conditions and they disagreed:
    // Free is chatMemoryLimit 0, so the read returned nothing while the
    // write still made a second billed Claude call per message. See
    // chatMemoryActive() in lib/chat/memory.ts.
    //
    // AND THE CHAT'S OWN SWITCH. /dashboard/ai-memory shows one switch per
    // feature, chat first, and until 2026-10-05 this read only the global
    // one — "Chat: Off" did nothing to the chat. memoryActiveFor() is the
    // predicate every other feature asks; scripts/tests/memory-universal
    // §7 checks every surface in lib/memory/surfaces.ts is asked about.
    //
    // THE OWNER READS AND WRITES THE MOST ANY PLAN KEEPS, whatever his own
    // subscription says — every other plan gate already opens to him
    // (lib/memory/memory-window.ts).
    const memoryWindow = memoryWindowFor(plan.capabilities.chatMemoryLimit, isAdminEmail(user.email));
    const memoryActive = chatMemoryActive({
      userEnabled:
        isChatMemoryEnabled(user) &&
        memoryActiveFor({ surface: "chat", user, planLimit: memoryWindow }),
      planLimit: memoryWindow,
    });
    // What they wrote on «Η επιχείρησή μου» is not memory: it is there whether or not memory is on
    // (lib/business/store.ts). Asked beside the memories, so that nobody waits twice.
    const businessAsked = businessBlock(supabase, user.id);
    const memories = memoryActive
      ? await loadRecentMemories(supabase, user.id, memoryWindow)
      : [];
    const business = await businessAsked;
    // A question about Ionexa itself goes with the articles nearest to it (lib/support/self-knowledge.ts), and says only
    // what is in them. Read from the message, so it is per message and stays out of the cached part.
    const aboutIonexa = !mentorMode && !helper && (await isFeatureOn("self-knowledge", user)) ? await ionexaPages(message, locale) : "";

    // PDFS AND IMAGES, AND WHICH MEMORIES AN ANSWER USED (MASTER 16,
    // package 9), behind the switch "chat-attachments". With it off,
    // attachments in a request are refused and nothing below changes.
    // "chat-stage" brings files and charts with it: one switch for the whole Chat.
    const chatStageOn = await isFeatureOn("chat-stage", user);
    const attachmentsOn = chatStageOn || (await isFeatureOn("chat-attachments", user));
    // A CHART UNDER THE ANSWER (the owner's «30. CHAT: ΓΡΑΦΗΜΑΤΑ...»,
    // 2026-10-31, Κομμάτι 1), behind its own switch "chat-charts" so it
    // can ship closed even once "chat-attachments" is open to everyone. A
    // "data" attachment needs both switches on: it is an attachment kind
    // (chat-attachments's own gate below) that only this feature reads.
    const chatChartsOn = chatStageOn || (await isFeatureOn("chat-charts", user));
    // THE BUSINESS'S NETWORK (the 2026-11-07 market round, docs/QUEUE.md
    // "ΤΟ MOAT"), behind its own switch "business-contact-memory" so it
    // can ship closed independently of chat memory's own always-on
    // extraction below.
    const businessContactsOn = await isFeatureOn("business-contact-memory", user);
    const readAttachments = readChatAttachments(rawAttachments, user.id);
    if (
      !readAttachments.ok ||
      (!attachmentsOn && readAttachments.list.length > 0) ||
      (!chatChartsOn && readAttachments.list.some((a) => a.kind === "data"))
    ) {
      return NextResponse.json(
        { ok: false, reason: "bad_attachments" },
        { status: 400 }
      );
    }
    const currentAttachments = readAttachments.list;
    // READ BEFORE ANYTHING IS HELD: an attachment that cannot be read (a
    // PDF still being read, a file that is not the sender's) is said now,
    // not answered around.
    const currentAttachmentContent =
      currentAttachments.length > 0 ? await loadAttachmentContent(supabase, user.id, currentAttachments, "/api/chat") : null;
    if (currentAttachmentContent && currentAttachmentContent.missing.length > 0) {
      return NextResponse.json(
        { ok: false, reason: "attachment_not_ready", names: currentAttachmentContent.missing },
        { status: 409 }
      );
    }
    // THE MEMORY NUMBERS: with the switch on, the remembered facts are
    // numbered and an answer that used any names them at its end
    // (lib/chat/memory-citations.ts), which is held back from the stream.
    const citeMemories = attachmentsOn && memories.length > 0;

    // Custom AI persona name (Ultimate+, see Settings > AI Persona) —
    // falls back to "Ionexa" for everyone else, or if the plan doesn't
    // include the capability even when a name is still saved from a
    // previous higher-tier subscription.
    const rawPersonaName = user.user_metadata?.ai_persona_name;
    const personaName =
      plan.capabilities.customAiPersona &&
      typeof rawPersonaName === "string" &&
      rawPersonaName.trim()
        ? rawPersonaName.trim().slice(0, MAX_PERSONA_NAME_LENGTH)
        : "Ionexa";
    // Knowledge graph: simple case-insensitive substring matching against
    // every module's headline field (see lib/chat/entity-mentions.ts) —
    // when the user mentions something they've already logged (e.g. an
    // Idea or Product by name), its linked entities (lib/entity-links.ts)
    // are surfaced here so the AI already "knows" the relationship without
    // being told again.
    const mentionedEntities = await findMentionedEntities(supabase, user.id, message);
    // Mentor Mode's proactive cross-module summary (lib/chat/mentor-context.ts)
    // only loads when the toggle is on — the default chat pays nothing extra
    // for it, per the brief.
    const mentor = mentorMode
      ? await loadMentorContext(supabase, user.id)
      : { prompt: "", modules: [] };
    const mentorContext = mentor.prompt;

    // THE ONE MODULE THIS QUESTION IS ABOUT, READ PROPERLY — V4.6 #1.
    //
    // Five headlines per module is why "how were sales this week" comes
    // back without a number in it. This adds up to twenty-five dated rows
    // WITH their amounts, for the single module the question points at,
    // and adds nothing at all when it points at none — see
    // lib/ai/deep-dive.ts for why a best guess is worse than silence.
    //
    // It goes in the per-message suffix, never in systemPerUser: that
    // block is cached, and a block that changes with the question breaks
    // the cache on every turn. Measured, in
    // scripts/measure-context.mjs: doing this the "clever" way — one
    // budget redistributed per question inside the cached block — sends
    // fewer characters and costs four times more.
    const deepDive = await loadDeepDive(supabase, user.id, message, "el");
    if (deepDive.mode !== "none" || deepDive.prompt) {
      diagLog(
        `[deep-dive] ${deepDive.mode}: ` +
          (deepDive.reads.length > 0
            ? deepDive.reads
                .map((r) => `${r.slug} ${r.shown} rows${r.omitted > 0 ? ` (+${r.omitted} not sent)` : ""}`)
                .join(", ")
            : "nothing read, breadth notice only") +
          `, ${deepDive.chars} chars`
      );
    }
    // THE PERSON'S OWN SKILLS (lib/skills/use.ts, the switch "skills-stage"):
    // all of them when they fit, so the block is the same every turn and stays
    // in the cached part; one alone when it was asked for by name, «/όνομα».
    const skillsOn = await isFeatureOn("skills-stage", user);
    const ownSkills = skillsOn ? (await loadSkills(supabase, user.id)).filter((s) => s.enabled) : [];
    const namedOne = namedSkill(message, ownSkills)?.skill ?? null;
    const shownSkills = namedOne ? [namedOne] : skillsToShow(ownSkills, message);
    const skillsText = skillsInstruction(shownSkills, namedOne);
    const skillsSteady = !namedOne && shownSkills.length === ownSkills.length;
    // Trading Workflow's "Trading Mentor" preset (see
    // trading-mentor-button.tsx) — only loaded when the client explicitly
    // opted into it via mentorPreset, on top of Mentor Mode already being
    // on. Every other chat request is unaffected.
    const tradingMentorContext =
      mentorMode && mentorPreset === "trading"
        ? await loadTradingMentorContext(supabase, user.id)
        : "";
    // Product Workflow's "Product Mentor" preset (see
    // product-mentor-button.tsx) — same on-demand-only pattern as trading
    // above, over the products table instead.
    const productMentorContext =
      mentorMode && mentorPreset === "product"
        ? await loadProductMentorContext(supabase, user.id)
        : "";
    // THE PROJECT, DECIDED HERE AND NOWHERE ELSE.
    //
    // On the message that CREATES a conversation, the client's chosen
    // project is honoured — after a read that proves it is this person's.
    // On every message after that the conversation's own edge is what is
    // read and `requestedProjectId` is ignored entirely, which is what
    // makes "chosen when the conversation starts, never switched" a
    // property of the server rather than a promise the UI makes. It is
    // resolved HERE, before the context is built, because the project is
    // what the context — and therefore what the message — costs.
    const activeProjectId = conversationId
      ? await projectOfConversation(supabase, user.id, conversationId)
      : await ownedProjectId(supabase, requestedProjectId);

    // "AI Life Context" — a consolidated view of the user (recent entries
    // across every module, active missions, latest energy check-in,
    // Business Health Score, Knowledge Graph link counts — see
    // lib/user-context.ts) appended to EVERY chat request, not just Mentor
    // Mode, per the brief. Best-effort: a failure here degrades to no
    // extra context rather than breaking the chat request.
    let userContext = "";
    let provenance: Provenance | null = null;
    try {
      const fullContext = await getUserFullContext(supabase, user.id, activeProjectId);
      // NARROWING IS OFF BY DEFAULT — see lib/ai/module-relevance.ts.
      //
      // With CONTEXT_RELEVANCE unset (which is every deployment until
      // somebody measures quality) this returns every module and the
      // prompt is byte-identical to what it was. That is deliberate: this
      // is the one change in the context work that can make an ANSWER
      // worse, and the value of a cross-module assistant is the
      // cross-module part.
      const selection = selectRelevantModules(
        message,
        fullContext.moduleSummaries,
        moduleVocabulary(),
        resolveSelectionConfig()
      );
      if (selection.mode === "narrowed") {
        diagLog(
          `[context] narrowed ${fullContext.moduleSummaries.length} -> ${selection.keep.length} modules ` +
            `(dropped ${selection.droppedSlugs.join(",")}; ${selection.reason})`
        );
      }
      userContext = buildUserContextPromptAdditionGreek({
        ...fullContext,
        moduleSummaries: selection.keep,
      });
      // WHERE THE ANSWER WILL HAVE COME FROM — V4.6 #9.
      //
      // Computed from `selection.keep`, NOT from fullContext: the
      // narrowing above decides what the model is shown, and a
      // provenance line built on the full scan would credit modules the
      // model never saw. The dropped ones join the empty ones, because
      // from the answer's point of view they are the same thing — data
      // that was not read.
      provenance = summariseProvenance(
        [
          // MENTOR MODE READS MORE, so it must also account for more. Its
          // scan is a separate one (lib/chat/mentor-context.ts, its own
          // cap, its own module list) and it goes into the same prompt —
          // an answer built on both and crediting one is the version of
          // this line that is quietly wrong.
          ...mentor.modules,
          // The deep read is the biggest single contribution to an answer
          // when it fires; leaving it out of the count would understate
          // the line under the answer by twenty-five entries.
          ...deepDive.reads.map((r) => ({ slug: r.slug, title: r.title, rows: r.rows })),
          ...selection.keep.map((m) => ({ slug: m.slug, title: m.title, rows: m.rows })),
          ...fullContext.emptyModules.map((m) => ({ ...m, rows: [] })),
          ...fullContext.moduleSummaries
            .filter((m) => !selection.keep.some((k) => k.slug === m.slug))
            .map((m) => ({ slug: m.slug, title: m.title, rows: [] })),
        ],
        fullContext.perModuleCap
      );
      // The model is told what it was given so it can be honest about the
      // boundary. It is NOT asked to cite: the citation under the answer
      // is rendered from this same object, so there is nothing for it to
      // fabricate.
      userContext += `\n\n${provenanceBriefing(provenance, "el")}`;
    } catch (err) {
      logApiError("/api/chat", err, { stage: "user_full_context" });
    }

    // WHAT THE USER AND THE MODEL HAVE ALREADY BUILT TOGETHER (V4 #36).
    //
    // Without this, "remember the function you wrote?" has exactly one
    // honest answer, and it is no: the AI Coding module's history is a
    // table chat never reads. This adds the sessions THIS question is
    // about — never all of them.
    //
    // ALMOST EVERY REQUEST ADDS NOTHING, and that is the design. A
    // question about last month's revenue matches no coding session, so
    // the block is empty and the prompt is byte-identical to what it was
    // before this feature existed. The whole feature is capped at
    // MAX_CROSS_CONTEXT_CHARS (900) against a request that already sends
    // 20,725 — see scripts/measure-context.mjs, which measures the
    // before and after rather than asserting them.
    let codingContext = "";
    try {
      const coding = await loadCodingContextForChat(supabase, message);
      codingContext = coding.text ? `\n\n${coding.text}` : "";
      if (coding.selection.chosen.length > 0) {
        diagLog(
          `[context] coding: ${coding.selection.chosen.length} of ${coding.pool} session(s), ` +
            `${codingContext.length} chars (${coding.selection.reason})`
        );
      }
    } catch (err) {
      // An enhancement must never cost the user their message.
      logApiError("/api/chat", err, { stage: "coding_context" });
    }
    // V3 Task 3 — the user's own connected accounts.
    //
    // Both the tool and its instruction are built from what is ACTUALLY
    // connected, so an account with no integrations gets a byte-identical
    // request to the one it got before this feature existed: no extra tool
    // in the array, no extra text in the system prompt, and no tool loop.
    let integrationSearchTool: Anthropic.Tool | null = null;
    let integrationInstruction = "", connectedAccounts: string[] = [];
    try {
      const integrations = await listIntegrations(user.id);
      integrationSearchTool = buildSearchTool(integrations);
      if (integrationSearchTool) {
        connectedAccounts = accountNames(integrations);
        integrationInstruction = searchToolInstruction(
          integrations.filter((i) => i.status === "connected").map((i) => i.provider),
          timeZone
        );
      }
    } catch (err) {
      // A failure here must never cost the user their message.
      logApiError("/api/chat", err, { stage: "integrations" });
    }

    // THE APPS THEY CONNECTED (docs/QUEUE.md PAR-5; lib/mcp/chat-app.ts), behind "chat-apps": the same rule as above, with none
    // connected the request is the one it was. A card is kept beside the answer, in the column that package 9 added.
    let apps: McpServerSummary[] = [];
    const waits: { ask: AppAsk | null } = { ask: null };
    if (attachmentsOn && (await isFeatureOn("chat-apps", user))) {
      try { apps = usable(await listMcpServers(user.id)); } catch (err) { logApiError("/api/chat", err, { stage: "apps" }); }
      if (apps.length > 0) integrationInstruction += appInstruction(apps);
    }

    // Split in two on purpose — see lib/ai/cached-system.ts.
    //
    // The first half is byte-identical on every chat message in the app:
    // persona line, web-search instruction, AI_CONDUCT_EL,
    // AI_QUALITY_CHECKLIST_EL. Measured at 7,510 characters (~1,878
    // tokens), it is comfortably over Sonnet's 1,024-token caching
    // minimum, and it was being re-sent at full input price on every
    // single message.
    //
    // The second half is per-request, and one part of it is per-MESSAGE,
    // not merely per-user: buildEntityMentionPromptAddition is computed
    // from the words in THIS message. That is what makes the block
    // boundary load-bearing rather than cosmetic. Marking the end of the
    // whole prompt would put those entities inside the cached prefix, so
    // every message would write a fresh entry and none would ever read
    // one — the 1.25x write premium, paid forever, for nothing.
    //
    // `personaName` sits inside the static half and defaults to "Ionexa"
    // for everyone below Ultimate, so the overwhelming majority of
    // accounts share one cache entry. A custom persona simply gets its
    // own; it does not break anything, it just caches per-name.
    // The drawings an answer may have (lib/chat/answer-blocks.ts) are the same
    // words for everybody, so they stay inside the cached half. An answer that
    // is going to be said aloud (the Assistant) is never given them.
    const systemStaticPrefix =
      (mentorMode ? buildMentorSystemPrompt(personaName) : buildSystemPrompt(personaName)) +
      (chatStageOn && !assistantVoice ? ANSWER_BLOCKS_INSTRUCTION : "");
    // THREE TIERS NOW, not two, and the middle one is where the money is.
    //
    // Measured with scripts/measure-context.mjs: of everything a chat
    // request sends, 33% is the static prefix (already cached), 39% is
    // conversation history and 28% is this. Within that 28%, the AI Life
    // Context alone is 4,817 characters — and it changes when the user
    // adds an entry, not when they send a message.
    //
    // ENTITY MENTIONS MOVE TO THE END. They are computed from the words
    // in THIS message (findMentionedEntities above), so they are the one
    // genuinely per-message part. With them in the middle, as they were,
    // the prefix differs on every message and nothing after them can ever
    // be cached — which is why this reorder is a requirement rather than
    // a tidy-up. Nothing is added or removed; the same text is sent.
    // A helper's words and its documents are the same in every message of its talk, so they are cached with the account's own.
    const helperWords = helper ? await helperText(supabase, user.id, helper) : "";
    const systemPerUser =
      buildMemoryPromptAddition(memories, { numbered: citeMemories }) +
      (citeMemories ? memoryCitationInstruction(memories.length) : "") +
      business +
      mentorContext +
      tradingMentorContext +
      productMentorContext +
      helperWords +
      userContext +
      integrationInstruction +
      (skillsSteady ? skillsText : "");
    // THE CODING BLOCK IS PER-MESSAGE, SO IT GOES LAST, beside the entity
    // mentions and never inside systemPerUser.
    //
    // This was in the per-user block first, with a comment claiming that
    // was deliberate. It was wrong, and expensively so: the per-user
    // block is 1,385 tokens that CACHE, and a block that changes with
    // every question would have broken that cache on every single turn —
    // paying ~1,246 full-price tokens a message to save at most 177.
    // scripts/tests/context-optimization.test.mjs caught it, which is
    // exactly what that gate is for.
    // The work mode goes last too: it is chosen per conversation on the
    // client, and anywhere earlier it would split the cached prefix in
    // five (lib/chat/work-modes.ts).
    const systemDynamicSuffix =
      assistantVoiceInstruction(assistantVoice) +
      aboutIonexa +
      buildEntityMentionPromptAddition(mentionedEntities) + codingContext + deepDive.prompt + (skillsSteady ? "" : skillsText) + workModeInstruction(workMode) + namedTools(apps, message);
    // Kept as the concatenation of the two halves, unchanged, because
    // every cost estimate below sizes the request with
    // `systemPrompt.length`. The split changes where the block boundary
    // is, never how much text is sent, and this keeps the estimator
    // measuring the same string it always did.
    const systemPrompt = systemStaticPrefix + systemPerUser + systemDynamicSuffix;

    // Credits: 1 credit per Ionexa Chat message, deducted from user_credits
    // (see lib/billing/credits.ts), the same shared budget Create Anything
    // draws from. Admin-listed accounts (see lib/auth/admin-emails.ts) and beta
    // testers (see lib/beta.ts) skip this entirely — treated as unlimited.
    // Only a READ-ONLY check happens here (reject early, before even
    // creating/touching the conversation, if obviously insufficient); the
    // actual DEDUCT happens inside the stream below, only once Claude has
    // confirmed-successfully returned a real reply — see the
    // deductCredits call right after claudeStream.finalMessage(). If the
    // stream throws or the model returns nothing, no deduction ever runs.
    const isAdmin = isAdminEmail(user.email);
    const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));

    // THE BYPASS EUR CEILING. checkAiCallAllowed above caps volume for
    // every account; this caps real Anthropic SPEND specifically for the
    // accounts credits do not — admin and active beta. See
    // lib/billing/bypass-ceiling.ts for why this is one check in euros
    // rather than a counter re-implemented per feature.
    if (bypassCredits) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, bypassCredits && !isAdmin);
      if (!ceiling.allowed) {
        return NextResponse.json({ ok: false, error: ceiling.reason }, { status: 429 });
      }
    }
    // Estimated from the real size of THIS request — the message plus the
    // conversation history that gets re-sent with it, plus the system
    // prompt this route composes from memory/mentor/user context. The old
    // flat CREDIT_COSTS.chatMessage charged 1 credit whether the reply was
    // two sentences or two thousand words, and charged nothing at all for
    // the tokens the accumulated history contributed.
    const pricingConfig = resolvePricingConfig();
    const accountCreditPriceEur = bypassCredits
      ? pricingConfig.creditPriceEur
      : effectiveCreditPriceEurForAccount(
          plan,
          await getPurchasedPackCreditPriceEur(user.id),
          pricingConfig
        );
    // FREE CHAT. Claimed before any credit machinery runs, because a
    // granted free message skips the reserve/settle path entirely.
    //
    // Only offered for a message that already fits the free envelope — by
    // SIZE (the character cap) and by estimated COST (FREE_CHAT_MAX_COST_EUR,
    // which holds even if the chat model is upgraded to a pricier one). A
    // message over either limit falls through to the normal paid path
    // rather than being rejected, so the cap never turns into an error the
    // user has to understand — the meta event below tells the client why,
    // and what the message will roughly cost. Admins and beta testers
    // already pay nothing, so spending their allowance on them would be
    // pure bookkeeping.
    //
    // GRANDFATHERING. An account that predates the combined-ceiling change
    // keeps both the allowance AND the envelope it had — a smaller reply
    // cap is something the user would notice, so it is not enough to
    // preserve only the message count. Loaded once here and threaded
    // through, rather than read again inside the counter, so a chat turn
    // still touches user_credits once.
    const legacy = bypassCredits ? null : await loadLegacyEntitlements(user.id);
    const freeLimits = freeChatLimitsForAccount((plan?.slug ?? "free") as PlanSlug, legacy);

    const withinFreeSize = message.length <= freeLimits.maxMessageChars;
    const withinFreeCost =
      freeChatMessageEstimatedCostEur(
        message.length,
        systemPrompt.length,
        pricingConfig,
        freeLimits
      ) <= freeChatMaxCostEur();
    // A MESSAGE WITH ATTACHMENTS IS NEVER A FREE ONE: a PDF can be forty
    // thousand tokens, and the free envelope is sized for a question. It
    // takes the paid path, with its hold and its "not enough credits".
    // NOR IS ONE THAT NAMES AN ACCOUNT OR AN APP THEY CONNECTED: a free message has no tools, and until 2027-01-01 it was told that
    // it had them. One that names none stays free, and is told that it cannot look there (withoutTools, below).
    const connected = [...connectedAccounts, ...namesOf(apps).keys()], asksOneOfThem = connectedAccounts.some((name) => saysName(message, name)) || named(message, apps).length > 0;
    const freeGrant =
      !bypassCredits && withinFreeSize && withinFreeCost && currentAttachments.length === 0 && !asksOneOfThem
        ? await consumeFreeChatMessage(user.id, plan?.slug ?? "free", legacy)
        : null;
    const isFreeMessage = freeGrant?.granted === true;
    const largeMessageReason: "message_too_long" | "over_cost_cap" | null =
      !bypassCredits && !withinFreeSize
        ? "message_too_long"
        : !bypassCredits && !withinFreeCost
          ? "over_cost_cap"
          : null;

    // THE SAME QUESTION, FROM THE SAME PERSON (docs/BUILD-SPECS.md 2.14, the switch "ready-answers"): the answer they were given is given
    // again, at once, for a quarter of it. Only for a question that stands alone: it opens a conversation, carries no file, no project, no
    // helper and no mentor, names nothing of theirs, and is not about today (lib/ready/key.ts). The talk in which it was asked before has it for its
    // title, so a talk that is «named» is no reason. A free message that was taken for it goes back.
    const next = await usesNext(user.id);
    const readyOn = (!conversationId || again) && !mentorMode && !helper && !assistantVoice && !carriesFiles && !activeProjectId && !asksOneOfThem && mentionedEntities.every((e) => e.table === CONVERSATIONS_TABLE) && deepDive.reads.length === 0 && !codingContext && staysTrue(message) && (await isFeatureOn("ready-answers", user));
    const told = business + aboutIonexa + skillsText + workModeInstruction(workMode);
    const readyFor = readyOn ? readyKey({ question: message, locale, model: `${MODEL}:${next}`, told: systemStaticPrefix + told }) : null;
    const askedAgain = again && readyFor !== null;
    if (askedAgain) await countReady(user.id, "again");
    const ready = readyFor && !askedAgain ? await findReady(user.id, readyFor) : null;
    if (ready) {
      if (isFreeMessage) await releaseFreeChatMessage(user.id);
      const given = await giveReady({ supabase, userId: user.id, message, ready, plan, free: bypassCredits || isFreeMessage, freeRemaining: isFreeMessage && freeGrant?.granted ? freeGrant.remaining + 1 : null });
      if (given) return given;
      if (isFreeMessage) await consumeFreeChatMessage(user.id, plan?.slug ?? "free", legacy);
    }

    // The pre-check runs before the conversation history is loaded, so it
    // sizes on the message and system prompt alone. The real reserve, taken
    // just before the stream, adds the history — see reserveCredits below.
    const estimate = estimateForAction(
      "chatMessage",
      {
        model: MODEL,
        inputChars: message.length + systemPrompt.length + (currentAttachmentContent ? attachmentInputChars(currentAttachmentContent) : 0),
        // The tool is offered on every message but only billed when the
        // model really searches. Budgeting for one keeps the hold from
        // being short on the replies that do search, and the difference
        // is released when they don't.
        expectedWebSearches: 1,
        planSlug: plan?.slug ?? null,
      },
      pricingConfig,
      accountCreditPriceEur
    );

    if (!bypassCredits && !isFreeMessage) {
      const check = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!check.ok) {
        return NextResponse.json({
          ok: true,
          rateLimited: true,
          // The case by name (`code`, and the `outOfCredits` flag the
          // stream's own refusal carries too) and the two numbers, so the
          // screen says it in the reader's language
          // (components/chat/chat-workspace.tsx) — a Free account whose
          // free messages ran out read the English on a Greek screen
          // (scripts/tests/first-task-edges.prodtest.mjs); `message` is the
          // English sentence for logs and anything that reads this route raw.
          code: "insufficientCredits",
          outOfCredits: true,
          message: insufficientCreditsMessage(check.remaining, estimate.reserveCredits),
          available: check.remaining,
          needed: estimate.reserveCredits,
        });
      }
    }

    // Resolve the conversation: reuse an existing one (verifying ownership
    // via RLS — a stranger's id simply won't be found) or start a new one,
    // titled from this first message so it doesn't need a second write.
    let isNewConversation = false;
    let newConversationTitle: string | undefined;
    if (conversationId) {
      const { data: existing, error: convError } = await supabase
        .from("chat_conversations")
        .select("id")
        .eq("id", conversationId)
        .maybeSingle();

      if (convError) {
        logApiError("/api/chat", convError, { stage: "load_conversation" });
        if (isFreeMessage) await releaseFreeChatMessage(user.id);
        return NextResponse.json(
          { ok: false, error: "Could not load that conversation." },
          { status: 500 }
        );
      }
      if (!existing) {
        if (isFreeMessage) await releaseFreeChatMessage(user.id);
        return NextResponse.json(
          { ok: false, error: CONVERSATION_NOT_FOUND },
          { status: 404 }
        );
      }
    } else {
      newConversationTitle = truncateTitle(message);
      const { data: newConversation, error: createConvError } = await supabase
        .from("chat_conversations")
        .insert({ user_id: user.id, title: newConversationTitle, ...(helper ? { helper_id: helper.id } : {}) })
        .select("id")
        .single();

      if (createConvError || !newConversation) {
        logApiError("/api/chat", createConvError, { stage: "create_conversation" });
        if (isFreeMessage) await releaseFreeChatMessage(user.id);
        return NextResponse.json(
          { ok: false, error: CONVERSATION_CREATE_FAILED },
          { status: 500 }
        );
      }
      conversationId = newConversation.id;
      isNewConversation = true;
    }

    // The conversation exists now, so the membership edge can be written.
    // Only on the message that created it — see above.
    if (isNewConversation && activeProjectId) {
      await linkConversationToProject(supabase, user.id, conversationId!, activeProjectId);
    }

    // Prior turns for context (oldest first) — empty for a brand-new
    // conversation, since there's nothing to load yet.
    // With the switch on, what earlier messages carried is read too, so a
    // PDF attached two messages ago is still what "and on page 3?" is
    // about. A database without the column yet (the migration is pasted
    // by hand) answers as before.
    const readHistory = (columns: string) =>
      supabase
        .from("chat_messages")
        .select(columns)
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: false })
        .limit(HISTORY_LIMIT);
    let { data: historyRows, error: historyError } = askedAgain ? { data: [], error: null } : await readHistory(attachmentsOn ? `role, content, attachments${apps.length > 0 ? ", provenance" : ""}` : "role, content");
    if (attachmentsOn && isMissingColumn(historyError)) {
      ({ data: historyRows, error: historyError } = await readHistory("role, content"));
    }

    if (historyError) {
      logApiError("/api/chat", historyError, { stage: "load_history" });
      if (isFreeMessage) await releaseFreeChatMessage(user.id);
      return NextResponse.json(
        { ok: false, error: "Could not load conversation history." },
        { status: 500 }
      );
    }

    const history = ((historyRows ?? []).reverse() as unknown as {
      role: "user" | "assistant";
      content: string;
      attachments?: unknown;
      provenance?: unknown;
    }[]).map(({ provenance: basis, ...turn }) => {
      // What was proposed to an app under that answer, and whether it was done: «did it go?» is a fair next question.
      const ask = apps.length > 0 && turn.role === "assistant" ? readAsk((basis as { app?: unknown } | null)?.app) : null;
      return ask ? { ...turn, content: `${turn.content}\n\n${askForLater(ask)}` } : turn;
    });
    // What the conversation carried before this message, within the caps,
    // read now; this message's own were read above.
    const earlierAttachments = attachmentsOn
      ? conversationAttachments(
          history.filter((m) => m.role === "user").map((m) => parseStoredAttachments(m.attachments, user.id)),
          currentAttachments
        ).filter((a) => !currentAttachments.includes(a))
      : [];
    const earlierAttachmentContent =
      earlierAttachments.length > 0 ? await loadAttachmentContent(supabase, user.id, earlierAttachments, "/api/chat") : null;
    const attachmentBlocks = [...(earlierAttachmentContent?.blocks ?? []), ...(currentAttachmentContent?.blocks ?? [])];
    const attachmentChars =
      (earlierAttachmentContent ? attachmentInputChars(earlierAttachmentContent) : 0) +
      (currentAttachmentContent ? attachmentInputChars(currentAttachmentContent) : 0);

    // Save the user's message right away so it's durable even if the
    // Claude call below fails.
    const userRow: Record<string, unknown> = { conversation_id: conversationId, user_id: user.id, role: "user", content: message };
    let { error: userMessageError } = await supabase
      .from("chat_messages")
      .insert(currentAttachments.length > 0 ? { ...userRow, attachments: currentAttachments } : userRow);
    if (currentAttachments.length > 0 && isMissingColumn(userMessageError)) {
      ({ error: userMessageError } = await supabase.from("chat_messages").insert(userRow));
    }

    if (userMessageError) {
      logApiError("/api/chat", userMessageError, { stage: "save_user_message" });
      return NextResponse.json(
        { ok: false, error: "Could not save your message." },
        { status: 500 }
      );
    }

    const anthropic = talker(new Anthropic({ apiKey }), await usesNext(user.id));
    const finalConversationId = conversationId;

    // THE STOP BUTTON — V4.6. The reader pressing ✕ aborts their fetch;
    // that reaches here as the request's abort signal (Node fires it when
    // the socket closes) and as cancel() on this stream. Both flip the
    // flag and abort whichever Anthropic stream is in flight, and the
    // loop below settles for what was produced up to that moment: the
    // input side from message_start, the output side COUNTED from the
    // text that arrived. A full price for a reply that was cut would be a
    // charge without delivery.
    const stopped = { value: false };
    let activeStream: { abort: () => void } | null = null;
    const requestStop = () => {
      if (stopped.value) return;
      stopped.value = true;
      try {
        activeStream?.abort();
      } catch {
        /* already finished */
      }
    };
    work.addEventListener("abort", requestStop);
    // The client is gone once stopped, so a write into the response is a
    // write into a closed stream. Guarded, not skipped by hope.
    const safeEnqueue = (controller: ReadableStreamDefaultController, chunk: Uint8Array) => {
      if (stopped.value) return;
      try {
        controller.enqueue(chunk);
      } catch {
        /* the reader cancelled between the check and the write */
      }
    };
    const safeClose = (controller: ReadableStreamDefaultController) => {
      try {
        controller.close();
      } catch {
        /* already closed by the cancel */
      }
    };

    const stream = new ReadableStream({
      cancel() {
        // A closed page cancels the stream too. With work going on after a
        // refresh (the signal is not the request's own — src/lib/work/stop.ts),
        // only the Stop press stops it, through `work` above.
        if (work === request.signal) requestStop();
      },
      async start(controller) {
        controller.enqueue(
          ndjsonLine({
            type: "meta",
            conversationId: finalConversationId,
            isNewConversation,
            title: newConversationTitle,
            // WHAT THIS ANSWER WAS BUILT FROM (V4.6 #9). Arithmetic on the
            // rows that went into the prompt, not a claim the model made —
            // so the line under the answer stays true even when the answer
            // above it is wrong. Omitted entirely when nothing was read;
            // an empty sources line is a fourth way of saying nothing.
            provenance: hasProvenance(provenance) ? provenance : undefined,
            // So the composer can say how many free messages are left the
            // moment one is used, rather than on the next page load.
            freeMessage: isFreeMessage,
            freeRemaining: freeGrant?.granted ? freeGrant.remaining : undefined,
            // "This message is large — it will be charged." Sent whenever a
            // message fell outside the free envelope (by size or by the
            // FREE_CHAT_MAX_COST_EUR estimate), with the rough charge, so
            // the client can explain the paid path instead of the user
            // wondering where a free message went.
            largeMessage: largeMessageReason
              ? { reason: largeMessageReason, estimatedCredits: estimate.estimatedCredits }
              : undefined,
          })
        );

        let assistantText = "";
        // THE MEMORY MARKER, held back from the screen as it streams
        // (lib/chat/memory-citations.ts): only when the memories were numbered.
        const memoryHoldback = citeMemories ? new MemoryMarkerHoldback() : null;
        let memoriesUsed: { id: string | null; text: string }[] = [];
        // THE SKILL IT FOLLOWS, named on a first line nobody sees: taken off
        // before the text is counted, kept or shown (lib/skills/use.ts).
        const skillMark = shownSkills.length > 0 ? new SkillMark(shownSkills.length) : null;
        let lastRoundBlocks: Anthropic.ContentBlock[] = [];
        let webSearchCount = 0;
        // The answer came in one go, with no tool between its parts (lib/ready/key.ts mayKeep).
        let wholeAtOnce = false;

        // RESERVE, now that the full request (history included) is known.
        // Taken inside the stream but BEFORE the Anthropic call, so a
        // second concurrent message sees a balance that already excludes
        // this one.
        const costs = new CostAccumulator();

        // THE ACTIVITY TIMELINE OF THIS ANSWER — V6.2 2.1, slice 6. Sent
        // whole on every change (at most MAX_CHAT_STEPS short entries), so
        // the client only ever replaces it; closed in the `done` frame.
        // Never stored, and never priced per step: lib/chat/chat-timeline.ts
        // says why.
        let chatTimeline: ChatTimelineEntry[] = [];
        const sendTimeline = () =>
          safeEnqueue(controller, ndjsonLine({ type: "timeline", steps: chatTimelineForClient(chatTimeline, null) }));
        const markStep = (label: ChatStep) => {
          const next = markChatStep(chatTimeline, label, new Date().toISOString());
          if (next === chatTimeline) return;
          chatTimeline = next;
          sendTimeline();
        };
        // Empty until the pre-check runs. An absent key is "not asked" —
        // a follow-up message, or a free one — and must never be read as
        // "clear", which is a decision somebody made.
        let clarificationRecord: Record<string, unknown> = {};

        // ================================================================
        // STOP AND ASK, BEFORE ANYTHING IS HELD — V5 #6.
        //
        // The other four surfaces run this check before they build; chat
        // did not run it at all, which meant the one place a person
        // actually talks to the product was the one place it always
        // guessed.
        //
        // WHERE IT SITS IS THE DESIGN. Above the reservation, so a
        // message that turns into a question never takes a hold and never
        // reaches the model at all; the person is asked instead of being
        // answered at length about the wrong thing.
        //
        // ONLY ON THE OPENING MESSAGE, and this is the rule that keeps it
        // from being unbearable. A chat is a conversation: someone who
        // wanted to be asked would have asked, and interrupting the
        // fourth message of a thread to request a detail the thread
        // already contains is worse than a slightly generic answer. So a
        // conversation with history is never interrupted — the free
        // reader is not even consulted. One question, at the start, or
        // none.
        //
        // WHAT IT COSTS. Nothing on a clear message: lib/ai/ambiguity.ts
        // is free and synchronous, and it decides most of them. A message
        // it cannot decide reaches one Sonnet call of a few hundred
        // tokens — settled under its own feature, so a thread that ended
        // in a question and one that ended in an answer are separate rows
        // rather than an average of the two.
        //
        // NOT WHEN THE MESSAGE CARRIES A FILE (package 9). The check reads
        // the words alone, and «Κάνε μου περίληψη» without the PDF it is
        // about reads as a request with nothing to summarise: the person
        // who attached the document was asked which one (found 2026-10-08,
        // scripts/tests/chat-attachments-edges.prodtest.mjs). The file is
        // what "this" is.
        if (apiKey && history.length === 0 && !isFreeMessage && !skipClarification && currentAttachments.length === 0) {
          try {
            const decision = await checkNeedsClarification("chat", message, costs, null, user.id);
            clarificationRecord = clarificationMetadata(decision);
            if (decision.needsClarification) {
              controller.enqueue(
                ndjsonLine({
                  type: "clarify",
                  questions: decision.questions,
                  questionSuggestions: decision.suggestions,
                })
              );
              // The check itself really ran and really cost tokens. It is
              // settled here whether or not an answer follows, for the
              // same reason api/websites/generate settles its pre-check:
              // an AI call that happened must be charged regardless of
              // what happens next.
              if (costs.callCount > 0) {
                await settleReservation({
                  userId: user.id,
                  reservationId: "",
                  feature: "chat_clarify",
                  costs,
                  plan,
                  bypassCharge: bypassCredits,
                  metadata: { conversationId: finalConversationId, ...clarificationRecord },
                });
              }
              controller.close();
              return;
            }
          } catch (err) {
            // Best-effort, exactly like the other four surfaces: a hiccup
            // in the pre-check must never be the reason a message goes
            // unanswered. Falls through and answers.
            logApiError("/api/chat", err, { stage: "clarification_check" });
          }
        }

        // A free message runs in a smaller envelope than a paid one: a
        // short history window, a shorter reply, and no web search. That
        // is what makes the worst case affordable enough to give away —
        // see lib/billing/free-chat.ts for the arithmetic. Paid messages
        // are completely unchanged.
        const effectiveHistory = isFreeMessage
          ? history.slice(-freeLimits.historyLimit)
          : history;
        const effectiveMaxTokens = isFreeMessage
          ? freeLimits.maxOutputTokens
          : MAX_TOKENS;
        // Explicitly typed: the array is heterogeneous now (a server tool
        // plus, sometimes, a custom one), and the ternary's inferred type
        // would not accept both.
        const effectiveTools: Anthropic.ToolUnion[] = isFreeMessage
          ? []
          : [WEB_SEARCH_TOOL, ...(integrationSearchTool ? [integrationSearchTool] : []), ...(apps.length > 0 ? [appTool(apps)] : [])];

        const historyChars = effectiveHistory.reduce((sum, m) => sum + m.content.length, 0);
        const streamEstimate = estimateForAction(
          "chatMessage",
          {
            model: MODEL,
            inputChars: message.length + historyChars + systemPrompt.length + attachmentChars,
            expectedWebSearches: isFreeMessage ? 0 : 1,
            planSlug: plan?.slug ?? null,
          },
          pricingConfig,
          accountCreditPriceEur
        );

        let reservationId = "";
        if (!bypassCredits && !isFreeMessage) {
          const reservation = await reserveCredits(user.id, streamEstimate.reserveCredits, "chat_message", {
            conversationId: finalConversationId,
            estimatedCredits: streamEstimate.estimatedCredits,
          });
          if (!reservation.ok) {
            controller.enqueue(
              ndjsonLine({
                type: "error",
                error:
                  reservation.reason === "insufficient"
                    ? `Not enough credits for this message (you have ${reservation.available}, this needs about ${streamEstimate.reserveCredits}). No credits were charged.`
                    : "Could not reserve credits for this message. No credits were charged — please try again.",
                outOfCredits: reservation.reason === "insufficient",
                // The hold itself failed: nothing was held, so nothing was
                // charged, and the screen says so rather than «we cannot
                // confirm» (components/chat/use-chat-failure-words.ts).
                ...(reservation.reason === "insufficient"
                  ? { available: reservation.available, needed: streamEstimate.reserveCredits }
                  : { code: "serverError", creditsRefunded: true }),
              })
            );
            controller.close();
            return;
          }
          reservationId = reservation.reservationId;
        }

        try {
          void recordAiCallForDailySpend(streamEstimate.estimatedCredits);

          // The conversation as sent to the model. It grows only when the
          // model asks to use the integration tool: an assistant turn
          // carrying the tool_use block, then a user turn carrying the
          // result. Without a connected integration this loop runs exactly
          // once and is indistinguishable from the single call that was
          // here before.
          // THE HISTORY IS CACHED TOO — the single largest block a chat
          // request sends (39% of it at twenty turns), and every one of
          // those turns is text the model was already sent verbatim on
          // the previous request. A conversation is append-only, which is
          // the shape a prefix cache wants: the breakpoint goes on the
          // last history turn, so this request reads what the previous
          // one wrote. See lib/ai/cached-system.ts.
          // GREEK TYPED ON AN ENGLISH LAYOUT ("uelv" for θέλω) is read for
          // the model beside the original (lib/text/greek-keyboard.ts). Only
          // what is SENT changes; the stored message stays as typed.
          const sentMessage = withGreekKeyboardNote(message);
          const conversation = buildCachedMessages(
            effectiveHistory,
            sentMessage,
            MODEL
          ) as Anthropic.MessageParam[];
          // THE ATTACHMENTS RIDE ON THIS TURN: the documents and images
          // first, the question after them, as the model reads best.
          if (attachmentBlocks.length > 0) {
            conversation[conversation.length - 1] = {
              role: "user",
              content: [
                ...attachmentBlocks,
                {
                  type: "text",
                  text:
                    "Τα παραπάνω τα επισύναψε ο χρήστης σε αυτή τη συζήτηση. Όταν απαντάς από ένα έγγραφο, γράψε σε ποια σελίδα το βρήκες· " +
                    "αν η απάντηση δεν υπάρχει σε αυτά, πες το.",
                },
                { type: "text", text: sentMessage },
              ],
            };
          }

          // The last round's blocks, kept for the numbered sources: the web
          // search citations live on them (lib/chat/web-sources.ts).
          lastRoundBlocks = [];
          markStep("thinking");
          for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
            const claudeStream = anthropic.messages.stream({
              model: MODEL,
              max_tokens: effectiveMaxTokens,
              system: buildCachedSystem({
                staticPrefix: systemStaticPrefix,
                perUserBlock: isFreeMessage && integrationInstruction ? systemPerUser.replace(integrationInstruction, () => withoutTools(connected)) : systemPerUser,
                dynamicSuffix: systemDynamicSuffix,
                model: MODEL,
              }),
              messages: conversation,
              tools: effectiveTools,
            });
            activeStream = claudeStream;
            // A stop that arrived while the previous round was being
            // settled must still stop this one.
            if (stopped.value) claudeStream.abort();

            // THE PHASES, AS THEY OPEN (lib/chat/chat-timeline.ts): a web
            // search block starting is the search, its result block says
            // how many sources came back, the first word is the writing.
            claudeStream.on("streamEvent", (event) => {
              if (event.type !== "content_block_start") return;
              const block = event.content_block;
              if (block.type === "server_tool_use" && block.name === "web_search") markStep("searching_web");
              else if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
                chatTimeline = addChatEvidence(chatTimeline, { key: "sources", count: block.content.length });
                sendTimeline();
              }
            });
            claudeStream.on("text", (delta) => {
              markStep("writing");
              const said = skillMark ? skillMark.push(delta) : delta;
              assistantText += said;
              const shown = memoryHoldback ? memoryHoldback.push(said) : said;
              if (shown) safeEnqueue(controller, ndjsonLine({ type: "delta", text: shown }));
            });

            let finalResponse: Anthropic.Message;
            try {
              finalResponse = await claudeStream.finalMessage();
            } catch (err) {
              if (!stopped.value) throw err;
              // STOPPED. Charge what was produced and nothing else.
              //
              // message_start carried the input side (prompt, cache
              // reads, cache writes) and it is in the stream's snapshot;
              // the output side never arrived, so it is counted from
              // the text that did. The counter is a free call; if it
              // fails, the script-aware estimate stands in and says so
              // on the cost row.
              const snapshot = claudeStream.currentMessage?.usage ?? null;
              let outputTokens: number;
              let counted = true;
              try {
                const count = await anthropic.messages.countTokens({
                  model: MODEL,
                  messages: [{ role: "user", content: assistantText || "." }],
                });
                outputTokens = assistantText ? count.input_tokens : 0;
              } catch {
                counted = false;
                outputTokens = estimateOutputTokensFromText(assistantText);
              }
              costs.record("generation", partialUsage(snapshot, outputTokens), claudeStream.currentMessage?.model || MODEL);
              webSearchCount += snapshot?.server_tool_use?.web_search_requests ?? 0;

              if (!assistantText.trim()) {
                // Stopped before a single word: nothing delivered,
                // nothing charged, and a free message is not used up.
                await releaseReservation(user.id, reservationId);
                if (isFreeMessage) await releaseFreeChatMessage(user.id);
                safeClose(controller);
                return;
              }

              // What was written is kept — in the thread and in the
              // database — and settled for. In a helper below the
              // handler, so the chat's ONE ordinary settlement stays the
              // one that follows memory extraction (billing-coverage
              // section 12 reads the order of the two calls).
              await settleStoppedTurn({
                supabase,
                userId: user.id,
                conversationId: finalConversationId!,
                // A marker being written when Stop arrived is not part of the answer.
                assistantText: memoryHoldback ? assistantText.split(MEMORY_MARK_OPEN)[0].trimEnd() : assistantText,
                reservationId,
                costs,
                plan,
                bypassCredits,
                isFreeMessage,
                outputTokens,
                counted,
                webSearchCount,
                estimatedCredits: streamEstimate.estimatedCredits,
                reservedCredits: bypassCredits || isFreeMessage ? 0 : streamEstimate.reserveCredits,
                routing: shadowRouteSafe({ feature: "chat_message", text: message }),
              });
              safeClose(controller);
              return;
            }
            // Every round is recorded. A turn that searched the user's mail
            // and then answered is two model calls, and both are settled
            // against the same reservation — a loop that recorded only its
            // last round would charge for part of the work it did.
            costs.record("generation", finalResponse.usage, finalResponse.model || MODEL);
            webSearchCount += finalResponse.usage.server_tool_use?.web_search_requests ?? 0;
            lastRoundBlocks = finalResponse.content;

            const toolUses = finalResponse.content.filter(
              (block): block is Anthropic.ToolUseBlock =>
                block.type === "tool_use" && (block.name === SEARCH_TOOL_NAME || (apps.length > 0 && block.name === APP_TOOL))
            );
            // Not a tool round (or the ceiling is reached) — this is the
            // final answer. On the ceiling the model simply never sees
            // another result, and answers with what it has.
            wholeAtOnce = round === 0 && finalResponse.stop_reason === "end_turn";
            if (toolUses.length === 0 || round === MAX_TOOL_ROUNDS) break;

            conversation.push({ role: "assistant", content: finalResponse.content });
            markStep("searching_data");
            const answerOne = async (toolUse: (typeof toolUses)[number]) => {
                // An app is read while the answer is written; anything else waits for a press, as a card under it. One card.
                if (toolUse.name === APP_TOOL) {
                  const used = await askAppFromChat({ userId: user.id, input: toolUse.input, servers: apps, asked: waits.ask !== null });
                  if (used.ask) waits.ask = used.ask;
                  return { type: "tool_result" as const, tool_use_id: toolUse.id, content: used.content };
                }
                const executed = await executeSearchTool({ userId: user.id, input: toolUse.input, timeZone });
                return {
                  type: "tool_result" as const,
                  tool_use_id: toolUse.id,
                  content: executed.content,
                };
            };
            // One after the other when an app is among them, so that there is one card and not two.
            const results: Anthropic.ToolResultBlockParam[] = [];
            if (toolUses.some((u) => u.name === APP_TOOL)) for (const toolUse of toolUses) results.push(await answerOne(toolUse));
            else results.push(...(await Promise.all(toolUses.map(answerOne))));
            conversation.push({ role: "user", content: results });
          }
        } catch (err) {
          logApiError("/api/chat", err, { stage: "anthropic_stream" });
          await releaseReservation(user.id, reservationId);
          if (isFreeMessage) await releaseFreeChatMessage(user.id);
          const errMessage = err instanceof Error ? err.message : "Chat request failed.";
          controller.enqueue(
            ndjsonLine({
              type: "error",
              error: `${errMessage} No credits were charged — please try again.`,
              // Said as values too, so the screen says it in its language:
              // the AI service failed, nothing was kept, and the free
              // message is back.
              code: "upstreamUnavailable",
              creditsRefunded: true,
              freeRemaining: isFreeMessage && freeGrant?.granted ? freeGrant.remaining + 1 : undefined,
            })
          );
          controller.close();
          return;
        }

        // An answer shorter than the skill's own line was still being held.
        const late = skillMark?.finish() ?? "";
        if (late) {
          assistantText += late;
          const shown = memoryHoldback ? memoryHoldback.push(late) : late;
          if (shown) safeEnqueue(controller, ndjsonLine({ type: "delta", text: shown }));
        }
        const followed = skillMark?.used ? shownSkills[skillMark.used - 1] : namedOne;
        const skillUsed = followed ? { id: followed.id, name: followed.name } : null;

        // The held tail: a marker is taken off the answer and read; anything
        // else that was held is shown now, so nothing written is lost.
        if (memoryHoldback) {
          const finished = memoryHoldback.finish(memories.length);
          if (finished.release) safeEnqueue(controller, ndjsonLine({ type: "delta", text: finished.release }));
          assistantText = takeMemoryMarker(assistantText, memories.length).text;
          memoriesUsed = citedMemories(memories, finished.cited);
          await tellMemories(user, memoriesUsed.map((m) => m.id), "chat");
        }

        if (!assistantText.trim()) {
          await releaseReservation(user.id, reservationId);
          if (isFreeMessage) await releaseFreeChatMessage(user.id);
          controller.enqueue(
            ndjsonLine({
              type: "error",
              error: "The model did not return a response. No credits were charged — please try again.",
              code: "upstreamUnavailable",
              creditsRefunded: true,
              freeRemaining: isFreeMessage && freeGrant?.granted ? freeGrant.remaining + 1 : undefined,
            })
          );
          controller.close();
          return;
        }

        // Memory extraction runs BEFORE settlement, not after.
        //
        // It is a second real Claude call, and while it sat after the
        // settle it could not be billed at all — the accumulator had
        // already been spent. Running it first folds its tokens into the
        // same settlement as the reply, so one chat turn is one charge
        // covering both calls. Nothing about user-visible latency
        // changes: the reply has already fully streamed by this point
        // either way. Best-effort, and awaited so it reliably finishes
        // before the response stream closes (see lib/chat/memory.ts).
        if (memoryActive) {
          await extractAndStoreMemory({
            supabase,
            userId: user.id,
            conversationId: finalConversationId!,
            userMessage: message,
            assistantMessage: assistantText,
            costs,
            brand: true,
            contacts: businessContactsOn,
            care: await isFeatureOn("memory-care", user),
          });
        }

        // Confirmed success — a real reply streamed all the way through,
        // so this is the one place the message actually gets charged.
        // Settlement charges the real measured cost and releases the rest
        // of the hold; the separate per-search deduction is gone because
        // searches are already inside the usage recorded above.
        const settlement = await settleReservation({
          userId: user.id,
          reservationId,
          feature: isFreeMessage ? "chat_free" : "chat_message",
          costs,
          plan,
          bypassCharge: bypassCredits || isFreeMessage,
          metadata: {
            conversationId: finalConversationId,
            // The 2.13 router's decision from the user's own words, in
            // the shadow (lib/ai/routing/shadow.ts): recorded, not used.
            routing: shadowRouteSafe({ feature: "chat_message", text: message }),
            webSearches: webSearchCount,
            replyChars: assistantText.length,
            estimatedCredits: streamEstimate.estimatedCredits,
            reservedCredits: bypassCredits || isFreeMessage ? 0 : streamEstimate.reserveCredits,
            freeMessage: isFreeMessage,
            freeRemaining: isFreeMessage && freeGrant?.granted ? freeGrant.remaining : undefined,
            attachedPdfs: attachmentsOn ? currentAttachments.filter((a) => a.kind === "pdf").length : undefined,
            attachedImages: attachmentsOn ? currentAttachments.filter((a) => a.kind === "image").length : undefined,
            memoriesUsed: citeMemories ? memoriesUsed.length : undefined,
            ...clarificationRecord,
          },
        });
        diagLog(
          `[billing] chat_message settled: ${JSON.stringify({
            userId: user.id,
            conversationId: finalConversationId,
            realCostUsd: settlement.realCostUsd,
            creditsCharged: settlement.creditsCharged,
            achievedMargin: settlement.achievedMargin,
            webSearches: webSearchCount,
          })}`
        );

        // NUMBERED SOURCES, when the answer searched the web: the numbers
        // and the definitions go INTO the stored text, so a reload shows
        // what the stream showed (lib/chat/web-sources.ts says why).
        const sourced = attachWebSources(assistantText, lastRoundBlocks);

        // A CHART UNDER THE ANSWER (the owner's «30. CHAT: ΓΡΑΦΗΜΑΤΑ,
        // ΔΙΑΓΡΑΜΜΑΤΑ ΚΑΙ ΚΑΡΤΕΣ ΜΕΣΑ ΣΤΗΝ ΑΠΑΝΤΗΣΗ», 2026-10-31, Κομμάτι
        // 1): computed by code, from the attached data_analyses row,
        // AFTER the model has already answered — the model never sees a
        // row and never returns a number that gets drawn
        // (lib/presentations/deck-charts.ts holds Slides to the same
        // rule, lib/chat/answer-chart.ts says where it is kept). A file
        // whose columns allow no chart, or any failure reading it, is
        // simply no chart — never a blocked answer, since the chart adds
        // to the answer rather than being it.
        let chart: SlideChart | null = null;
        const dataAttachment = chatChartsOn ? currentAttachments.find((a) => a.kind === "data") : undefined;
        if (dataAttachment && dataAttachment.kind === "data") {
          const { data: dataRow, error: dataRowError } = await supabase
            .from("data_analyses")
            .select("id, file_name, title, headers, rows, profile")
            .eq("id", dataAttachment.dataId)
            .eq("user_id", user.id)
            .maybeSingle();
          if (dataRowError) {
            logApiError("/api/chat", dataRowError, { stage: "load_chart_data" });
          } else if (dataRow) {
            try {
              const charts = deckChartsFrom(
                {
                  dataId: dataAttachment.dataId,
                  file: String(dataRow.file_name ?? dataRow.title ?? ""),
                  headers: Array.isArray(dataRow.headers) ? (dataRow.headers as string[]) : [],
                  rows: Array.isArray(dataRow.rows) ? (dataRow.rows as string[][]) : [],
                  profile: (dataRow.profile ?? { rowCount: 0, columns: [], duplicateRows: 0, correlations: [] }) as TableProfile,
                },
                emailTranslator(locale)("presentations.chart.other")
              );
              chart = charts[0] ?? null;
            } catch (err) {
              logApiError("/api/chat", err, { stage: "compute_chart" });
            }
          }
        }
        const finalText = attachAnswerChart(sourced.text, chart);

        // The row's id goes back on `done`: the rating under the answer
        // (src/app/api/chat/messages/[id]/rating/route.ts) names it.
        // With the switch on, the row also keeps what the answer stood on
        // — the modules read and the remembered facts it named — so a
        // reload shows "From memory" as the stream did. A database without
        // the column (migration 20261018000000 not yet run) still saves the
        // answer, without it.
        const assistantInsert = {
          conversation_id: finalConversationId,
          user_id: user.id,
          role: "assistant",
          content: finalText,
        };
        const saveAssistant = (row: Record<string, unknown>) => supabase.from("chat_messages").insert(row).select("id").single();
        let { data: assistantRow, error: assistantMessageError } = await saveAssistant(
          attachmentsOn ? { ...assistantInsert, provenance: { modules: hasProvenance(provenance) ? provenance : null, memories: memoriesUsed, ...(skillUsed ? { skill: skillUsed } : {}), ...(waits.ask ? { app: waits.ask } : {}) } } : assistantInsert
        );
        if (attachmentsOn && isMissingColumn(assistantMessageError)) {
          ({ data: assistantRow, error: assistantMessageError } = await saveAssistant(assistantInsert));
        }
        if (assistantMessageError) {
          logApiError("/api/chat", assistantMessageError, { stage: "save_assistant_message" });
        }
        // KEPT FOR THEM TO BE GIVEN AGAIN: a whole answer that stood on nothing that changes.
        if (readyFor && assistantRow?.id && mayKeep({ whole: wholeAtOnce, searched: webSearchCount > 0, tool: waits.ask !== null, chart: chart !== null, memories: memories.length, told: citeMemories, used: memoriesUsed.length })) {
          await keepReady({ userId: user.id, key: readyFor, messageId: assistantRow.id, answer: finalText, credits: settlement.wouldHaveChargedCredits ?? settlement.creditsCharged, costUsd: settlement.realCostUsd });
        }

        // Touches updated_at via the set_updated_at trigger so the
        // conversation resorts to the top of the list; harmless no-op on a
        // brand-new conversation, whose updated_at is already "now".
        const { error: touchError } = await supabase
          .from("chat_conversations")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", finalConversationId);
        if (touchError) {
          logApiError("/api/chat", touchError, { stage: "touch_conversation" });
        }

        // The client needs to know what that reply cost. Without this the
        // charge existed only in the database: the counter did not move
        // until a full reload, and nothing said what had been spent.
        controller.enqueue(
          ndjsonLine({
            type: "done",
            messageId: assistantRow?.id ?? undefined,
            // The final text, only when it differs from what streamed — the
            // client swaps it in so the numbers and the chart appear
            // without a reload.
            content: finalText !== assistantText ? finalText : undefined,
            // The finished steps, with the last one closed — only for an
            // answer that searched; a plain one has nothing to show.
            timeline: chatTimelineWorthShowing(chatTimeline)
              ? chatTimelineForClient(chatTimeline, new Date().toISOString())
              : undefined,
            usage: buildUsageReceipt({
              creditsCharged: settlement.creditsCharged,
              bypass: bypassCredits || isFreeMessage,
              wouldHaveCharged: null,
              freeRemaining: isFreeMessage && freeGrant?.granted ? freeGrant.remaining : null,
            }),
            // The remembered facts this answer said it used — shown under it.
            memoriesUsed: memoriesUsed.length > 0 ? memoriesUsed : undefined,
            // The skill it followed, and whether this work is worth one
            // (the third conversation that asks for it: lib/skills/again.ts).
            skill: skillUsed ?? undefined,
            // What waits for a press in a connected app: only when it was kept, since the press reads it from there.
            app: (assistantRow?.id && waits.ask) || undefined,
            suggestSkill: (skillsOn && !skillUsed && (await worthASkill(supabase, user.id, message, finalConversationId!))) || undefined,
          })
        );
        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  } catch (err) {
    logApiError("/api/chat", err);
    return NextResponse.json(
      { ok: false, error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}

/**
 * THE STOPPED TURN'S SETTLEMENT — V4.6.
 *
 * Called from the stream's abort branch once the partial usage is on the
 * accumulator. Saves what was written (so it is still there after a
 * reload), settles for exactly the measured partial usage, marks the cost
 * row `stopped` with whether the output figure was counted or estimated,
 * and touches the conversation so it sorts to the top. Nothing here runs
 * memory extraction: a reply the reader cut short is not a turn to learn
 * from, and the tokens it would cost would be charged to somebody who
 * pressed Stop.
 */
async function settleStoppedTurn(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  conversationId: string;
  assistantText: string;
  reservationId: string;
  costs: CostAccumulator;
  plan: Awaited<ReturnType<typeof resolveEffectivePlan>>;
  bypassCredits: boolean;
  isFreeMessage: boolean;
  outputTokens: number;
  counted: boolean;
  webSearchCount: number;
  estimatedCredits: number;
  reservedCredits: number;
  routing: ShadowDecision | undefined;
}): Promise<void> {
  const { supabase, userId, conversationId, assistantText, bypassCredits, isFreeMessage } = params;
  const { error: partialSaveError } = await supabase.from("chat_messages").insert({
    conversation_id: conversationId,
    user_id: userId,
    role: "assistant",
    content: assistantText,
  });
  if (partialSaveError) {
    logApiError("/api/chat", partialSaveError, { stage: "save_stopped_message" });
  }
  const settlement = await settleReservation({
    userId,
    reservationId: params.reservationId,
    feature: isFreeMessage ? "chat_free" : "chat_message",
    costs: params.costs,
    plan: params.plan,
    bypassCharge: bypassCredits || isFreeMessage,
    metadata: {
      conversationId,
      stopped: true,
      outputTokensCounted: params.counted,
      webSearches: params.webSearchCount,
      replyChars: assistantText.length,
      estimatedCredits: params.estimatedCredits,
      reservedCredits: params.reservedCredits,
      freeMessage: params.isFreeMessage,
      routing: params.routing,
    },
  });
  diagLog(
    `[billing] chat_message STOPPED and settled: ${JSON.stringify({
      userId,
      conversationId,
      replyChars: assistantText.length,
      outputTokens: params.outputTokens,
      counted: params.counted,
      creditsCharged: settlement.creditsCharged,
    })}`
  );
  await supabase
    .from("chat_conversations")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", conversationId);
}
