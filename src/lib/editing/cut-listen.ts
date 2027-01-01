import "server-only";
import type { Word } from "@/lib/editing/cut-plan";
import { elevenLabsBase } from "@/lib/voice/voice-providers";

/**
 * WHAT IS SAID, AND WHEN, word by word: ElevenLabs Scribe. The sound is forwarded and gone
 * when the request ends; neither it nor the words are kept here.
 */
export const LISTEN_MODEL = "scribe_v2";
/** List price, 2027-01-01: $0.20 an hour; the older $0.22 is what is held for and charged, until an invoice says which. */
export const LISTEN_USD_PER_HOUR = 0.22;
export const listenUsd = (seconds: number) => Math.round((seconds / 3600) * LISTEN_USD_PER_HOUR * 1e6) / 1e6;

/** `speaker`: the provider's own name for a voice, when they were asked to be told apart. */
export type HeardWord = Word & { speaker?: string };
/** "ell" as the provider says it, "el" as the rest of the product does. */
const shortCode = (code: unknown): string => { try { return typeof code === "string" && code ? Intl.getCanonicalLocales(code)[0].split("-")[0] : ""; } catch { return ""; } };
export type Heard = { ok: true; words: HeardWord[]; language: string; seconds: number } | { ok: false; kind: "provider" | "aborted"; detail: string };
export async function listen(audio: Blob, seconds: number, signal?: AbortSignal, speakers = false): Promise<Heard> {
  try {
    const form = new FormData();
    form.set("model_id", LISTEN_MODEL);
    form.set("timestamps_granularity", "word");
    form.set("tag_audio_events", "false");
    if (speakers) form.set("diarize", "true");
    form.set("file", audio, `speech.${/wav/.test(audio.type) ? "wav" : /mpeg/.test(audio.type) ? "mp3" : /mp4|m4a|aac/.test(audio.type) ? "m4a" : /webm/.test(audio.type) ? "webm" : "ogg"}`);
    const limit = AbortSignal.timeout(240_000);
    const answer = await fetch(`${elevenLabsBase()}/speech-to-text`, { method: "POST", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "" }, body: form, signal: signal ? AbortSignal.any([signal, limit]) : limit });
    if (!answer.ok) return { ok: false, kind: "provider", detail: `${answer.status} ${(await answer.text().catch(() => "")).slice(0, 300)}` };
    const data = (await answer.json()) as { language_code?: unknown; words?: { text?: unknown; start?: unknown; end?: unknown; type?: unknown; speaker_id?: unknown }[] };
    const words = (Array.isArray(data.words) ? data.words : []).flatMap((w): HeardWord[] => (w && w.type !== "spacing" && w.type !== "audio_event" && typeof w.text === "string" && typeof w.start === "number" && typeof w.end === "number" && w.end > w.start ? [{ from: w.start, to: w.end, text: w.text, ...(typeof w.speaker_id === "string" ? { speaker: w.speaker_id } : {}) }] : []));
    // What it is charged for is what it listened to: never less than where its last word ends.
    return { ok: true, words, language: shortCode(data.language_code), seconds: Math.max(seconds, words.at(-1)?.to ?? 0) };
  } catch (err) {
    return signal?.aborted ? { ok: false, kind: "aborted", detail: "stopped" } : { ok: false, kind: "provider", detail: err instanceof Error ? err.name : "failed" };
  }
}
