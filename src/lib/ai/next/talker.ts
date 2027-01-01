import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type Anthropic from "@anthropic-ai/sdk";
import { logApiError } from "@/lib/log-error";
import { asNext, cameEmpty, cameWithout, nextOf, worthTheOlder, type Params } from "@/lib/ai/next/next-models";
import { usesNext } from "@/lib/ai/next/uses-next";

/**
 * THE SAME CLIENT, SPEAKING TO THE NEWER MODEL FIRST (lib/ai/next/next-models.ts says how). Every
 * place that asks the model goes on as it was: it makes a client, hands it here, and uses what it
 * gets back in the same way.
 *
 * NOTHING CAN BE WORSE THAN IT WAS. When the newer one refuses the request, is not there, comes back
 * without the tool it was asked for, or spends its room without a word, the older one is asked what
 * it was always asked. Once words have reached a person there is no second answer: that would be
 * two halves of two texts.
 */
type Streamed = ReturnType<Anthropic["messages"]["stream"]>;
type StreamParams = Parameters<Anthropic["messages"]["stream"]>[0];
type Options = { signal?: AbortSignal };
/** The SDK refuses to wait in silence for more than this many tokens (lib/ai/providers/adapters/anthropic.ts). */
const IN_ONE_PIECE = 16_000;
const lost = (model: string, why: string) => logApiError("ai:next-model", new Error(`${model}: ${why}`), {});

class NewerFirst {
  private handlers: [string, (...args: never[]) => void][] = [];
  private stream: Streamed;
  private stopped = false;
  private wrote = false;
  private newer: boolean;
  constructor(private readonly open: (p: StreamParams) => Streamed, private readonly asked: StreamParams) {
    const next = nextOf(asked.model);
    this.newer = next !== null;
    this.stream = open(next ? (asNext(asked as unknown as Params, next) as unknown as StreamParams) : asked);
    this.watch();
  }
  private watch() {
    this.stream.on("text", () => { this.wrote = true; });
    for (const [event, fn] of this.handlers) this.stream.on(event as "text", fn as never);
  }
  on(event: string, fn: (...args: never[]) => void): this { this.handlers.push([event, fn]); this.stream.on(event as "text", fn as never); return this; }
  abort(): void { this.stopped = true; this.stream.abort(); }
  get currentMessage() { return this.stream.currentMessage; }
  async finalMessage(): Promise<Anthropic.Message> {
    if (!this.newer) return this.stream.finalMessage();
    try {
      const answer = await this.stream.finalMessage();
      if (this.wrote || !(cameEmpty(answer) || cameWithout(this.asked as unknown as Params, answer))) return answer;
      lost(answer.model, `came without an answer (${answer.stop_reason})`);
    } catch (err) {
      if (this.wrote || !worthTheOlder(err, this.stopped)) throw err;
      lost(nextOf(this.asked.model)?.id ?? "", err instanceof Error ? err.message.slice(0, 300) : "failed");
    }
    this.newer = false;
    this.stream = this.open(this.asked);
    this.watch();
    if (this.stopped) this.stream.abort();
    return this.stream.finalMessage();
  }
}

export function talker(client: Anthropic, newer: boolean): Anthropic {
  if (!newer) return client;
  const { messages } = client, stream = (p: StreamParams, o?: Options) => new NewerFirst((x) => messages.stream(x, o), p);
  return {
    messages: {
      stream,
      create: async (p: Anthropic.MessageCreateParamsNonStreaming, o?: Options): Promise<Anthropic.Message> => {
        const next = nextOf(p.model);
        if (!next) return messages.create(p, o);
        const now = asNext(p as unknown as Params, next) as unknown as Anthropic.MessageCreateParamsNonStreaming;
        try {
          const answer = now.max_tokens > IN_ONE_PIECE ? await messages.stream(now as unknown as StreamParams, o).finalMessage() : await messages.create(now, o);
          if (!cameEmpty(answer) && !cameWithout(p as unknown as Params, answer)) return answer;
          lost(next.id, `came without an answer (${answer.stop_reason})`);
        } catch (err) {
          if (!worthTheOlder(err, Boolean(o?.signal?.aborted))) throw err;
          lost(next.id, err instanceof Error ? err.message.slice(0, 300) : "failed");
        }
        return p.max_tokens > IN_ONE_PIECE ? messages.stream(p as unknown as StreamParams, o).finalMessage() : messages.create(p, o);
      },
      // Words are counted as the one that wrote them counts them.
      countTokens: (p: Anthropic.MessageCountTokensParams, o?: Options) => messages.countTokens({ ...p, model: nextOf(p.model)?.id ?? p.model }, o),
    },
  } as unknown as Anthropic;
}

/** Whose work this is, for what asks the model many calls below the one that knows (lib/website-builder.ts). */
const whose = new AsyncLocalStorage<string>();
export const speakingFor = <T>(userId: string, work: () => Promise<T>): Promise<T> => whose.run(userId, work);
export async function talkerHere(client: Anthropic): Promise<Anthropic> {
  const userId = whose.getStore();
  return talker(client, userId ? await usesNext(userId) : false);
}
