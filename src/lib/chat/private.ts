import type { AiMessage } from "@/lib/ai/providers/types";

/**
 * A TALK THAT IS KEPT NOWHERE (docs/QUEUE.md PAR-10; the switch "private-chat"): no conversation row, no
 * message row, no memory read or written. What was said lives in the page and is sent along with each
 * question; the page closes and it is gone. What stays is the charge, with its cost and none of its words.
 *
 * Pure and client-safe: scripts/tests/private-chat.test.mjs.
 */
export const PRIVATE_MODEL = "claude-sonnet-4-6";
export const PRIVATE_MAX_TOKENS = 2_500;
/** One thing said, and all of them together: what does not fit is left behind from the oldest. */
export const MAX_PRIVATE_WORDS = 8_000;
export const MAX_PRIVATE_TALK = 40_000;
export const MAX_PRIVATE_TURNS = 40;
export type PrivateTurn = { role: "user" | "assistant"; text: string };

/** What the page sent, read again: turns of the two, one after the other, ending with a question. Null when it is not that. */
export function readPrivate(raw: unknown): PrivateTurn[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 400) return null;
  const all: PrivateTurn[] = [];
  for (const r of raw) {
    const o = r as { role?: unknown; text?: unknown } | null, text = typeof o?.text === "string" ? o.text.trim() : "";
    if ((o?.role !== "user" && o?.role !== "assistant") || !text) return null;
    all.push({ role: o.role, text });
  }
  const last = all[all.length - 1];
  if (last.role !== "user" || last.text.length > MAX_PRIVATE_WORDS) return null;
  return fitPrivate(all);
}

/** The newest that fit, beginning with something the person said. */
export function fitPrivate(all: readonly PrivateTurn[]): PrivateTurn[] {
  let from = all.length - 1, chars = all[from].text.length;
  while (from > 0 && all.length - from < MAX_PRIVATE_TURNS && chars + all[from - 1].text.length <= MAX_PRIVATE_TALK) chars += all[--from].text.length;
  while (all[from].role !== "user") from++;
  // Two in a row from one side, where an answer failed or was stopped, are one.
  return all.slice(from).reduce<PrivateTurn[]>((out, t) => { const was = out[out.length - 1]; if (was?.role === t.role) was.text = `${was.text}\n\n${t.text}`; else out.push({ ...t }); return out; }, []);
}
export const privateMessages = (turns: readonly PrivateTurn[]): AiMessage[] => turns.map((t) => ({ role: t.role, content: t.text }));
export const privateChars = (system: string, turns: readonly PrivateTurn[]): number => system.length + turns.reduce((n, t) => n + t.text.length, 0);

/** What it is told beside the rules that every answer here follows (lib/ai-conduct.ts). */
export function privateSystem(language: string, rules: string): string {
  return [
    `You are Ionexa, a helpful assistant. Answer in ${language}, in plain words, directly and as briefly as the question allows.`,
    "This is a private conversation: it is kept nowhere, and you know nothing about the person except what they write here. Do not say that you remember them or that you will. If they ask, say that what is written here is gone when the page closes, and that only the charge for the answers is recorded.",
    "You cannot search the web, open their files or make documents, pictures or sites here. Where a question needs something newer than what you know, or one of those, say so in one sentence and tell them that Chat can do it.",
    rules,
  ].join("\n");
}
