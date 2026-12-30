/**
 * THE CINEMATIC EDIT — an «Iron Man edit from zero» (the owner, 2026-12-30,
 * from two reels: a cut-on-the-beat, colour-graded, kinetic-text edit, and
 * Apple-Watch-style motion graphics).
 *
 * This file is the BRAIN, and nothing in it touches a canvas, a file or the
 * network, so scripts/tests/cine.test.mjs runs every decision it makes:
 *
 *   - beatsFromEnergy / beatGrid: WHEN to cut — the beats of the music,
 *     from an uploaded track's energy envelope or from a known tempo;
 *   - planEdit: the TIMELINE — which clip plays in each gap between beats,
 *     from where, with which transition in, and where the title cards land;
 *   - activeAt / transitionAt / titleAt: WHAT to draw at a moment t, read
 *     by the canvas renderer (lib/editing/cine-draw.ts) and by the tests;
 *   - STYLES: the LOOK — the colour grade, glow, vignette and title of each
 *     preset, «tech» being the Iron-Man one.
 *
 * The person's clips never leave the device: the browser hands this file
 * only their durations and an energy envelope, and draws the result itself.
 */

// ------------------------------------------------------------ the look

export type Grade = {
  /** multipliers and shift per channel, shadows then highlights (teal → orange for «tech»). */
  shadow: [number, number, number];
  highlight: [number, number, number];
  contrast: number;
  saturate: number;
  /** 0..1 strength of the bloom/glow drawn from the bright parts. */
  glow: number;
  /** 0..1 darkness of the vignette at the corners. */
  vignette: number;
  /** 0..1 film grain. */
  grain: number;
};

export type TitleStyle = { font: string; weight: number; track: number; anim: "rise" | "whip" | "pop" | "type"; caps: boolean };

export type Style = {
  name: StyleName;
  grade: Grade;
  title: TitleStyle;
  /** seconds a crossfade or whip into a new shot lasts. */
  transition: number;
  /** a white flash on the strongest beats, 0..1. */
  flash: number;
  /** when no music sets the tempo, cut at this beat (seconds). */
  defaultBeat: number;
  /** accent colour (CSS), for the title and the beat flash. */
  accent: string;
  /** draw the Apple-Watch-style HUD (progress ring, corner brackets, beat pulse). */
  hud: boolean;
};

/** Timeline colours, one per clip, cycled (used by the editor). */
export const CLIP_COLORS = ["#38bdf8", "#f472b6", "#a78bfa", "#34d399", "#fbbf24", "#fb7185"];

export const STYLE_NAMES = ["tech", "cinematic", "energetic", "clean"] as const;
export type StyleName = (typeof STYLE_NAMES)[number];

export const STYLES: Record<StyleName, Style> = {
  // The Iron-Man look: teal shadows, orange highlights, strong bloom, a hard
  // vignette, kinetic all-caps title, a flash on the downbeat.
  tech: {
    name: "tech",
    grade: { shadow: [0.82, 1.0, 1.15], highlight: [1.15, 1.03, 0.82], contrast: 1.18, saturate: 1.12, glow: 0.55, vignette: 0.45, grain: 0.06 },
    title: { font: "'Space Grotesk', system-ui, sans-serif", weight: 700, track: 0.12, anim: "whip", caps: true },
    transition: 0.22, flash: 0.5, defaultBeat: 0.5, accent: "#38bdf8", hud: true,
  },
  cinematic: {
    name: "cinematic",
    grade: { shadow: [0.9, 0.98, 1.08], highlight: [1.1, 1.02, 0.9], contrast: 1.1, saturate: 1.05, glow: 0.3, vignette: 0.5, grain: 0.08 },
    title: { font: "'Space Grotesk', system-ui, sans-serif", weight: 600, track: 0.06, anim: "rise", caps: false },
    transition: 0.5, flash: 0.15, defaultBeat: 1.0, accent: "#e5e7eb", hud: false,
  },
  energetic: {
    name: "energetic",
    grade: { shadow: [1.0, 0.95, 1.05], highlight: [1.1, 1.05, 0.95], contrast: 1.2, saturate: 1.25, glow: 0.4, vignette: 0.3, grain: 0.04 },
    title: { font: "'Space Grotesk', system-ui, sans-serif", weight: 700, track: 0.1, anim: "pop", caps: true },
    transition: 0.14, flash: 0.6, defaultBeat: 0.4, accent: "#f472b6", hud: true,
  },
  clean: {
    name: "clean",
    grade: { shadow: [1.0, 1.0, 1.0], highlight: [1.0, 1.0, 1.0], contrast: 1.04, saturate: 1.02, glow: 0.12, vignette: 0.2, grain: 0.02 },
    title: { font: "system-ui, sans-serif", weight: 600, track: 0.02, anim: "type", caps: false },
    transition: 0.35, flash: 0, defaultBeat: 1.2, accent: "#38bdf8", hud: false,
  },
};

