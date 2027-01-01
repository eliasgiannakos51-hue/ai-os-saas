import { speechMessage, type SpeechSource } from "@/lib/footage/source-words";
import "server-only";
import type { User } from "@supabase/supabase-js";
import { runCompletion } from "@/lib/ai/providers/complete";
import { AI_TRUNCATED_STOP_REASON } from "@/lib/ai/providers/types";
import { chargedStep, type ChargedStep } from "@/lib/billing/charged-step";
import { footageFolder, signed, type FootageGate, type ProjectRow, type TakeRow, TAKE_COLUMNS } from "@/lib/footage/make";
import type { Take } from "@/lib/footage/plan";
import { SPEECH_CHANGE_TOOL, SPEECH_TOOL, clipRev, mergeSpeech, readSpeech, speechChangeMessage, speechChangeSystem, speechSystem, speechUsd, type SpeechKind, type SpeechLine, type SpeechPlan, type SpeechStyle, type Voice } from "@/lib/footage/speech";
import { speakLine, type Spoken } from "@/lib/footage/voices";
import { WRITER_MAX_TOKENS, WRITER_MODEL, askMessage } from "@/lib/footage/words";
import { removePictures, storePicture } from "@/lib/images/image-access";
import { mediaCredits, paidPicture } from "@/lib/images/paid-picture";
import { logApiError } from "@/lib/log-error";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * WRITING WHAT IS SAID, AND SAYING IT (api/speech). The lines of one press are held for
 * together, spoken a few at a time, kept one by one, and charged for what was spoken: a
 * line that did not come out is not in the price.
 */
export const SPEECH_FEATURE = "speech";
export const speechCredits = (gate: Pick<FootageGate, "plan" | "packPriceEur">, characters: number) => (characters === 0 ? 0 : mediaCredits(SPEECH_FEATURE, speechUsd(characters), gate));
/** At once: what the provider's smaller plans let an account do. */
const AT_ONCE = 3;

export async function speak(p: { user: User; gate: FootageGate; project: ProjectRow; plan: SpeechPlan; lines: readonly SpeechLine[]; signal?: AbortSignal }) {
  const { user, gate, project, plan } = p;
  const characters = p.lines.reduce((n, l) => n + l.text.length, 0);
  return paidPicture<number>({
    user, gate, endpoint: SPEECH_FEATURE, feature: SPEECH_FEATURE, usd: speechUsd(characters), route: "/api/speech/[id]/speak",
    fingerprint: `${project.id}:${p.lines.map((l) => `${l.id}.${l.rev}`).join()}`,
    metadata: { project: project.id, kind: plan.kind, lines: p.lines.length, characters },
    run: async (costs) => {
      const made: { line: SpeechLine; path: string; ms: number }[] = [];
      let failed: Extract<Spoken, { ok: false }> | null = null;
      const queue = [...p.lines];
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
        for (let line = queue.shift(); line && !p.signal?.aborted; line = queue.shift()) {
          const out = await speakLine({ text: line.text, voiceId: plan.voices[line.who].id, style: plan.style, signal: p.signal });
          if (!out.ok) { failed = out; continue; }
          const path = `${footageFolder(user.id, project.id)}/${line.id}-${line.rev}-${Date.now().toString(36)}.mp3`;
          if (!(await storePicture(path, out.data, "audio/mpeg"))) { failed = { ok: false, kind: "provider", detail: "a line could not be kept" }; continue; }
          const { error } = await createAdminClient().from("footage_takes").insert({ project_id: project.id, user_id: user.id, scene: line.id, rev: line.rev, kind: "voice", status: "ready", seconds: Math.ceil(out.ms / 1000), ms: out.ms, path, credits: 0, finished_at: new Date().toISOString() });
          if (error) { logApiError("speech", error, { stage: "keep" }); await removePictures([path]); failed = { ok: false, kind: "provider", detail: "a line could not be kept" }; continue; }
          costs.recordExternal("speak", { provider: "elevenlabs", usdCost: out.usd, units: line.text.length, unit: "character" });
          made.push({ line, path, ms: out.ms });
        }
      }));
      if (made.length > 0) return { ok: true, value: made.length };
      if (p.signal?.aborted) return { ok: false, kind: "aborted", detail: "stopped" };
      const why = failed as Extract<Spoken, { ok: false }> | null;
      return { ok: false, kind: why?.kind ?? "provider", detail: why?.detail ?? "no_line" };
    },
  });
}

