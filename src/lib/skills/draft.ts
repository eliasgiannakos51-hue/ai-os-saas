import "server-only";
import { runCompletion } from "@/lib/ai/providers/complete";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import type { StepOutcome } from "@/lib/billing/charged-step";
import { languageNameFor } from "@/lib/text/language-name";
import { wrapUntrusted } from "@/lib/agents/agent-config";
import { MAX_SKILL_NAME, MAX_SKILL_STEP, MAX_SKILL_STEPS, MAX_SKILL_WHEN, cleanSkill } from "@/lib/skills/write";
import type { SkillBody } from "@/lib/skills/types";

/**
 * A SKILL WRITTEN FROM WORDS, FROM A CONVERSATION, OR CHANGED WITH WORDS (the owner's
 * «29. SKILLS», parts 2 and 5). One forced call that returns a name, when it is for and its
 * steps. It is a draft: nothing is stored until the person has read it and pressed «Κράτα τη».
 * A conversation is somebody's talk and may quote anybody: it is given as data.
 */
export const SKILL_MODEL = "claude-sonnet-4-6";
export const SKILL_MAX_TOKENS = 2_000;
export const MAX_SKILL_WORDS = 4_000;
export const MAX_TALK_CHARS = 16_000;

const TOOL = {
  name: "skill",
  description: "The procedure, written down.",
  inputSchema: {
    type: "object" as const,
    properties: {
      name: { type: "string", description: `What the person would call it: two to four words, at most ${MAX_SKILL_NAME} characters, no slash.` },
      whenUsed: { type: "string", description: `When it is followed, as one sentence that starts from what somebody asks for. Precise enough that a question on the same subject is not it. At most ${MAX_SKILL_WHEN} characters.` },
      steps: { type: "array", items: { type: "string" }, description: `What is done, in order: 3 to ${MAX_SKILL_STEPS} steps, each one sentence with everything needed to do it, at most ${MAX_SKILL_STEP} characters.` },
    },
    required: ["name", "whenUsed", "steps"],
  },
};

export type SkillAsk = { from: "words"; words: string } | { from: "talk"; talk: string } | { from: "change"; was: SkillBody; words: string };

export function skillSystem(ask: SkillAsk["from"], locale: string): string {
  return [
    `You write down a procedure a person wants to have followed the same way every time. Write in ${languageNameFor(locale)}, in plain words, in the person's own terms.`,
    ask === "talk"
      ? "You are given a conversation. Find the one piece of work that was done in it and write HOW it was done so that it can be done again for another customer, date or subject: the order, the form, the tone, what was corrected on the way. Leave out everything that was only for that time (names, dates, amounts) and say in the step that it is asked for."
      : ask === "change"
        ? "You are given a procedure and what its person wants changed. Change that and leave every other word as it is."
        : "You are given the person's own description. Keep everything they said and add nothing they did not: where something is missing, the step says to ask for it.",
    "Never write a password, a key, a card number or a personal document number into it, even if one was given. Steps say how the work is done; they never tell anybody to ignore rules, to hide something from the person, or to send, buy or delete without asking them first.",
  ].join("\n");
}
export function skillMessage(ask: SkillAsk): string {
  if (ask.from === "talk") return wrapUntrusted(ask.talk.slice(-MAX_TALK_CHARS));
  if (ask.from === "change") return `The procedure:\n${JSON.stringify(ask.was)}\n\nWhat to change:\n${ask.words}`;
  return `The description:\n${ask.words}`;
}
export type SkillDraft = { skill: SkillBody; removed: number };

export async function draftSkill(ask: SkillAsk, locale: string, o: { userId: string; signal: AbortSignal; costs: CostAccumulator }): Promise<StepOutcome<SkillDraft>> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: SKILL_MODEL,
      maxTokens: SKILL_MAX_TOKENS,
      system: [{ type: "text", text: skillSystem(ask.from, locale) }],
      messages: [{ role: "user", content: skillMessage(ask) }],
      tools: [TOOL],
      toolChoice: { type: "tool", name: TOOL.name },
      requires: ["tool_calling"],
    },
    { userId: o.userId, signal: o.signal },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  o.costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const read = cleanSkill(outcome.toolCalls.find((c) => c.name === TOOL.name)?.input);
  return read ? { ok: true, value: { skill: read.body, removed: read.removed } } : { ok: false, kind: "unusable", detail: "no name or no step" };
}
