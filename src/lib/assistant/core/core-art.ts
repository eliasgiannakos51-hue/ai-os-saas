/**
 * THE ASSISTANT'S CORE, drawn on a 2D canvas (the owner's three videos,
 * 2026-12-31): a small sun with orbits around it in three dimensions, a shell
 * of dust, fragments of data, and a ring that is the voice. It turns and grows
 * with the hands (CorePose, lib/assistant/two-hands.ts), warms when it is held
 * or something failed, and speeds up as it works harder.
 *
 * Two shapes live here: "reactor" (orbits) and "pearl" (a glass sphere whose
 * colours flow). The third, "neural", is the WebGL one (../orb/neural-orb.ts).
 *
 * An original drawing: nothing in it is taken from a film or from the videos.
 * It only draws; scripts/tests/assistant-core-art.test.mjs runs it against a
 * recording canvas.
 */
import type { AssistantPalette } from "../theme";
import type { CorePose } from "../two-hands";

export type CorePhase = "idle" | "listening" | "thinking" | "speaking";
export type CoreFrame = {
  /** seconds since the last frame */
  dt: number;
  phase: CorePhase;
  /** 0..1: the voice being heard or spoken */
  level: number;
  working: boolean;
  pose: CorePose;
  held: boolean;
  /** seconds since each happened, or Infinity */
  sinceWake: number;
  sinceDone: number;
  sinceError: number;
};
type Ctx = CanvasRenderingContext2D;
type V3 = [number, number, number];

const TAU = Math.PI * 2;

/** How hard it is working, 0..1: what every speed and brightness follows. */
export function energyOf(phase: CorePhase, working: boolean): number {
  if (working) return 1;
  return phase === "thinking" ? 0.85 : phase === "speaking" ? 0.6 : phase === "listening" ? 0.45 : 0.2;
}

