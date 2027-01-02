/**
 * WHAT THE PERSON SHOWS WHILE THEY TALK (docs/QUEUE.md PAR-29; the switch "voice-sight"): the camera or the screen, beside the
 * voice conversation. ONE STILL PICTURE GOES WITH EACH QUESTION, taken the moment the person stops talking, and nothing else
 * leaves the device: no video, no sound beside the clip that is transcribed, and nothing at all between questions.
 *
 * Pure: scripts/tests/voice-sight.test.mjs.
 */
export type SightKind = "camera" | "screen";
/** Large enough to read a label or a page of a screen, and small enough to go before the answer is waited for. */
export const SIGHT_SIDE: Record<SightKind, number> = { camera: 1280, screen: 1568 };
export const SIGHT_QUALITY = 0.82;

/** The size of the picture that goes: the whole frame, smaller, never larger than it was. */
export function frameSize(width: number, height: number, kind: SightKind): { width: number; height: number } | null {
  if (!(width > 0) || !(height > 0)) return null;
  const k = Math.min(1, SIGHT_SIDE[kind] / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}
/** Why it did not open, as the device says it, in one of the three things that can be done about it. */
export const sightRefusal = (name: string): "denied" | "none" | "failed" => (name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" || name === "OverconstrainedError" ? "none" : "failed");
