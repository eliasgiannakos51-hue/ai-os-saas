/**
 * HOLDING THE CORE (the owner's third video, 2026-12-31): two pinching hands
 * pull it bigger or push it smaller; one pinch on it turns it. The person's
 * hands come from lib/assistant/gestures.ts, one reading each; this only says
 * what holding them means for the core.
 *
 * Pure: scripts/tests/assistant-two-hands.test.mjs runs it.
 */
import type { HandReading, Point } from "./gestures";

export type CorePose = { scale: number; yaw: number; pitch: number };
export const REST: CorePose = { scale: 1, yaw: 0, pitch: 0 };
export const SCALE = { min: 0.45, max: 2.2 };

export type Hold =
  | { kind: "none" }
  | { kind: "turn"; from: Point; pose: CorePose }
  | { kind: "stretch"; from: number; pose: CorePose };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** One step: what is held now, and where the core is because of it. `onCore`: a single pinch began on the core itself. */
export function holdCore(hold: Hold, pose: CorePose, hands: readonly HandReading[], onCore: (p: Point) => boolean): { hold: Hold; pose: CorePose } {
  const pinched = hands.filter((h) => h.pinch);
  if (pinched.length >= 2) {
    const d = Math.max(0.02, apart(pinched[0].point, pinched[1].point));
    if (hold.kind !== "stretch") return { hold: { kind: "stretch", from: d, pose }, pose };
    return { hold, pose: { ...hold.pose, scale: clamp((hold.pose.scale * d) / hold.from, SCALE.min, SCALE.max) } };
  }
  if (pinched.length === 1) {
    const p = pinched[0].point;
    // Letting go with one hand leaves the core where it is; it does not start turning.
    if (hold.kind === "stretch") return { hold: { kind: "none" }, pose };
    if (hold.kind === "none") return onCore(p) ? { hold: { kind: "turn", from: p, pose }, pose } : { hold, pose };
    return { hold, pose: { ...pose, yaw: hold.pose.yaw + (p.x - hold.from.x) * 5, pitch: clamp(hold.pose.pitch + (p.y - hold.from.y) * 4, -1.4, 1.4) } };
  }
  return { hold: { kind: "none" }, pose };
}
