import { sentences, speakable } from "@/lib/assistant/speakable";
import { DEFAULT_VOICE, isPlaybackRate, isVoiceKey, type PlaybackRate, type VoiceKey } from "@/lib/voice/voice-config";

/**
 * «ΔΙΑΒΑΣΕ ΤΟ» (docs/MASTER.md 13.3): an answer as it is said, not as it is written
 * (lib/assistant/speakable.ts), in parts. The first part is short, so the voice starts soon; the
 * next is fetched while the one before it is heard. Whoever stops after a minute has paid for
 * that minute and one part more, not for the whole answer.
 */
export const FIRST_PART = 260;
export const PART = 900;
export function readingParts(markdown: string): string[] {
  const parts: string[] = [];
  let now = "";
  for (const s of sentences(speakable(markdown))) {
    const room = parts.length === 0 ? FIRST_PART : PART;
    if (now && now.length + 1 + s.length > room) { parts.push(now); now = s; }
    else now = now ? `${now} ${s}` : s;
  }
  if (now) parts.push(now);
  return parts;
}

/** The voice and the speed somebody chose, on this device. */
export type Reading = { voice: VoiceKey; rate: PlaybackRate };
const KEY = "ionexa.reading";
export function readReading(): Reading {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    return { voice: isVoiceKey(kept.voice) ? kept.voice : DEFAULT_VOICE, rate: isPlaybackRate(kept.rate) ? kept.rate : 1 };
  } catch { return { voice: DEFAULT_VOICE, rate: 1 }; }
}
export function keepReading(next: Reading): void {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* a private window: kept until it closes */ }
}
