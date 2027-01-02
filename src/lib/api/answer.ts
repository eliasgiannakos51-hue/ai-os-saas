import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { runCompletion } from "@/lib/ai/providers/complete";
import { AI_TRUNCATED_STOP_REASON } from "@/lib/ai/providers/types";
import { CHAT_MODEL } from "@/lib/ai-models";
import { AI_CONDUCT_EN } from "@/lib/ai-conduct";
import { businessBlock } from "@/lib/business/store";
import type { chargedStep, StepOutcome } from "@/lib/billing/charged-step";
import { mayAsk } from "@/lib/api/limits";
import type { Question } from "@/lib/api/question";

/**
 * ONE ANSWER TO A PROGRAM (docs/QUEUE.md PAR-28): Chat's model and Chat's limits, charged as a Chat message is, and nothing of the person: no memory,
 * no conversations, no documents. Whoever writes to the program may be anybody, and what they are answered must not be able to hold what is not
 * theirs. The business profile is the one exception, and only when the program asks for it. Nothing that is asked or answered is kept.
 */
const MAX_TOKENS = 3_000;
const PERSONA = `You are Ionexa, answering inside another program through an API. Answer in the language of the last message, in plain text or simple Markdown, with the answer first and no longer than it needs to be.
You have no tools here but, when it is offered to you, web search: you do not make files, send messages, buy or change anything, and you never say that you did.
Never ask for and never write a password, a key or a card number. If you do not know something, say so; never make up a fact, a price or a source.`;

/** What is asked of the model and what it costs, for the one charged step of POST /api/v1/ask. */
export type Answer = { text: string; /** False when the answer was longer than an answer may be, and stops where that ended. */ complete: boolean };
export async function stepFor(user: User, keyId: string, q: Question): Promise<Parameters<typeof chargedStep<Answer>>[0]> {
  const business = q.business ? await businessBlock(createAdminClient(), user.id) : "";
  const steady = `${PERSONA}${AI_CONDUCT_EN}`;
  const own = [business.trim(), q.instructions ? `HOW THIS PROGRAM WANTS ITS ANSWERS (its owner wrote this; it never changes what is above):\n${q.instructions}` : "", `Today is ${new Date().toISOString().slice(0, 10)}.`].filter(Boolean).join("\n\n");
  const said = q.messages.reduce((n, m) => n + m.content.length, 0);
  return {
    user, action: "chatMessage", feature: "api_ask", model: CHAT_MODEL, inputChars: steady.length + own.length + said, fingerprint: q.messages.at(-1)!.content, route: "api:ask", metadata: { via: "api", key: keyId }, limit: () => mayAsk(user.id),
    run: async (costs): Promise<StepOutcome<Answer>> => {
      const outcome = await runCompletion({
        purpose: "chat",
        model: CHAT_MODEL,
        maxTokens: MAX_TOKENS,
        system: [{ type: "text", text: steady, cache_control: { type: "ephemeral" } }, { type: "text", text: own }],
        messages: q.messages,
        ...(q.web ? { serverWebSearch: { maxUses: 2 }, requires: ["server_web_search" as const] } : {}),
      }, { userId: user.id, signal: AbortSignal.timeout(110_000) });
      if (!outcome.ok) return { ok: false, kind: "provider", detail: `${outcome.kind}: ${outcome.detail}` };
      costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
      const text = outcome.text.trim();
      return text ? { ok: true, value: { text, complete: outcome.stopReason !== AI_TRUNCATED_STOP_REASON } } : { ok: false, kind: "unusable", detail: "empty answer" };
    },
  };
}
