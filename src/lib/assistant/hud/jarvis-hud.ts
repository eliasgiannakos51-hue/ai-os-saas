/**
 * THE JARVIS CORE — the Iron-Man HUD drawn around the Assistant's orb (the
 * owner, 2026-12-31: «κάντο όπως τα βίντεο»). Cyan light lines on the dark
 * page, a few orange details, rings that turn at their own speeds, a radar
 * sweep while it thinks, and a ring of voice bars that moves while it listens
 * or speaks. The neural orb (lib/assistant/orb/neural-orb.ts) sits in the
 * middle as the core; this file draws only the frame around it.
 *
 * The geometry and the timing are pure functions (ringSpeed, voiceVisible,
 * barLength, rgba), so scripts/tests/jarvis-hud.test.mjs checks what the HUD
 * does in each phase without a canvas; drawJarvisHud only paints them.
 */
import { ASSISTANT_ACCENT, ASSISTANT_WARM } from "@/lib/assistant/theme";

export type HudPhase = "idle" | "listening" | "thinking" | "speaking";

export type HudFrame = {
  /** How far the rings have turned, in radians. The caller ADDS to it every
   *  frame (turnRings), so a change of phase changes the speed, never the place. */
  rot: number;
  /** seconds since the page started */
  t: number;
  phase: HudPhase;
  /** 0..1: the voice — the person's while listening, the assistant's while speaking */
  level: number;
  /** a tool or a computer job is running */
  working: boolean;
  /** seconds since the wake word (Infinity if never) */
  sinceWake: number;
  /** seconds since the last answer finished (Infinity if never) */
  sinceDone: number;
};

/** How fast the main rings turn, in radians a second: calm at rest, busy while it works. */
export function ringSpeed(phase: HudPhase, working: boolean): number {
  if (working) return 0.7;
  return { idle: 0.06, listening: 0.14, speaking: 0.1, thinking: 0.5 }[phase];
}

/** The voice ring shows only while there is a voice: listening or speaking. */
export function voiceVisible(phase: HudPhase): number {
  return phase === "listening" || phase === "speaking" ? 1 : 0;
}

/**
 * The length (0..1) of the i-th of n voice bars at time t. It follows the
 * level — silence draws nothing — and two slow waves give each bar its own
 * movement, so the ring ripples like a voice instead of pulsing as one block.
 */
export function barLength(i: number, n: number, t: number, level: number): number {
  const lv = Math.min(1, Math.max(0, level));
  if (lv === 0 || n <= 0) return 0;
  const a = Math.sin(t * 6.3 + i * 0.73) * 0.5 + 0.5;
  const b = Math.sin(t * 3.1 + i * 1.91 + (i / n) * Math.PI * 2) * 0.5 + 0.5;
  return Math.min(1, lv * (0.3 + 0.7 * a * b));
}

