import "server-only";
import type { User } from "@supabase/supabase-js";
import { runCompletion } from "@/lib/ai/providers/complete";
import { AI_TRUNCATED_STOP_REASON } from "@/lib/ai/providers/types";
import { chargedStep, type ChargedStep } from "@/lib/billing/charged-step";
import type { Picture } from "@/lib/images/picture-pixels";
import { mergeChange, readPlan, type Look, type Plan, type Ratio, type Scene } from "@/lib/footage/plan";
import { CHANGE_TOOL, FILM_TOOL, VIDEO_TOOL, WRITER_MAX_TOKENS, WRITER_MODEL, askMessage, changeMessage, changeSystem, filmSystem, videoSystem } from "@/lib/footage/words";

/**
 * THE WRITER OF VIDEOS AND FILMS: one charged call that answers with every scene, or with
 * the ones that change (lib/footage/words.ts says what it is told and what it may not
 * write). Read by api/footage and api/footage/[id]/change.
 */
export type Written = { ok: true; title: string; reply: string; plan: Plan; /** The person's own photos that show somebody, by number: not used. */ people: number[] } | { ok: false; refused: string };

/** A picture is about 1,600 tokens to the model; counted here as the characters that cost the same. */
const PHOTO_CHARS = 6400;

export async function writeFootage(p: { user: User; kind: "video" | "film"; said: string; language: string; ratio: Ratio; look: Look; lengths: readonly number[]; photos: readonly Picture[]; signal?: AbortSignal }): Promise<ChargedStep<Written>> {
  const film = p.kind === "film";
  const tool = film ? FILM_TOOL : VIDEO_TOOL;
  const system = film ? filmSystem(p) : videoSystem({ ...p, photos: p.photos.length });
  const message = askMessage(p.said);
  return chargedStep<Written>({
    user: p.user,
    action: film ? "footageFilm" : "footageVideo",
    feature: "footage_write",
    model: WRITER_MODEL,
    inputChars: system.length + message.length + p.photos.length * PHOTO_CHARS,
    fingerprint: `${p.kind}:${p.said}:${p.ratio}:${p.lengths.length}:${p.photos.length}`,
    route: "/api/footage",
    metadata: { kind: p.kind, scenes: p.lengths.length, photos: p.photos.length },
    run: async (costs) => {
      const outcome = await runCompletion(
        {
          purpose: "create",
          model: WRITER_MODEL,
          maxTokens: WRITER_MAX_TOKENS,
          system: [{ type: "text", text: system }],
          messages: [{
            role: "user",
            content: p.photos.length === 0 ? message : [
              ...p.photos.flatMap((photo, i) => [
                { type: "text" as const, text: `Photo ${i}:` },
                { type: "image" as const, source: { type: "base64" as const, media_type: photo.mime as "image/jpeg" | "image/png" | "image/webp", data: photo.data.toString("base64") } },
              ]),
              { type: "text" as const, text: message },
            ],
          }],
          tools: [tool],
          toolChoice: { type: "tool", name: tool.name },
          requires: p.photos.length > 0 ? ["tool_calling", "vision"] : ["tool_calling"],
        },
        { userId: p.user.id, signal: p.signal },
      );
      if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
      costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
      // Cut at the ceiling, its last scenes are missing and the rest would pass for the whole of it.
      if (outcome.stopReason === AI_TRUNCATED_STOP_REASON) return { ok: false, kind: "unusable", detail: "cut at max_tokens" };
      const answer = outcome.toolCalls.find((c) => c.name === tool.name)?.input as Record<string, unknown> | undefined;
      const refused = typeof answer?.refused === "string" ? answer.refused.trim().slice(0, 400) : "";
      if (refused) return { ok: true, value: { ok: false, refused } };
      // WHO IS IN A PHOTO decides before anything is drawn: one that shows a real person, or that was not looked at, is not used.
      const seen = Array.isArray(answer?.photos) ? (answer.photos as { person?: unknown }[]) : [];
      const people = p.photos.flatMap((_, i) => (seen[i]?.person === false ? [] : [i]));
      const scenes = (Array.isArray(answer?.scenes) ? (answer.scenes as Record<string, unknown>[]) : []).map((s) => (s && typeof s.photo === "number" && people.includes(s.photo) ? { ...s, photo: undefined } : s));
      const names = p.photos.map((_, i) => `photo:${i}`);
      const plan = readPlan({ ...answer, scenes, kind: p.kind, ratio: p.ratio, look: p.look, photos: names, step: "script" }, (x) => names.includes(x));
      const title = typeof answer?.title === "string" ? answer.title.trim().slice(0, 120) : "";
      if (!plan || (film && (plan.script.length === 0 || plan.people.length + plan.places.length === 0))) return { ok: false, kind: "unusable", detail: "no scenes in the answer" };
      return { ok: true, value: { ok: true, title: title || p.said.slice(0, 60), reply: typeof answer?.reply === "string" ? answer.reply.trim().slice(0, 600) : "", plan, people } };
    },
  });
}

export type Changed = { ok: true; plan: Plan; changed: string[]; reply: string } | { ok: false; refused: string };

export async function changeFootage(p: { user: User; plan: Plan; said: string; only: Scene | null; language: string; signal?: AbortSignal }): Promise<ChargedStep<Changed>> {
  const system = changeSystem(p.language, p.only);
  const message = changeMessage(p.plan, p.said);
  return chargedStep<Changed>({
    user: p.user,
    action: "footageChange",
    feature: "footage_write",
    model: WRITER_MODEL,
    inputChars: system.length + message.length,
    fingerprint: `${p.said}:${p.only?.id ?? ""}:${p.plan.scenes.map((s) => s.rev).join(".")}`,
    route: "/api/footage/[id]/change",
    metadata: { kind: p.plan.kind, one: Boolean(p.only) },
    run: async (costs) => {
      const outcome = await runCompletion(
        {
          purpose: "create",
          model: WRITER_MODEL,
          maxTokens: WRITER_MAX_TOKENS,
          system: [{ type: "text", text: system }],
          messages: [{ role: "user", content: message }],
          tools: [CHANGE_TOOL],
          toolChoice: { type: "tool", name: CHANGE_TOOL.name },
          requires: ["tool_calling"],
        },
        { userId: p.user.id, signal: p.signal },
      );
      if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
      costs.record("edit", outcome.usage, outcome.reportedModel || outcome.model);
      if (outcome.stopReason === AI_TRUNCATED_STOP_REASON) return { ok: false, kind: "unusable", detail: "cut at max_tokens" };
      const answer = outcome.toolCalls.find((c) => c.name === CHANGE_TOOL.name)?.input as Record<string, unknown> | undefined;
      const refused = typeof answer?.refused === "string" ? answer.refused.trim().slice(0, 400) : "";
      if (refused) return { ok: true, value: { ok: false, refused } };
      const merged = mergeChange(p.plan, answer, p.only?.id ?? null);
      if (!merged) return { ok: false, kind: "unusable", detail: "no scenes in the answer" };
      return { ok: true, value: { ok: true, ...merged, reply: typeof answer?.reply === "string" ? answer.reply.trim().slice(0, 600) : "" } };
    },
  });
}