function rgb(hex: string): V3 {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mix = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const css = (c: V3, a: number): string => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.min(1, Math.max(0, a)).toFixed(3)})`;
const WHITE: V3 = [255, 255, 255];

/** The same scatter every time: a person's core does not change shape between visits. */
function scatter(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

const PHI = (1 + Math.sqrt(5)) / 2;
const ICO: V3[] = ([[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]] as V3[])
  .map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; });
const ICO_EDGES: [number, number][] = ICO.flatMap((a, i) => ICO.map((b, j) => [i, j] as [number, number]).filter(([, j]) => j > i && Math.hypot(a[0] - ICO[j][0], a[1] - ICO[j][1], a[2] - ICO[j][2]) < 1.1));

export class CoreArt {
  private clock = 0;
  private spin = 0;
  private energy = 0.2;
  private heat = 0;
  private level = 0;
  private scale = 0.6;
  private readonly dust: { p: V3; n: number; s: number }[];
  private readonly orbits: { r: number; tilt: number; node: number; speed: number; from: number; far: boolean }[];
  private readonly bits: { a: number; r: number; w: number; f: number }[];

  /** `light`: a phone gets fewer grains and shorter arithmetic, the same shape. */
  constructor(private readonly kind: "reactor" | "pearl", private readonly light = false) {
    const dust = light ? 260 : 520;
    const rnd = scatter(71993);
    this.dust = Array.from({ length: dust }, (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / dust;
      const a = i * Math.PI * (3 - Math.sqrt(5));
      const q = Math.sqrt(1 - y * y);
      return { p: [Math.cos(a) * q, y, Math.sin(a) * q], n: rnd() * TAU, s: 0.6 + rnd() * 1.1 };
    });
    this.orbits = Array.from({ length: 13 }, (_, i) => ({
      r: 0.5 + 0.043 * i, tilt: 0.5 + rnd() * 0.95, node: (i * TAU) / 13 + rnd() * 0.5, speed: (i % 2 ? -1 : 1) * (0.5 + rnd() * 0.7), from: rnd() * TAU, far: i % 3 === 1,
    }));
    this.bits = Array.from({ length: 110 }, () => ({ a: rnd() * TAU, r: 0.4 + rnd() * 0.68, w: 0.012 + rnd() * 0.05, f: 0.4 + rnd() * 2.2 }));
  }

  /** Paint one frame on a canvas of w by h pixels, the core in its middle, or `lift` of the height above it. */
  draw(ctx: Ctx, w: number, h: number, f: CoreFrame, palette: AssistantPalette, lift = 0): void {
    const size = Math.min(w, h);
    const dt = Math.min(0.1, Math.max(0, f.dt));
    const ease = (from: number, to: number, speed: number) => from + (to - from) * Math.min(1, dt * speed);
    this.energy = ease(this.energy, energyOf(f.phase, f.working), 3);
    this.heat = ease(this.heat, f.held || f.sinceError < 2.5 ? 1 : 0, 5);
    this.level = ease(this.level, f.level, f.level > this.level ? 18 : 7);
    this.scale = ease(this.scale, f.pose.scale, 9);
    this.clock += dt;
    this.spin += dt * (0.12 + 0.75 * this.energy);
    const main = mix(rgb(palette.main), rgb(palette.hot), this.heat * 0.85);
    const second = mix(rgb(palette.second), rgb(palette.hot), this.heat * 0.6);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h * (0.5 - lift));
    ctx.lineCap = "round";
    const R = size * 0.36 * this.scale;
    const u = size / 600; // a hair on any screen
    ctx.globalCompositeOperation = "lighter";
    this.halo(ctx, R * 1.5, main, 0.1 + 0.12 * this.energy + 0.1 * this.level);
    if (this.kind === "pearl") this.pearl(ctx, R, u, f, main, second, rgb(palette.hot));
    else this.reactor(ctx, R, u, f, main, second);
    this.voice(ctx, R * (this.kind === "pearl" ? 0.8 : 0.5), u, f, main, second);
    this.pulses(ctx, R, u, f, main);
    ctx.restore();
  }

  // ------------------------------------------------------------ shared parts
  /** A soft round light. */
  private halo(ctx: Ctx, r: number, c: V3, a: number, x = 0, y = 0): void {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, css(c, a));
    g.addColorStop(0.4, css(c, a * 0.35));
    g.addColorStop(1, css(c, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }

  /** The voice, as a ring that is never still while there is one. */
  private voice(ctx: Ctx, r: number, u: number, f: CoreFrame, main: V3, second: V3): void {
    if (f.phase !== "speaking" && f.phase !== "listening") return;
    const amp = r * (0.03 + 0.2 * this.level);
    for (const [k, c, a, w] of [[0, main, 0.95, 1.8], [1.7, second, 0.5, 1.2]] as [number, V3, number, number][]) {
      ctx.beginPath();
      for (let i = 0; i <= 160; i++) {
        const th = (i / 160) * TAU;
        const wave = Math.sin(th * 5 + this.clock * 3.1 + k) * 0.5 + Math.sin(th * 9 - this.clock * 4.7 + k) * 0.3 + Math.sin(th * 17 + this.clock * 7.3) * 0.2 * this.level;
        const rr = r + amp * wave;
        if (i === 0) ctx.moveTo(Math.cos(th) * rr, Math.sin(th) * rr);
        else ctx.lineTo(Math.cos(th) * rr, Math.sin(th) * rr);
      }
      ctx.closePath();
      ctx.strokeStyle = css(c, a * (0.35 + 0.65 * this.level));
      ctx.lineWidth = w * u;
      ctx.stroke();
    }
  }

  /** It heard its name; it finished. */
  private pulses(ctx: Ctx, R: number, u: number, f: CoreFrame, main: V3): void {
    for (const since of [f.sinceWake, f.sinceDone]) {
      if (!(since >= 0 && since < 1.2)) continue;
      const k = since / 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, R * (0.3 + 1.15 * (1 - (1 - k) ** 3)), 0, TAU);
      ctx.strokeStyle = css(main, 0.8 * (1 - k) ** 2);
      ctx.lineWidth = (1 + 5 * (1 - k)) * u;
      ctx.stroke();
    }
  }

  private turned(p: V3, yaw: number, pitch: number): V3 {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const x = p[0] * cy + p[2] * sy, z = p[2] * cy - p[0] * sy;
    return [x, p[1] * cp - z * sp, z * cp + p[1] * sp];
  }

  // ------------------------------------------------------------ the reactor
  private reactor(ctx: Ctx, R: number, u: number, f: CoreFrame, main: V3, second: V3): void {
    const e = this.energy, t = this.clock;
    const yaw = f.pose.yaw + this.spin * 0.35, pitch = f.pose.pitch + 0.28 * Math.sin(t * 0.23);

    // the thin scale around it
    ctx.lineWidth = 1 * u;
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * TAU + this.spin * 0.08, long = i % 8 === 0;
      ctx.strokeStyle = css(long ? main : second, long ? 0.5 : 0.18);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * 1.2, Math.sin(a) * R * 1.2);
      ctx.lineTo(Math.cos(a) * R * (long ? 1.25 : 1.225), Math.sin(a) * R * (long ? 1.25 : 1.225));
      ctx.stroke();
    }
    for (const [r, span, dir, a] of [[1.14, 1.5, 0.4, 0.55], [1.14, 0.7, 0.4, 0.55], [1.3, 0.9, -0.25, 0.3]] as [number, number, number, number][]) {
      const from = this.spin * dir + span * 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, R * r, from, from + span);
      ctx.strokeStyle = css(main, a);
      ctx.lineWidth = 1.6 * u;
      ctx.stroke();
    }
    if (f.working) {
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.08, t * 3.2, t * 3.2 + 1.1);
      ctx.strokeStyle = css(WHITE, 0.75);
      ctx.lineWidth = 2.4 * u;
      ctx.stroke();
    }

    // fragments of data, flickering across its disc
    for (const b of this.bits) {
      const on = Math.sin(t * b.f * (0.6 + e) + b.a * 7);
      if (on < 0.1) continue;
      const a = b.a + this.spin * 0.12;
      ctx.fillStyle = css(b.w > 0.04 ? main : WHITE, on * (0.12 + 0.35 * e));
      ctx.fillRect(Math.cos(a) * b.r * R, Math.sin(a) * b.r * R, b.w * R, 1.3 * u);
    }

    // the orbits, each a ring with a bright head and a fading tail
    ctx.lineCap = "butt"; // round ends would overlap into beads
    for (const o of this.orbits) {
      const head = o.from + this.spin * o.speed * 2.6;
      const c = o.far ? second : main;
      let last: V3 | null = null;
      const steps = this.light ? 52 : 84;
      for (let i = 0; i <= steps; i++) {
        const th = (i / steps) * TAU;
        const flat: V3 = [Math.cos(th) * o.r, Math.sin(th) * o.r * Math.cos(o.tilt), Math.sin(th) * o.r * Math.sin(o.tilt)];
        const p = this.turned([flat[0] * Math.cos(o.node) - flat[1] * Math.sin(o.node), flat[0] * Math.sin(o.node) + flat[1] * Math.cos(o.node), flat[2]], yaw, pitch);
        const q = 1 / (1 - p[2] * 0.28);
        const at: V3 = [p[0] * q * R * 1.08, p[1] * q * R * 1.08, p[2]];
        if (last) {
          const tail = ((((head - th) * Math.sign(o.speed)) % TAU) + TAU) % TAU;
          ctx.strokeStyle = css(c, (0.2 + 0.14 * e + 0.8 * Math.exp(-tail * (1.1 - 0.6 * e))) * (0.5 + 0.5 * (p[2] + 1) * 0.5));
          ctx.lineWidth = (0.8 + 1.5 * Math.exp(-tail * 1.4)) * u * q;
          ctx.beginPath();
          ctx.moveTo(last[0], last[1]);
          ctx.lineTo(at[0], at[1]);
          ctx.stroke();
          // the same stretch again, wide and faint: the line's own glow
          ctx.strokeStyle = css(c, 0.05 + 0.2 * Math.exp(-tail * 1.2));
          ctx.lineWidth = 7 * u * q;
          ctx.stroke();
          if (tail < TAU / steps) this.halo(ctx, 15 * u * q, WHITE, 0.6, at[0], at[1]);
        }
        last = at;
      }
    }

    // the dust shell, breathing with the voice
    for (const d of this.dust) {
      const swell = 0.66 + 0.05 * Math.sin(t * 1.7 + d.n) * (0.5 + e) + 0.16 * this.level * Math.sin(d.n * 3 + t * 9);
      const p = this.turned([d.p[0] * swell, d.p[1] * swell, d.p[2] * swell], yaw * 1.4, pitch);
      const near = (p[2] + 1) / 2, q = 1 / (1 - p[2] * 0.3), s = d.s * u * (0.9 + near * 1.6);
      ctx.fillStyle = css(near > 0.8 ? mix(main, WHITE, 0.45) : near > 0.5 ? main : second, 0.2 + 0.75 * near * near);
      ctx.fillRect(p[0] * q * R - s / 2, p[1] * q * R - s / 2, s, s);
    }

    // the cage around the sun, and the sun
    const cage = ICO.map((v) => this.turned(v, -this.spin * 1.1, this.spin * 0.7 + f.pose.pitch));
    ctx.lineWidth = 1.1 * u;
    for (const [i, j] of ICO_EDGES) {
      const a = cage[i], b = cage[j], k = R * (0.25 + 0.05 * this.level);
      ctx.strokeStyle = css(mix(main, WHITE, 0.4), 0.18 + 0.4 * ((a[2] + b[2] + 2) / 4));
      ctx.beginPath();
      ctx.moveTo(a[0] * k, a[1] * k);
      ctx.lineTo(b[0] * k, b[1] * k);
      ctx.stroke();
    }
    const beat = 1 + 0.05 * Math.sin(t * 2.1) + 0.45 * this.level + 0.12 * e;
    this.halo(ctx, R * 0.5 * beat, main, 0.75);
    this.halo(ctx, R * 0.2 * beat, WHITE, 0.95);
  }

  // ------------------------------------------------------------ the pearl
  private pearl(ctx: Ctx, R: number, u: number, f: CoreFrame, main: V3, second: V3, hot: V3): void {
    const t = this.clock * (0.5 + this.energy * 1.5), e = this.energy;
    const r = R * (0.6 + 0.02 * Math.sin(this.clock * 1.6) + 0.07 * this.level);
    // hair-thin circles and their dots
    for (let i = 0; i < 4; i++) {
      const rr = R * (0.92 + i * 0.12);
      ctx.beginPath();
      ctx.arc(0, 0, rr, 0, TAU);
      ctx.strokeStyle = css(i % 2 ? second : main, 0.16);
      ctx.lineWidth = 1 * u;
      ctx.stroke();
      const a = this.spin * (i % 2 ? -0.9 : 0.6) + i * 2.1 + f.pose.yaw;
      ctx.beginPath();
      ctx.arc(0, 0, rr, a, a + 0.5 + e * 0.8);
      ctx.strokeStyle = css(i % 2 ? second : main, 0.75);
      ctx.lineWidth = 1.7 * u;
      ctx.stroke();
      this.halo(ctx, 9 * u, WHITE, 0.7, Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.clip();
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = css(mix(second, [10, 8, 40], 0.45), 1);
    ctx.fillRect(-r, -r, r * 2, r * 2);
    // Colours laid over one another, not added: added, they all end in white.
    const rose: V3 = mix(hot, [255, 90, 190], 0.55);
    const flow: [V3, number, number, number][] = [[second, 1.1, 4.2, 1.15], [main, 1.3, 2.1, 1.05], [rose, 0.9, 0, 1.1], [mix(hot, WHITE, 0.25), 0.7, 1.2, 0.7], [mix(main, WHITE, 0.7), 1.7, 3.3, 0.6]];
    for (const [c, sp, off, wide] of flow) {
      const x = Math.sin(t * sp * 0.7 + off + f.pose.yaw) * r * 0.62, y = Math.cos(t * sp * 0.53 + off * 1.7 + f.pose.pitch) * r * 0.62;
      this.halo(ctx, r * wide * 1.25, c, 0.95, x, y);
    }
    const rim = ctx.createRadialGradient(0, 0, r * 0.72, 0, 0, r);
    rim.addColorStop(0, css([4, 6, 20], 0));
    rim.addColorStop(0.86, css([4, 6, 20], 0.3));
    rim.addColorStop(1, css(mix(main, WHITE, 0.5), 0.7));
    ctx.fillStyle = rim;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
    this.halo(ctx, r * 0.34, WHITE, 0.45, -r * 0.4, -r * 0.46);
    if (f.working) {
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.12, this.clock * 3.2, this.clock * 3.2 + 1.2);
      ctx.strokeStyle = css(WHITE, 0.8);
      ctx.lineWidth = 2.4 * u;
      ctx.stroke();
    }
  }
}
