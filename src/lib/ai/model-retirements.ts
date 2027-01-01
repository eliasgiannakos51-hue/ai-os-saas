import type { EnvWarning } from "@/lib/env-check";

/**
 * WHEN A PROVIDER TURNS A MODEL OFF, as its own pages say. Read on 2027-01-01; on that day this
 * product named seven models that were gone or going, and nothing anywhere said so: Anthropic's
 * Opus 4.5 under the deepest agents, and every OpenAI, Google and Groq model it would have turned to
 * if Anthropic did not answer.
 *
 * `gone` is announced: scripts/tests/model-retirements.test.mjs refuses a catalog row, or any model
 * named in src/, that is on this list. `notBefore` is the earliest a provider says it may be:
 * nothing is wrong yet, and the owner is told on /dashboard/system-health sixty days ahead, which
 * is the notice Anthropic gives.
 */
export type Retirement = { model: string; gone?: string; notBefore?: string; instead: string; /** Still asked for until that day, with what happens after it. */ until?: string };
export const MODEL_RETIREMENTS: readonly Retirement[] = [
  // platform.claude.com/docs/en/about-claude/model-deprecations
  { model: "claude-sonnet-4-5", gone: "2026-11-30", instead: "claude-sonnet-5-6" },
  { model: "claude-opus-4-5", gone: "2027-01-22", instead: "claude-opus-5-5" },
  { model: "claude-haiku-4-5", notBefore: "2026-10-15", instead: "claude-haiku-5-5" },
  { model: "claude-opus-4-6", notBefore: "2027-02-05", instead: "claude-opus-5-5" },
  { model: "claude-sonnet-4-6", notBefore: "2027-02-17", instead: "claude-sonnet-5-6" },
  // developers.openai.com/api/docs/deprecations
  { model: "openai/gpt-5", gone: "2026-12-11", instead: "openai/gpt-6-sol" },
  { model: "openai/gpt-5-mini", gone: "2026-12-11", instead: "openai/gpt-6-luna" },
  { model: "openai/gpt-4.1", gone: "2027-01-14", instead: "openai/gpt-6.1-terra" },
  { model: "tts-1", gone: "2027-01-06", instead: "eleven_v4" },
  { model: "gpt-4o-mini-tts", gone: "2027-01-06", instead: "eleven_v4" },
  { model: "whisper-1", gone: "2027-02-26", instead: "gpt-transcribe", until: "asked only after gpt-transcribe refuses (lib/voice/voice-providers.ts)" },
  { model: "gpt-4o-transcribe-diarize", gone: "2027-02-26", instead: "gpt-transcribe", until: "the only one of theirs that tells speakers apart; refused, a meeting is written without them (lib/voice/voice-providers.ts)" },
  { model: "gpt-4o-mini-transcribe", gone: "2027-02-26", instead: "gpt-live-transcribe", until: "refused, a live call is opened again with the one in its place (lib/voice/live-provider.ts)" },
  // ai.google.dev/gemini-api/docs/deprecations: answered by another model since, at its rates
  { model: "google/gemini-2.5-pro", gone: "2026-12-01", instead: "google/gemini-3.8-flash" },
  { model: "google/gemini-2.5-flash", gone: "2026-12-01", instead: "google/gemini-3.5-flash-lite" },
  // console.groq.com/docs/deprecations
  { model: "groq/llama-3.3-70b-versatile", gone: "2026-08-16", instead: "groq/openai/gpt-oss-120b" },
  { model: "groq/llama-3.1-8b-instant", gone: "2026-08-16", instead: "groq/openai/gpt-oss-20b" },
];

const DAY = 86_400_000, NOTICE_DAYS = 60;
/** What the owner is told of the models this app asks for. Pure, but for the day it is asked on. */
export function modelWarnings(asked: readonly string[], now: Date = new Date()): EnvWarning[] {
  const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
  return MODEL_RETIREMENTS.filter((r) => asked.includes(r.model)).flatMap((r): EnvWarning[] => {
    if (r.gone) return [{ key: `model_gone_${r.model}`, severity: "critical", title: `${r.model} stops answering on ${r.gone}`, detail: `Its provider turns it off on that day, and every call that names it fails or goes to another. Replace it with ${r.instead}.`, variables: [] }];
    if (!r.notBefore || at(r.notBefore) - now.getTime() > NOTICE_DAYS * DAY) return [];
    return [{ key: `model_may_go_${r.model}`, severity: "warning", title: `${r.model} may be turned off from ${r.notBefore}`, detail: `No day is announced; Anthropic gives sixty days' notice. The next one is ${r.instead}, which is called differently (it always thinks, and refuses a forced tool), so the change is work and not a name.`, variables: [] }];
  });
}
