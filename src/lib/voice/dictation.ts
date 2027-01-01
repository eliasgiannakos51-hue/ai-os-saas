import type { PricingConfig } from "@/lib/billing/pricing-config";
import { SILENCE } from "@/lib/voice/voice-config";
import { transcribeCostUsd, voiceCredits } from "@/lib/voice/voice-pricing";

/**
 * WHAT IS SAID, WRITTEN WHILE IT IS SAID (docs/MASTER.md 13.1: «Το κείμενο εμφανίζεται στο πεδίο
 * ζωντανά … Δεν στέλνεται μόνο του», the switch "chat-stage"). The microphone stays open and what
 * it hears is cut at the pauses; each piece is written by the provider on its own and added to the
 * field, so the first sentence is there while the second is being said. Every second goes once.
 *
 * Pure: scripts/tests/chat-stage.test.mjs runs it. The hook is components/voice/use-dictation.ts.
 */
export const PIECE = {
  /** A breath between two sentences. Shorter than a conversation's turn (SILENCE.hangoverMs): nothing is over here, only written. */
  pauseMs: 750,
  /** Less than this is a cough or a chair. */
  minSpeechMs: 250,
  /** Somebody who does not stop for breath is still written as they go, and at the first small gap after this. */
  longMs: 9_000,
  gapMs: 180,
  /** And here whatever happens. */
  maxMs: 20_000,
  /** One press of the button: after this it stops by itself, and what was said stays in the field. */
  maxTotalMs: 10 * 60_000,
  /** Nobody is talking: the microphone closes. */
  nobodyMs: 60_000,
} as const;

/** Louder than the room: the room's own level is learned as it goes, so a fan is not taken for a voice. */
export const isVoice = (level: number, room: number) => level >= Math.max(SILENCE.rmsThreshold, room * 2.5);
/** The room, learned slowly upwards and at once downwards. */
export const learnRoom = (room: number, level: number) => (level < room ? level : Math.min(0.04, room + (level - room) * 0.002));

/** Is this piece over? `spokeMs` is how much of it was voice, `quietMs` the silence at its end. */
export function pieceEnds({ lastedMs, spokeMs, quietMs }: { lastedMs: number; spokeMs: number; quietMs: number }): boolean {
  if (lastedMs >= PIECE.maxMs) return true;
  if (spokeMs < PIECE.minSpeechMs) return false;
  return quietMs >= (lastedMs >= PIECE.longMs ? PIECE.gapMs : PIECE.pauseMs);
}

const WIDE = /[\u3040-\u30FF\u3400-\u9FFF\uFF00-\uFFEF\u3000-\u303F]/;
/**
 * The next piece after what is in the field. A model ends every piece with a full stop, also when
 * the person only took a breath: where the next one starts with a small letter the sentence was not
 * over, and the stop goes. Chinese and Japanese have no space between.
 */
export function joinHeard(field: string, piece: string): string {
  const next = piece.trim();
  if (!next) return field;
  const had = field.replace(/[ \t]+$/, "");
  if (!had) return next;
  const first = next[0], goesOn = first !== first.toUpperCase() && first === first.toLowerCase();
  const before = goesOn ? had.replace(/(?<![.…])[.。]$/, "") : had;
  return before + (before.endsWith("\n") || (WIDE.test(before[before.length - 1]) && WIDE.test(first)) ? "" : " ") + next;
}
/** The end of what is already written, so the next piece is spelt as its continuation. */
export const PIECE_CONTEXT = 300;
export const contextOf = (field: string) => field.trim().slice(-PIECE_CONTEXT);

/**
 * WHAT A PIECE COSTS. A call on its own costs at least one credit, and a minute of talking is a
 * dozen pieces: charged like that it would cost a dozen. So the month's own meter is the measure
 * (lib/voice/voice-usage.ts, one atomic count per account): a credit is charged as the count
 * passes each `secondsPerCredit`, whoever sends the piece and however small it is cut.
 */
export function secondsPerCredit(config?: PricingConfig, margin?: number): number {
  let n = 1;
  while (n < 3600 && voiceCredits(transcribeCostUsd(n + 1), config, margin) <= 1) n += 1;
  return n;
}
export const creditsPassed = (before: number, after: number, perCredit: number) => Math.max(0, Math.floor(Math.max(0, after) / perCredit) - Math.floor(Math.max(0, before) / perCredit));