export type SpeechShown = { id: string; kind: SpeechKind; title: string; plan: SpeechPlan; takes: Take[]; updatedAt: string };
export async function showSpeech(project: ProjectRow): Promise<SpeechShown | null> {
  const plan = readSpeech({ ...(project.plan as object), kind: project.kind });
  if (!plan) return null;
  const { data } = await createAdminClient().from("footage_takes").select(TAKE_COLUMNS).eq("project_id", project.id).order("created_at", { ascending: false }).limit(1000);
  const rows = ((data ?? []) as TakeRow[]).filter((r) => plan.lines.some((l) => l.id === r.scene && (r.kind === "voice" ? r.status === "ready" && l.rev === r.rev : plan.avatar !== null && r.rev === clipRev(l, plan.avatar))));
  const urls = await signed(rows.flatMap((r) => (r.path ? [r.path] : [])));
  return { id: project.id, kind: plan.kind, title: project.title, plan, takes: rows.map((r) => ({ id: r.id, scene: r.scene, rev: r.rev, kind: r.kind, status: r.status, mode: r.mode, size: r.size, seconds: r.seconds, ms: r.ms, credits: r.credits, url: r.path ? (urls.get(r.path) ?? null) : null, createdAt: r.created_at })), updatedAt: project.updated_at };
}

type Wrote<T> = ({ ok: true } & T) | { ok: false; refused: string };
async function ask<T>(p: { user: User; action: "speechWrite" | "speechChange"; route: string; system: string; message: string; tool: typeof SPEECH_TOOL | typeof SPEECH_CHANGE_TOOL; metadata: Record<string, unknown>; signal?: AbortSignal; read: (answer: Record<string, unknown>) => T | null }): Promise<ChargedStep<Wrote<T>>> {
  return chargedStep<Wrote<T>>({
    user: p.user, action: p.action, feature: "speech_write", model: WRITER_MODEL, inputChars: p.system.length + p.message.length, fingerprint: p.message, route: p.route, metadata: p.metadata,
    run: async (costs) => {
      const outcome = await runCompletion(
        {
          purpose: "create",
          model: WRITER_MODEL,
          maxTokens: WRITER_MAX_TOKENS,
          system: [{ type: "text", text: p.system }],
          messages: [{ role: "user", content: p.message }],
          tools: [p.tool],
          toolChoice: { type: "tool", name: p.tool.name },
          requires: ["tool_calling"],
        },
        { userId: p.user.id, signal: p.signal },
      );
      if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
      costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
      if (outcome.stopReason === AI_TRUNCATED_STOP_REASON) return { ok: false, kind: "unusable", detail: "cut at the output ceiling" };
      const answer = (outcome.toolCalls.find((c) => c.name === p.tool.name)?.input ?? {}) as Record<string, unknown>;
      const refused = typeof answer.refused === "string" ? answer.refused.trim().slice(0, 400) : "";
      if (refused) return { ok: true, value: { ok: false, refused } };
      const value = p.read(answer);
      return value ? { ok: true, value: { ok: true, ...value } } : { ok: false, kind: "unusable", detail: "no lines in the answer" };
    },
  });
}
const text = (v: unknown, most: number) => (typeof v === "string" ? v.trim().slice(0, most) : "");

export function writeSpeech(p: { user: User; kind: SpeechKind; said: string; language: string; seconds: number; style: SpeechStyle; voices: readonly Voice[]; source?: SpeechSource | null; signal?: AbortSignal }) {
  return ask<{ title: string; reply: string; plan: SpeechPlan }>({
    user: p.user, action: "speechWrite", route: "/api/speech", tool: SPEECH_TOOL, signal: p.signal,
    system: speechSystem({ ...p, names: p.voices.map((v) => v.name) }), message: speechMessage(p.said, p.source ?? null), metadata: { kind: p.kind, seconds: p.seconds, document: Boolean(p.source) },
    read: (a) => { const plan = readSpeech({ kind: p.kind, style: p.style, voices: p.voices, lines: a.lines }); return plan ? { plan, title: text(a.title, 120) || p.source?.title || p.said.slice(0, 60), reply: text(a.reply, 400) } : null; },
  });
}
export function changeSpeech(p: { user: User; plan: SpeechPlan; said: string; only: SpeechLine | null; language: string; signal?: AbortSignal }) {
  return ask<{ plan: SpeechPlan; changed: string[]; reply: string }>({
    user: p.user, action: "speechChange", route: "/api/speech/[id]/change", tool: SPEECH_CHANGE_TOOL, signal: p.signal,
    system: speechChangeSystem(p.language, p.only), message: speechChangeMessage(p.plan, p.said), metadata: { kind: p.plan.kind, one: Boolean(p.only) },
    read: (a) => { const merged = mergeSpeech(p.plan, a, p.only?.id ?? null); return merged ? { ...merged, reply: text(a.reply, 400) } : null; },
  });
}
