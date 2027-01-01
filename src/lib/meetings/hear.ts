import "server-only";
import { listen, listenUsd } from "@/lib/editing/cut-listen";
import { linesOf, type Line } from "@/lib/meetings/stage";
import type { TranscribeResult } from "@/lib/voice/voice-providers";

/** A meeting heard word by word, its voices told apart (ElevenLabs Scribe), in the shape the route already reads, and as lines beside it. */
export async function hearMeeting(audio: Blob, seconds: number): Promise<(Extract<TranscribeResult, { ok: true }> & { lines: Line[] }) | Extract<TranscribeResult, { ok: false }>> {
  const heard = await listen(audio, seconds, undefined, true);
  if (!heard.ok) return { ok: false, failure: { kind: "provider_error", detail: "The transcription service could not be reached." } };
  const lines = linesOf(heard.words.map((w) => ({ ...w, speaker: w.speaker ?? "0" })));
  if (lines.length === 0) return { ok: false, failure: { kind: "empty", detail: "No speech was found in that recording." } };
  return { ok: true, text: lines.map((l) => l.text).join(" "), language: heard.language || null, seconds: heard.seconds, usdCost: listenUsd(heard.seconds), segments: lines.map((l) => ({ speaker: String(l.who), start: l.start, end: l.end, text: l.text })), lines };
}