/** "#38bdf8" + alpha → "rgba(56,189,248,0.5)". */
export function rgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.min(1, Math.max(0, alpha)).toFixed(3)})`;
}

/** One step of the rings: the speed eases to the phase's own, and the angle
 *  grows by it. A slept tab comes back with one short step, not a leap. */
export function turnRings(ring: { rot: number; speed: number }, phase: HudPhase, working: boolean, dt: number): { rot: number; speed: number } {
  const step = Math.min(Math.max(dt, 0), 0.1);
  const speed = ring.speed + (ringSpeed(phase, working) - ring.speed) * Math.min(1, step * 4);
  return { rot: ring.rot + speed * step, speed };
}

/** Paint the HUD on a square canvas of `size` device pixels. */
export function drawJarvisHud(ctx: CanvasRenderingContext2D, size: number, f: HudFrame, cyan = ASSISTANT_ACCENT, orange = ASSISTANT_WARM): void {
  const c = size / 2;
  const R = size / 2;
  const rot = f.rot;
  const busy = f.working || f.phase === "thinking";
  const wake = f.sinceWake < 0.8 ? 1 - f.sinceWake / 0.8 : 0; // a flash on the wake word
  const done = f.sinceDone < 1 ? 1 - f.sinceDone : 0; // a glow as an answer lands
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.lineCap = "round";

  // The glow behind the core.
  const glow = ctx.createRadialGradient(c, c, 0, c, c, R * 0.95);
  glow.addColorStop(0, rgba(cyan, 0.12 + 0.1 * done));
  glow.addColorStop(0.5, rgba(cyan, 0.04));
  glow.addColorStop(1, rgba(cyan, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  // 1. The outer scale: 120 ticks, every 10th long, turning slowly.
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2 + rot * 0.35;
    const long = i % 10 === 0, mid = i % 5 === 0;
    const len = long ? R * 0.055 : mid ? R * 0.032 : R * 0.016;
    ctx.strokeStyle = rgba(cyan, long ? 0.7 : mid ? 0.4 : 0.22);
    ctx.lineWidth = Math.max(1, R * (long ? 0.006 : 0.003));
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * R * 0.95, c + Math.sin(a) * R * 0.95);
    ctx.lineTo(c + Math.cos(a) * (R * 0.95 - len), c + Math.sin(a) * (R * 0.95 - len));
    ctx.stroke();
  }

  // 2. A thin full circle.
  ring(ctx, c, R * 0.86, rgba(cyan, 0.22 + 0.4 * wake), Math.max(1, R * 0.004));

  // 3. Six heavy arcs, turning the other way.
  ctx.lineWidth = Math.max(2, R * 0.022);
  ctx.strokeStyle = rgba(cyan, (busy ? 0.85 : 0.55) + 0.3 * wake);
  for (let k = 0; k < 6; k++) {
    const a0 = -rot + (k / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(c, c, R * 0.8, a0, a0 + (Math.PI * 2) / 6 - 0.32);
    ctx.stroke();
  }

  // 4. The orange details: two short arcs orbiting fast.
  ctx.lineWidth = Math.max(2, R * 0.014);
  ctx.strokeStyle = rgba(orange, busy ? 0.95 : 0.7);
  for (const off of [0, Math.PI]) {
    const a0 = rot * 2.4 + off;
    ctx.beginPath();
    ctx.arc(c, c, R * 0.86, a0, a0 + 0.38);
    ctx.stroke();
  }

  // 5. A moving dashed ring.
  ctx.save();
  ctx.setLineDash([R * 0.02, R * 0.03]);
  ctx.lineDashOffset = -f.t * R * 0.06;
  ring(ctx, c, R * 0.72, rgba(cyan, 0.35), Math.max(1, R * 0.006));
  ctx.restore();

  // 6. The radar sweep while it thinks or works.
  if (busy) {
    const a0 = f.t * 2.2;
    const sweep = ctx.createRadialGradient(c, c, R * 0.2, c, c, R * 0.86);
    sweep.addColorStop(0, rgba(cyan, 0));
    sweep.addColorStop(1, rgba(cyan, 0.16));
    ctx.fillStyle = sweep;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, R * 0.86, a0, a0 + 0.9);
    ctx.closePath();
    ctx.fill();
  }

  // 7. The voice: 96 bars around the core, moving with the level.
  const vis = voiceVisible(f.phase);
  if (vis > 0) {
    const n = 96;
    ctx.strokeStyle = rgba(f.phase === "speaking" ? cyan : orange, 0.85);
    ctx.lineWidth = Math.max(1.5, R * 0.008);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const len = R * (0.012 + 0.1 * barLength(i, n, f.t, f.level));
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * R * 0.6, c + Math.sin(a) * R * 0.6);
      ctx.lineTo(c + Math.cos(a) * (R * 0.6 + len), c + Math.sin(a) * (R * 0.6 + len));
      ctx.stroke();
    }
  }

  // 8. The bright inner ring, glowing.
  ctx.save();
  ctx.shadowColor = rgba(cyan, 0.9);
  ctx.shadowBlur = R * (0.05 + 0.05 * done);
  ring(ctx, c, R * 0.56, rgba(cyan, 0.75 + 0.25 * done), Math.max(1.5, R * 0.012));
  ctx.restore();

  // 9. Four markers on the scale, orange on top.
  for (let k = 0; k < 4; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 2;
    ctx.fillStyle = k === 0 ? rgba(orange, 0.95) : rgba(cyan, 0.7);
    const tip = R * 0.88, base = R * 0.99, half = R * 0.025;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * tip, c + Math.sin(a) * tip);
    ctx.lineTo(c + Math.cos(a) * base + Math.cos(a + Math.PI / 2) * half, c + Math.sin(a) * base + Math.sin(a + Math.PI / 2) * half);
    ctx.lineTo(c + Math.cos(a) * base - Math.cos(a + Math.PI / 2) * half, c + Math.sin(a) * base - Math.sin(a + Math.PI / 2) * half);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function ring(ctx: CanvasRenderingContext2D, c: number, r: number, color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.stroke();
}
