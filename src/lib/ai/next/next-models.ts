/**
 * THE MODELS THAT COME NEXT, AND HOW THEY ARE CALLED (the owner's «ποιοτικό», and 2.6 of Part 18:
 * nothing stops when a model does; the switch "next-models").
 *
 * Almost everything here is written by Sonnet 4.6, which may be turned off from 2027-02-17
 * (lib/ai/model-retirements.ts). Its successor costs less and writes better, and the same request
 * sent to it is an error: it always thinks, inside the same budget as the answer; it takes no
 * temperature; and it cannot be made to use a tool, only asked. So a request is rewritten here, and
 * whatever goes wrong with the new one is answered by the old one as before.
 *
 * Read on 2027-01-01: platform.claude.com/docs/en/models/sonnet-5-6/migration-guide and the same of
 * Opus 5.5 and Haiku 5.5. Pure: scripts/tests/next-models.test.mjs runs it, and
 * scripts/tests/next-models.itest.mjs sends it to a stand-in that refuses what the real ones refuse.
 */
export type NextModel = { id: string; /** Whether it can be made to use a tool, and told not to think. */ takesOrders: boolean };
export const NEXT_MODELS: Record<string, NextModel> = {
  "claude-sonnet-4-6": { id: "claude-sonnet-5-6", takesOrders: false },
  "claude-opus-4-6": { id: "claude-opus-5-5", takesOrders: false },
  "claude-haiku-4-5": { id: "claude-haiku-5-5", takesOrders: true },
};
export const nextOf = (model: string): NextModel | null => NEXT_MODELS[model] ?? null;

type Tool = { name?: string; type?: string };
type Block = { type: "text"; text: string; cache_control?: unknown };
export type Params = {
  model: string;
  max_tokens: number;
  temperature?: number;
  system?: string | Block[];
  tools?: Tool[];
  tool_choice?: { type: string; name?: string };
  messages: { role: string; content: unknown }[];
};

/** Of the newer ones' tokens, the same words are about three in ten more. */
const MORE_TOKENS = 1.35;
/** What a request of this size is allowed to think on top of its answer. The guide says a thousand for a short answer and sixteen for a document. */
const room = (answer: number) => (answer <= 2_000 ? 2_000 : Math.min(16_000, Math.max(4_000, answer)));
export const MOST_OUTPUT = 128_000;

/** The tool a request insists on, or null. «any» is «one of them». */
export function insisted(p: Pick<Params, "tool_choice" | "tools">): string | null {
  if (p.tool_choice?.type === "tool") return p.tool_choice.name ?? null;
  return p.tool_choice?.type === "any" ? (p.tools ?? []).map((t) => t.name).filter(Boolean).join(" ή ") || null : null;
}

/** The same request, as the newer model takes it. The one that came in is not touched. */
export function asNext<P extends Params>(p: P, next: NextModel): P & { output_config?: { effort: "low" | "medium" }; thinking?: { type: "disabled" } } {
  const { temperature: _temperature, tool_choice, ...rest } = p, forced = insisted(p), answer = Math.ceil(p.max_tokens * MORE_TOKENS);
  // Haiku does as it is told, so a small job stays a small job: no thinking, and the tool.
  if (next.takesOrders) return { ...rest, model: next.id, max_tokens: Math.min(MOST_OUTPUT, answer), thinking: { type: "disabled" }, ...(tool_choice ? { tool_choice } : {}) } as never;
  const blocks: Block[] = typeof p.system === "string" ? [{ type: "text", text: p.system }] : [...(p.system ?? [])];
  // Last, and after whatever is cached: what is before it stays the same from one request to the next.
  if (forced) blocks.push({ type: "text", text: `Η απάντησή σου είναι ΜΟΝΟ μία κλήση του εργαλείου ${forced}, με όλα τα πεδία του συμπληρωμένα. Μη γράψεις τίποτα έξω από αυτό.` });
  return {
    ...rest,
    model: next.id,
    max_tokens: Math.min(MOST_OUTPUT, answer + room(p.max_tokens)),
    ...(blocks.length > 0 ? { system: blocks } : {}),
    ...(p.tools?.length ? { tool_choice: { type: "auto" } } : {}),
    output_config: { effort: p.max_tokens <= 2_000 ? "low" : "medium" },
  } as never;
}

type Answer = { content: { type: string; name?: string }[]; stop_reason?: string | null };
/** True when a tool was insisted on and did not come. A refusal is an answer: it is not asked of an older model in its place. */
export function cameWithout(p: Pick<Params, "tool_choice" | "tools">, r: Answer): boolean {
  if (r.stop_reason === "refusal" || !insisted(p)) return false;
  const wanted = p.tool_choice?.type === "tool" ? p.tool_choice.name : null, call = r.content.find((b) => b.type === "tool_use" && (wanted === null || b.name === wanted));
  return !call || r.stop_reason === "max_tokens";
}
/** Nothing to read: it spent its room thinking. */
export const cameEmpty = (r: Answer): boolean => r.stop_reason === "max_tokens" && !r.content.some((b) => b.type === "text" || b.type === "tool_use");
/** What is worth asking the older one: anything but the person having stopped it. */
export function worthTheOlder(err: unknown, stopped: boolean): boolean {
  const name = (err as { name?: unknown } | null)?.name;
  return !stopped && name !== "AbortError" && name !== "APIUserAbortError";
}
