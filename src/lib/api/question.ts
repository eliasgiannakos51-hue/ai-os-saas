/**
 * WHAT A PROGRAM MAY ASK (docs/QUEUE.md PAR-28): one question, or a conversation so far, and how to answer. Read here word for word, and what is
 * not that is refused with what is wrong, in English, because a programmer reads it.
 *
 * Pure: scripts/tests/public-api.test.mjs runs it.
 */
export type Said = { role: "user" | "assistant"; content: string };
export type Question = { messages: Said[]; instructions: string; /** What the business profile says, in the answer: only when it is asked for, because whoever asks may read all of it. */ business: boolean; web: boolean };
export const MOST_CHARS = 40_000, MOST_MESSAGES = 40, MOST_INSTRUCTIONS = 4_000;

export function readQuestion(raw: unknown): { ok: true; value: Question } | { ok: false; why: string } {
  const no = (why: string) => ({ ok: false as const, why });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return no("Send a JSON object.");
  const b = raw as Record<string, unknown>;
  for (const k of Object.keys(b)) if (!["question", "messages", "instructions", "business", "web"].includes(k)) return no(`There is no field "${k.slice(0, 40)}".`);
  if ((b.question === undefined) === (b.messages === undefined)) return no('Send either "question" or "messages".');
  if (b.instructions !== undefined && (typeof b.instructions !== "string" || b.instructions.length > MOST_INSTRUCTIONS)) return no(`"instructions" is text of at most ${MOST_INSTRUCTIONS} characters.`);
  for (const k of ["business", "web"]) if (b[k] !== undefined && typeof b[k] !== "boolean") return no(`"${k}" is true or false.`);
  const list = b.question !== undefined ? [{ role: "user", content: b.question }] : b.messages;
  if (!Array.isArray(list) || list.length === 0 || list.length > MOST_MESSAGES) return no(`"messages" has from 1 to ${MOST_MESSAGES} of them.`);
  const messages: Said[] = [];
  for (const m of list as { role?: unknown; content?: unknown }[]) {
    if ((m?.role !== "user" && m?.role !== "assistant") || typeof m.content !== "string" || !m.content.trim()) return no('Each message has a "role", "user" or "assistant", and "content" that is not empty.');
    // Two of the same side one after the other are one, as the model asks for.
    const last = messages.at(-1);
    if (last?.role === m.role) last.content += `\n\n${m.content}`; else messages.push({ role: m.role, content: m.content });
  }
  if (messages[0].role !== "user" || messages.at(-1)!.role !== "user") return no("The first and the last message are the user's.");
  if (messages.reduce((n, m) => n + m.content.length, 0) > MOST_CHARS) return no(`All of it together is at most ${MOST_CHARS} characters.`);
  return { ok: true, value: { messages, instructions: typeof b.instructions === "string" ? b.instructions.trim() : "", business: b.business === true, web: b.web === true } };
}
