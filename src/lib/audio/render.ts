import { scoreEvents, scoreSeconds, type AudioEvent, type Layer, type Score } from "@/lib/audio/score";

/**
 * THE SYNTHESISER, AND THE WAV FILE (2026-12-19). Runs in the person's
 * browser: a score (lib/audio/score.ts) is played through Web Audio into
 * an OfflineAudioContext — faster than real time, the same sound every
 * time — and written out as a 16-bit WAV. No audio leaves the device and
 * nothing is stored on our side.
 *
 * Also here, for a recording the person brings: a clean-up (rumble and
 * hiss filtered, quiet stretches gated, the level evened and normalised)
 * and a karaoke split (what is identical in both channels — usually the
 * voice — cancelled). Both honest about what they are: classic signal
 * processing, not a separation model.
 *
 * wavBytes, gateSamples and normalise are pure and run in
 * scripts/tests/audio-tool.test.mjs; the rest needs a browser.
 */

export const SAMPLE_RATE = 44100;

/** 16-bit PCM WAV from channel data. */
export function wavBytes(channels: Float32Array[], sampleRate: number): Uint8Array<ArrayBuffer> {
  const n = channels[0]?.length ?? 0;
  const ch = channels.length;
  const data = n * ch * 2;
  const out = new Uint8Array(new ArrayBuffer(44 + data));
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + data, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, data, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return out;
}

/** Peak to -1 dBFS. Silence stays silence. */
export function normalise(channels: Float32Array[]): Float32Array[] {
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
  if (peak < 1e-6) return channels;
  const k = 0.891 / peak;
  return channels.map((c) => c.map((s) => s * k));
}

/**
 * A NOISE GATE: 20 ms frames quieter than twice the room's own level
 * (the 10th-percentile frame), and never louder than -40 dBFS, are turned down to a tenth, with a short
 * fade so nothing clicks. Speech and music pass; the hum between them
 * goes.
 */
export function gateSamples(channels: Float32Array[], sampleRate: number): { channels: Float32Array[]; gatedFrames: number; frames: number } {
  const frame = Math.max(1, Math.round(sampleRate * 0.02));
  const n = channels[0]?.length ?? 0;
  const frames = Math.ceil(n / frame);
  const rms: number[] = [];
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    let count = 0;
    for (const c of channels) for (let i = f * frame; i < Math.min(n, (f + 1) * frame); i++) {
      sum += c[i] * c[i];
      count++;
    }
    rms.push(Math.sqrt(sum / Math.max(1, count)));
  }
  const floor = [...rms].sort((a, b) => a - b)[Math.floor(frames * 0.1)] ?? 0;
  // Never above -40 dBFS (0.01): music that never stops has a loud "floor",
  // and twice that would gate the music itself (found rendering a test
  // recording in Chrome, 2026-12-19: every frame was gated).
  const threshold = Math.min(floor * 2, 0.01) + 1e-5;
  const target = rms.map((r) => (r < threshold ? 0.1 : 1));
  let gatedFrames = 0;
  target.forEach((g) => g < 1 && gatedFrames++);
  const out = channels.map((c) => new Float32Array(c));
  let g = 1;
  const step = 1 / frame;
  for (let i = 0; i < n; i++) {
    const want = target[Math.floor(i / frame)];
    g += Math.max(-step * 4, Math.min(step * 4, want - g));
    for (const c of out) c[i] *= g;
  }
  return { channels: out, gatedFrames, frames };
}

// ---------------------------------------------------------------------
// The browser half.
// ---------------------------------------------------------------------

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function envelope(ctx: BaseAudioContext, at: number, attack: number, hold: number, release: number, peak: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + Math.max(0.002, attack));
  g.gain.setValueAtTime(peak, at + Math.max(0.002, attack) + Math.max(0, hold));
  g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.002, attack) + Math.max(0, hold) + Math.max(0.02, release));
  return g;
}