export function styleOf(name: string): Style {
  return STYLES[(STYLE_NAMES as readonly string[]).includes(name) ? (name as StyleName) : "tech"];
}

/** One channel of the grade at a brightness v (0..1): lifts shadows and rolls highlights to the grade's tints. */
export function toneMap(grade: Grade, channel: 0 | 1 | 2, v: number): number {
  const x = Math.min(1, Math.max(0, v));
  const mix = grade.shadow[channel] * (1 - x) + grade.highlight[channel] * x;
  const contrasted = (x - 0.5) * grade.contrast + 0.5;
  return Math.min(1, Math.max(0, contrasted * mix));
}

// ------------------------------------------------------------ the beats

export type Beat = { t: number; strength: number };

/**
 * ONSET ENVELOPE — how much LOUDER each window got than the one before,
 * negatives clipped to zero. The starts of notes and drum hits are where the
 * loudness jumps, so this "spectral/energy flux" spikes at them. It is what
 * onset detectors (librosa's `onset_strength`, lwbd) read instead of the raw
 * level: a long loud note has high energy but no new onset, and flux ignores
 * it the way an ear does.
 */
export function onsetEnvelope(energy: number[]): number[] {
  if (energy.length === 0) return [];
  const flux = [0];
  for (let i = 1; i < energy.length; i++) flux.push(Math.max(0, energy[i] - energy[i - 1]));
  return flux;
}

/**
 * Beats as onsets: peaks of the onset envelope that clear an ADAPTIVE
 * threshold (the local mean of the flux times `sensitivity`) and sit at least
 * `minGap` apart. `strength` is the flux height over the track's loudest
 * onset, 0..1 — used to put the flashy cuts on the real hits, not every N-th.
 */
export function detectBeats(energy: number[], hop: number, opts: { sensitivity?: number; minGap?: number } = {}): Beat[] {
  const sensitivity = opts.sensitivity ?? 1.5;
  const minGap = opts.minGap ?? 0.25;
  const flux = onsetEnvelope(energy);
  const max = flux.reduce((m, v) => (v > m ? v : m), 1e-9);
  const win = Math.max(3, Math.round(0.4 / hop));
  const beats: Beat[] = [];
  let lastT = -Infinity;
  for (let i = 1; i < flux.length - 1; i++) {
    let sum = 0, n = 0;
    for (let j = i - win; j <= i + win; j++) if (j >= 0 && j < flux.length) { sum += flux[j]; n++; }
    const local = n ? sum / n : 0;
    const peak = flux[i] >= flux[i - 1] && flux[i] > flux[i + 1];
    const t = i * hop;
    // `max * 0.08` is a noise floor, so a near-silent track yields no beats.
    if (peak && flux[i] > local * sensitivity && flux[i] > max * 0.08 && t - lastT >= minGap) {
      beats.push({ t: Number(t.toFixed(3)), strength: Number((flux[i] / max).toFixed(3)) });
      lastT = t;
    }
  }
  return beats;
}

/** The beat times alone — the shape the grid path and the tests use. */
export function beatsFromEnergy(energy: number[], hop: number, opts: { sensitivity?: number; minGap?: number } = {}): number[] {
  return detectBeats(energy, hop, opts).map((b) => b.t);
}

/**
 * Which clip plays in each of `shots` shots, across `clips` sources. NEVER the
 * same clip twice in a row, and the least-used clip comes next, so a long edit
 * spreads evenly instead of reading as A-B-A-B (the pattern Beatcut and other
 * beat-sync editors call out as the giveaway of an automatic cut). Seeded, so
 * the same material always plans the same edit.
 */
export function pickClipOrder(shots: number, clips: number, seed = 1): number[] {
  if (clips <= 1) return new Array(Math.max(0, shots)).fill(0);
  const out: number[] = [];
  const used = new Array(clips).fill(0);
  let prev = -1;
  let s = (seed % 2147483647 + 2147483647) % 2147483647 || 1;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < shots; i++) {
    const cand = [];
    for (let c = 0; c < clips; c++) if (c !== prev) cand.push(c);
    const minUse = Math.min(...cand.map((c) => used[c]));
    const least = cand.filter((c) => used[c] === minUse);
    const pick = least[Math.floor(rnd() * least.length) % least.length];
    out.push(pick); used[pick]++; prev = pick;
  }
  return out;
}

