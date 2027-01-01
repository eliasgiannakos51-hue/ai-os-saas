import "server-only";
import type { User } from "@supabase/supabase-js";
import { runCompletion } from "@/lib/ai/providers/complete";
import { AI_TRUNCATED_STOP_REASON } from "@/lib/ai/providers/types";
import { chargedStep, type ChargedStep } from "@/lib/billing/charged-step";
import type { Cut, Media } from "@/lib/editing/cut-plan";
import { CUT_MAX_TOKENS, CUT_MODEL, CUT_TOOL, cutMessage, cutSystem, mergeCut, type CutAnswer } from "@/lib/editing/cut-words";

/** ONE CHANGE TO A MONTAGE, IN WORDS: one charged call that answers with a list (lib/editing/cut-words.ts). Read by api/editing/cut. */
export type CutFrame = { media: string; at: number; data: string };
/** A small picture is some 350 tokens to the model; counted as the characters that cost the same. */
export const FRAME_CHARS = 1400;

export function writeCut(p: { user: User; said: string; language: string; cut: Cut; media: readonly Media[]; frames: readonly CutFrame[]; only: string | null; now: number | null; signal?: AbortSignal }): Promise<ChargedStep<CutAnswer>> {
  const system = cutSystem({ language: p.language, only: p.only }), message = cutMessage(p);
  return chargedStep<CutAnswer>({
    user: p.user, action: "videoCut", feature: "video_cut", model: CUT_MODEL, inputChars: system.length + message.length + p.frames.length * FRAME_CHARS,
    fingerprint: message, route: "/api/editing/cut", metadata: { files: p.media.length, shots: p.cut.shots.length, frames: p.frames.length },
    run: async (costs) => {
      const outcome = await runCompletion(
        {
          purpose: "create",
          model: CUT_MODEL,
          maxTokens: CUT_MAX_TOKENS,
          system: [{ type: "text", text: system }],
          messages: [{
            role: "user",
            content: p.frames.length === 0 ? message : [
              ...p.frames.flatMap((f) => [
                { type: "text" as const, text: `${f.media} at ${f.at.toFixed(1)} s:` },
                { type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: f.data } },
              ]),
              { type: "text" as const, text: message },
            ],
          }],
          tools: [CUT_TOOL],
          toolChoice: { type: "tool", name: CUT_TOOL.name },
          requires: p.frames.length > 0 ? ["tool_calling", "vision"] : ["tool_calling"],
        },
        { userId: p.user.id, signal: p.signal },
      );
      if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
      costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
      // Cut at the ceiling, the end of the video would be missing and nothing would say so.
      if (outcome.stopReason === AI_TRUNCATED_STOP_REASON) return { ok: false, kind: "unusable", detail: "cut at max_tokens" };
      const answer = mergeCut(p.cut, outcome.toolCalls.find((c) => c.name === CUT_TOOL.name)?.input, p.media, p.only);
      return answer ? { ok: true, value: answer } : { ok: false, kind: "unusable", detail: "no montage in the answer" };
    },
  });
}