function osc(ctx: BaseAudioContext, type: OscillatorType, hz: number, at: number, end: number, into: AudioNode, detune = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(hz, at);
  o.detune.setValueAtTime(detune, at);
  o.connect(into);
  o.start(at);
  o.stop(end);
}

function filtered(ctx: BaseAudioContext, type: BiquadFilterType, hz: number, into: AudioNode): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = hz;
  f.connect(into);
  return f;
}

function play(ctx: BaseAudioContext, e: AudioEvent, out: AudioNode, noise: AudioBuffer) {
  const t = e.time;
  const g = e.gain * 0.35;
  const burst = (type: BiquadFilterType, hz: number, len: number, peak: number) => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const env = envelope(ctx, t, 0.001, 0, len, peak);
    env.connect(out);
    s.connect(filtered(ctx, type, hz, env));
    s.start(t);
    s.stop(t + len + 0.05);
  };
  switch (e.instrument) {
    case "kick": {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      const env = envelope(ctx, t, 0.001, 0, 0.4, g * 2.2);
      o.connect(env).connect(out);
      o.start(t);
      o.stop(t + 0.5);
      return;
    }
    case "snare":
    {
      burst("highpass", 1200, 0.18, g * 1.2);
      const body = envelope(ctx, t, 0.001, 0, 0.1, g * 0.8);
      body.connect(out);
      osc(ctx, "triangle", 185, t, t + 0.12, body);
      return;
    }
    case "hat":
      burst("highpass", 7000, 0.05, g * 0.6);
      return;
    case "clap":
      for (const d of [0, 0.012, 0.024]) {
        const s = ctx.createBufferSource();
        s.buffer = noise;
        const env = envelope(ctx, t + d, 0.001, 0, 0.12, g);
        env.connect(out);
        s.connect(filtered(ctx, "bandpass", 1500, env));
        s.start(t + d);
        s.stop(t + d + 0.2);
      }
      return;
  }
  const hold = Math.max(0, e.dur - 0.05);
  const spec: Record<string, { attack: number; release: number; decay?: number; waves: [OscillatorType, number, number][]; filter?: number }> = {
    piano: { attack: 0.005, release: 0.4, decay: 1.6, waves: [["triangle", 1, 0], ["sine", 2, 0]], filter: 4000 },
    strings: { attack: 0.18, release: 0.35, waves: [["sawtooth", 1, -6], ["sawtooth", 1, 6]], filter: 2400 },
    pad: { attack: 0.5, release: 0.9, waves: [["sawtooth", 1, -10], ["sawtooth", 1, 10], ["sine", 0.5, 0]], filter: 1200 },
    bass: { attack: 0.01, release: 0.12, waves: [["sine", 1, 0], ["triangle", 1, 0]], filter: 700 },
    pluck: { attack: 0.002, release: 0.2, decay: 0.35, waves: [["square", 1, 0]], filter: 2200 },
    lead: { attack: 0.02, release: 0.2, waves: [["sawtooth", 1, 0], ["square", 1, 5]], filter: 3200 },
    bell: { attack: 0.002, release: 1.2, decay: 2.5, waves: [["sine", 1, 0], ["sine", 2.76, 0], ["sine", 5.4, 0]] },
    organ: { attack: 0.01, release: 0.08, waves: [["sine", 1, 0], ["sine", 2, 0], ["sine", 3, 0]] },
  };
  const s = spec[e.instrument];
  if (!s) return;
  const sustain = s.decay !== undefined ? Math.min(hold, s.decay) : hold;
  const env = envelope(ctx, t, s.attack, sustain, s.release, g / s.waves.length);
  env.connect(out);
  const into = s.filter ? filtered(ctx, "lowpass", s.filter, env) : env;
  const end = t + s.attack + sustain + s.release + 0.05;
  for (const [type, ratio, detune] of s.waves) osc(ctx, type, e.hz * ratio, t, end, into, detune);
}