/**
 * The loudness of a track over time: the RMS of each `hop`-second window.
 * The browser decodes the audio and hands the samples; beatsFromEnergy then
 * reads the beats out of this.
 */
export function energyEnvelope(samples: Float32Array | number[], sampleRate: number, hop: number): number[] {
  const step = Math.max(1, Math.round(hop * sampleRate));
  const out: number[] = [];
  for (let i = 0; i < samples.length; i += step) {
    let sum = 0;
    const end = Math.min(samples.length, i + step);
    for (let j = i; j < end; j++) sum += samples[j] * samples[j];
    out.push(Math.sqrt(sum / Math.max(1, end - i)));
  }
  return out;
}

/** An even beat grid from a known tempo, across `seconds`. */
export function beatGrid(bpm: number, seconds: number, offset = 0): number[] {
  const step = 60 / Math.max(1, bpm);
  const grid: number[] = [];
  for (let t = offset; t < seconds - 1e-6; t += step) grid.push(Number(t.toFixed(3)));
  return grid;
}

// ------------------------------------------------------------ the timeline

/** A source clip. `still` marks a photo, which has no footage to scrub — it
 *  fills its shot with a slow Ken-Burns move instead (lib/editing/cine-draw.ts). */
export type Clip = { duration: number; still?: boolean };
export type Transition = "cut" | "crossfade" | "whip" | "flash";
export type Segment = { clip: number; in: number; len: number; transition: Transition; strong: boolean };
export type TitleCard = { text: string; at: number; len: number };
export type EditPlan = { segments: Segment[]; titles: TitleCard[]; style: Style; seconds: number };

const MIN_SEG = 0.28;
const MAX_SEG = 2.2;

/** Cut points from beats, with nothing shorter than MIN_SEG or longer than MAX_SEG, inside [0, seconds]. */
export function cutPoints(beats: number[], seconds: number): number[] {
  const cuts = [0];
  for (const b of beats) {
    if (b <= MIN_SEG || b >= seconds - 1e-6) continue;
    if (b - cuts[cuts.length - 1] >= MIN_SEG) cuts.push(Number(b.toFixed(3)));
  }
  cuts.push(Number(seconds.toFixed(3)));
  // Split any gap longer than MAX_SEG so no shot overstays.
  const out: number[] = [cuts[0]];
  for (let i = 1; i < cuts.length; i++) {
    const prev = out[out.length - 1];
    const gap = cuts[i] - prev;
    if (gap > MAX_SEG) {
      const pieces = Math.ceil(gap / MAX_SEG);
      for (let k = 1; k < pieces; k++) out.push(Number((prev + (gap * k) / pieces).toFixed(3)));
    }
    out.push(cuts[i]);
  }
  return out;
}

/**
 * The edit: the clips cut to the beats. Each gap between cuts becomes a
 * shot, the clips taken in turn, each advancing through its own footage so a
 * reused clip shows a new moment. A strong beat (every `strongEvery`-th cut)
 * gets a flash/whip; the rest crossfade or hard-cut.
 */