function effectLayer(ctx: BaseAudioContext, l: Layer, out: AudioNode, noise: AudioBuffer) {
  const env = envelope(ctx, l.at, l.attack, Math.max(0, l.len - l.attack), l.release, l.gain * 0.6);
  env.connect(out);
  const into = l.filter === "none" ? env : filtered(ctx, l.filter, l.cutoff, env);
  const end = l.at + l.len + l.release + 0.05;
  if (l.kind === "noise") {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.connect(into);
    if (into instanceof BiquadFilterNode) {
      into.frequency.setValueAtTime(l.from, l.at);
      into.frequency.exponentialRampToValueAtTime(Math.max(20, l.to), l.at + l.len);
    }
    s.start(l.at);
    s.stop(end);
    return;
  }
  const o = ctx.createOscillator();
  o.type = l.wave;
  o.frequency.setValueAtTime(l.from, l.at);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, l.to), l.at + l.len);
  o.connect(into);
  o.start(l.at);
  o.stop(end);
}

/** The score, rendered to stereo samples. */
export async function renderScore(score: Score): Promise<Float32Array[]> {
  const seconds = Math.min(185, scoreSeconds(score) + 2);
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
  const noise = noiseBuffer(ctx);
  const comp = ctx.createDynamicsCompressor();
  const master = ctx.createGain();
  master.gain.value = 0.9;
  comp.connect(master).connect(ctx.destination);
  if (score.kind === "music") for (const e of scoreEvents(score)) play(ctx, e, comp, noise);
  else for (const l of score.layers) effectLayer(ctx, l, comp, noise);
  const buffer = await ctx.startRendering();
  return normalise([buffer.getChannelData(0), buffer.getChannelData(1)]);
}

async function decode(file: ArrayBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, SAMPLE_RATE, SAMPLE_RATE);
  return ctx.decodeAudioData(file.slice(0));
}

/** A recording, cleaned: rumble under 80 Hz and hiss over 12 kHz filtered, quiet stretches gated, level evened, peak normalised. */
export async function cleanRecording(file: ArrayBuffer): Promise<{ channels: Float32Array[]; sampleRate: number; gatedShare: number; seconds: number }> {
  const input = await decode(file);
  const ctx = new OfflineAudioContext(input.numberOfChannels, input.length, input.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = input;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 80;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 12000;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -24;
  comp.ratio.value = 3;
  src.connect(hp).connect(lp).connect(comp).connect(ctx.destination);
  src.start();
  const filteredBuffer = await ctx.startRendering();
  const raw = Array.from({ length: filteredBuffer.numberOfChannels }, (_, c) => filteredBuffer.getChannelData(c));
  const gated = gateSamples(raw, filteredBuffer.sampleRate);
  return { channels: normalise(gated.channels), sampleRate: filteredBuffer.sampleRate, gatedShare: gated.gatedFrames / Math.max(1, gated.frames), seconds: input.duration };
}

/** Karaoke: what both channels share (usually the lead voice) cancelled. A mono file has nothing to separate: null. */
export async function withoutCentre(file: ArrayBuffer): Promise<{ channels: Float32Array[]; sampleRate: number } | null> {
  const input = await decode(file);
  if (input.numberOfChannels < 2) return null;
  const l = input.getChannelData(0);
  const r = input.getChannelData(1);
  const side = new Float32Array(l.length);
  for (let i = 0; i < l.length; i++) side[i] = (l[i] - r[i]) / 2;
  return { channels: normalise([side, side]), sampleRate: input.sampleRate };
}

/** The sound's shape, 96 bars: the loudest sample in each slice. Drawn above the player. */
export function peaksOf(channels: Float32Array[], bars = 96): number[] {
  const n = channels[0]?.length ?? 0;
  const step = Math.max(1, Math.floor(n / bars));
  const out: number[] = [];
  for (let b = 0; b < bars; b++) {
    let peak = 0;
    for (const c of channels) for (let i = b * step; i < Math.min(n, (b + 1) * step); i += 8) peak = Math.max(peak, Math.abs(c[i]));
    out.push(peak);
  }
  return out;
}