export function planEdit(input: {
  clips: Clip[]; beats?: number[]; beatsDetailed?: Beat[]; seconds?: number; style?: StyleName | Style; titles?: { text: string; at?: number }[]; strongEvery?: number;
}): EditPlan {
  const style = typeof input.style === "object" ? input.style : styleOf(input.style ?? "tech");
  const clips = input.clips.length ? input.clips : [{ duration: 3 }];
  const detailed = input.beatsDetailed;
  const beatTimes = input.beats?.length ? input.beats : detailed?.length ? detailed.map((b) => b.t) : null;
  const seconds = input.seconds ?? (beatTimes?.length ? beatTimes[beatTimes.length - 1] + style.defaultBeat : clips.reduce((s, c) => s + c.duration, 0));
  const beats = beatTimes ?? beatGrid(60 / style.defaultBeat, seconds);
  const cuts = cutPoints(beats, seconds);
  const strongEvery = input.strongEvery ?? 4;

  // A cut is "strong" (flash/whip) on a real high-energy hit when the music
  // was analysed; with only an even grid, every strongEvery-th cut stands in.
  const strengths = detailed?.length ? [...detailed.map((b) => b.strength)].sort((a, b) => a - b) : null;
  const strongThresh = strengths?.length ? strengths[Math.floor(strengths.length * 0.6)] : Infinity;
  const strongCut = (tCut: number): boolean => {
    if (!detailed?.length) return false;
    let best = Infinity, bd = Infinity;
    for (const b of detailed) { const d = Math.abs(b.t - tCut); if (d < bd) { bd = d; best = b.strength; } }
    return bd <= 0.12 && best >= strongThresh;
  };

  const order = pickClipOrder(cuts.length - 1, clips.length, clips.length + Math.round(seconds));
  const cursor = clips.map(() => 0); // how far we have read into each clip
  const segments: Segment[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const len = Number((cuts[i + 1] - cuts[i]).toFixed(3));
    const clip = order[i];
    const dur = Math.max(0.1, clips[clip].duration);
    let start = cursor[clip];
    if (start + len > dur) start = 0; // ran past the end — back to the top
    cursor[clip] = start + len;
    const strong = i > 0 && (detailed?.length ? strongCut(cuts[i]) : i % strongEvery === 0);
    const transition: Transition = i === 0 ? "cut" : strong ? (style.flash > 0.3 ? "flash" : "whip") : i % 2 === 0 ? "crossfade" : "cut";
    segments.push({ clip, in: Number(start.toFixed(3)), len, transition, strong });
  }

  // Title cards: the ones asked for, snapped to the nearest cut; plus, if a
  // hero line was given with no time, one on the first strong beat.
  const titles: TitleCard[] = [];
  for (const want of input.titles ?? []) {
    const text = want.text.trim();
    if (!text) continue;
    const at = want.at ?? cuts[Math.min(cuts.length - 2, strongEvery)];
    const snapped = cuts.reduce((best, c) => (Math.abs(c - at) < Math.abs(best - at) ? c : best), cuts[0]);
    titles.push({ text, at: snapped, len: Math.min(2.2, Math.max(1.2, style.transition * 6)) });
  }
  return { segments, titles, style, seconds };
}

/** The segment playing at time t, and how far into it (0..1), plus its start. */
export function activeAt(plan: EditPlan, t: number): { index: number; seg: Segment; start: number; into: number } | null {
  let start = 0;
  for (let i = 0; i < plan.segments.length; i++) {
    const seg = plan.segments[i];
    if (t < start + seg.len || i === plan.segments.length - 1) {
      return { index: i, seg, start, into: seg.len ? Math.min(1, Math.max(0, (t - start) / seg.len)) : 0 };
    }
    start += seg.len;
  }
  return plan.segments.length ? { index: 0, seg: plan.segments[0], start: 0, into: 0 } : null;
}

/** The source-clip time a segment shows at moment t, looping if the shot outlasts the clip. A still has no timeline — always 0. */
export function sourceTime(seg: Segment, clip: Clip, intoSeconds: number): number {
  if (clip.still) return 0;
  const dur = Math.max(0.1, clip.duration);
  return (seg.in + Math.max(0, intoSeconds)) % dur;
}

/** 0..1 across a transition at the start of the active shot (1 = fully in). */
export function transitionAt(plan: EditPlan, t: number): { kind: Transition; alpha: number } {
  const a = activeAt(plan, t);
  if (!a || a.index === 0) return { kind: "cut", alpha: 1 };
  const into = t - a.start;
  const dur = a.seg.transition === "flash" ? plan.style.flash * 0.5 + 0.08 : plan.style.transition;
  return { kind: a.seg.transition, alpha: dur <= 0 ? 1 : Math.min(1, into / dur) };
}

/** The title to draw at t, with its own 0..1 progress, or null. */
export function titleAt(plan: EditPlan, t: number): { card: TitleCard; progress: number } | null {
  for (const card of plan.titles) {
    if (t >= card.at && t < card.at + card.len) return { card, progress: (t - card.at) / card.len };
  }
  return null;
}

/**
 * The HUD at moment t (the «Apple-Watch motion graphics» over the edit):
 * `ring` fills 0→1 across the whole edit, `beat` counts the cut we are on, and
 * `pulse` is 1 right on a cut and decays to 0 before the next — so the corner
 * graphics throb on the beat. Pure, so cine.test.mjs checks it; cine-draw.ts
 * paints it.
 */
export function hudState(plan: EditPlan, t: number): { ring: number; beat: number; pulse: number } {
  const ring = plan.seconds > 0 ? Math.min(1, Math.max(0, t / plan.seconds)) : 0;
  const a = activeAt(plan, t);
  if (!a) return { ring, beat: 0, pulse: 0 };
  const into = Math.max(0, t - a.start);
  const span = Math.max(0.001, a.seg.len);
  // 1 at the cut, easing to 0 over the first 60% of the shot.
  const pulse = Math.max(0, 1 - into / (span * 0.6));
  return { ring, beat: a.index, pulse: Number(pulse.toFixed(3)) };
}
