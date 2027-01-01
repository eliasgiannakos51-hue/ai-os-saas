import type { AudioCodec, VideoCodec } from "mediabunny";
import { drawCut, frameFor, type Picture } from "@/lib/editing/cut-draw";
import { duckAt, laidSubs, layout, lengthOf, sourceTime, spokenRanges, totalOf, type Cut, type Media } from "@/lib/editing/cut-plan";
import { stretch } from "@/lib/editing/stretch";

/**
 * THE FINISHED VIDEO, made on the person's device out of their own files: nothing is sent
 * anywhere and nothing is paid. `mediabunny` reads the originals at their full size and
 * writes the file, as fast as the device can and not in real time; the page may be left in
 * the background. MP4 where the browser can write H.264 or the like, WebM elsewhere.
 *
 * With no picture at all (a podcast) the file is a sound: M4A, or Ogg.
 */
export type Exported = { blob: Blob; ext: "mp4" | "webm" | "m4a" | "ogg" };
export const CUT_FPS = 30;
const RATE = 48_000;
/** The sound is mixed in pieces, so that an hour of it is never in memory at once. */
const PIECE = 20;

export async function renderCut(p: { cut: Cut; media: readonly Media[]; file: (id: string) => Promise<Blob>; onProgress: (share: number) => void; signal?: AbortSignal }): Promise<Exported> {
  const mb = await import("mediabunny");
  const { cut } = p;
  const stopped = () => { if (p.signal?.aborted) throw new DOMException("stopped", "AbortError"); };
  const laid = layout(cut), subs = laidSubs(cut), total = totalOf(cut), ranges = spokenRanges(cut);
  if (total <= 0) throw new Error("empty");
  const inputs = new Map<string, InstanceType<typeof mb.Input>>();
  const open = async (id: string) => { const have = inputs.get(id) ?? new mb.Input({ source: new mb.BlobSource(await p.file(id)), formats: mb.ALL_FORMATS }); inputs.set(id, have); return have; };
  const { width, height } = frameFor(cut.ratio, cut.size);
  const pictures = laid.length > 0;

  // -- what this browser can write --
  const bitrate = Math.round(width * height * CUT_FPS * 0.14);
  const soundOf = async (codecs: readonly string[]) => mb.getFirstEncodableAudioCodec((["aac", "opus"] as AudioCodec[]).filter((c) => codecs.includes(c)), { numberOfChannels: 2, sampleRate: RATE, bitrate: 160_000 });
  const mp4 = new mb.Mp4OutputFormat({ fastStart: "in-memory" }), webm = new mb.WebMOutputFormat();
  let format: InstanceType<typeof mb.Mp4OutputFormat> | InstanceType<typeof mb.WebMOutputFormat> | InstanceType<typeof mb.OggOutputFormat> = mp4;
  let ext: Exported["ext"] = pictures ? "mp4" : "m4a", v: VideoCodec | null = null, a: AudioCodec | null = null;
  if (pictures) {
    const choose = async (f: typeof mp4 | typeof webm) => { const can = f.getSupportedCodecs() as string[]; return mb.getFirstEncodableVideoCodec((["avc", "hevc", "vp9", "av1", "vp8"] as VideoCodec[]).filter((c) => can.includes(c)), { width, height, bitrate }); };
    v = await choose(mp4);
    if (!v) { format = webm; ext = "webm"; v = await choose(webm); }
    if (!v) throw new Error("no_encoder");
    a = await soundOf(format.getSupportedCodecs());
  } else {
    a = await mb.getFirstEncodableAudioCodec(["aac"], { numberOfChannels: 2, sampleRate: RATE, bitrate: 160_000 });
    if (!a) { format = new mb.OggOutputFormat(); ext = "ogg"; a = await soundOf(["opus"]); }
    if (!a) throw new Error("no_encoder");
  }
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format, target });
  const canvas = pictures ? new OffscreenCanvas(width, height) : null;
  const video = canvas && v ? new mb.CanvasSource(canvas, { codec: v, bitrate }) : null;
  if (video) output.addVideoTrack(video, { frameRate: CUT_FPS });
  const audio = a ? new mb.AudioBufferSource({ codec: a, bitrate: 160_000 }) : null;
  if (audio) output.addAudioTrack(audio);
  await output.start();

  // -- the sound: the shots' own, the voices over them, the music under them --
  const mixed = async (from: number, seconds: number): Promise<AudioBuffer> => {
    const mix = new OfflineAudioContext(2, Math.max(1, Math.round(seconds * RATE)), RATE);
    const end = from + seconds;
    /** Part of a file, from its second `a` to `b`, heard from `at` on. */
    const put = async (media: string, a: number, b: number, at: number, speed: number, volume: number, more: (gain: GainNode) => void = () => {}) => {
      const first = Math.max(at, from), last = Math.min(at + (b - a) / speed, end);
      if (last - first < 0.001 || volume <= 0) return;
      const track = await (await open(media)).getPrimaryAudioTrack();
      if (!track || !(await track.canDecode())) return;
      const begin = a + (first - at) * speed, stop = a + (last - at) * speed;
      const gain = mix.createGain();
      gain.gain.value = volume;
      more(gain);
      gain.connect(mix.destination);
      const sink = new mb.AudioBufferSink(track);
      if (speed === 1) {
        for await (const piece of sink.buffers(begin, stop)) {
          stopped();
          const node = mix.createBufferSource();
          node.buffer = piece.buffer;
          node.connect(gain);
          const when = first - from + piece.timestamp - begin, skip = Math.max(0, -when);
          const rest = Math.min(piece.buffer.duration, stop - piece.timestamp) - skip;
          if (rest > 0) node.start(Math.max(0, when), skip, rest);
        }
        return;
      }
      // Another speed: the part as one, and then closer together or further apart.
      const whole = new OfflineAudioContext(2, Math.max(1, Math.round((stop - begin) * RATE)), RATE);
      for await (const piece of sink.buffers(begin, stop)) {
        stopped();
        const node = whole.createBufferSource();
        node.buffer = piece.buffer;
        node.connect(whole.destination);
        const when = piece.timestamp - begin, skip = Math.max(0, -when);
        if (piece.buffer.duration > skip) node.start(Math.max(0, when), skip);
      }
      const part = await whole.startRendering();
      const other = stretch([part.getChannelData(0), part.getChannelData(1)], speed);
      const buffer = mix.createBuffer(2, other[0].length, RATE);
      other.forEach((c, n) => buffer.copyToChannel(c, n));
      const node = mix.createBufferSource();
      node.buffer = buffer;
      node.connect(gain);
      node.start(first - from);
    };
    for (const l of laid) await put(l.shot.media, l.shot.from, l.shot.to, l.at, l.shot.speed, l.shot.volume);
    for (const s of cut.sounds) {
      if (s.role === "voice") { await put(s.media, s.from, s.to, s.at, 1, s.volume); continue; }
      // Music goes round until the video ends, lower while somebody speaks, and out with it.
      const turn = s.to - s.from;
      for (let at = s.at + Math.floor(Math.max(0, from - s.at) / turn) * turn; at < Math.min(end, total); at += turn) {
        await put(s.media, s.from, Math.min(s.to, s.from + total - at), at, 1, s.volume, (gain) => {
          const level = (t: number) => s.volume * (s.duck ? duckAt(ranges, t) : 1) * Math.min(1, Math.max(0, (total - t) / 1.5)) * Math.min(1, Math.max(0, (t - s.at) / 0.4 + 0.001));
          const points = Math.max(2, Math.ceil(seconds * 20) + 1);
          gain.gain.setValueCurveAtTime(Float32Array.from({ length: points }, (_, i) => level(from + (i / (points - 1)) * seconds)), 0, seconds);
        });
      }
    }
    return mix.startRendering();
  };
  let heard = 0;
  const soundUntil = async (t: number) => {
    while (audio && heard < Math.min(t, total) - 1e-6) { stopped(); const seconds = Math.min(PIECE, total - heard); await audio.add(await mixed(heard, seconds)); heard += seconds; if (!pictures) p.onProgress(Math.min(0.99, heard / total)); }
  };

  // -- the pictures --
  if (video && canvas) {
    const ctx = canvas.getContext("2d")!;
    const last = Math.round(total * CUT_FPS);
    let frame = 0;
    for (const l of laid) {
      const until = l === laid.at(-1) ? last : Math.round((l.at + lengthOf(l.shot)) * CUT_FPS);
      const m = p.media.find((x) => x.id === l.shot.media);
      const times = Array.from({ length: Math.max(0, until - frame) }, (_, i) => (frame + i) / CUT_FPS);
      const still = m?.kind === "photo" ? await createImageBitmap(await p.file(m.id)) : null;
      const track = still ? null : await (await open(l.shot.media)).getPrimaryVideoTrack();
      if (track && !(await track.canDecode())) throw new Error("unreadable");
      const sink = track ? new mb.CanvasSink(track, { poolSize: 2 }).canvasesAtTimestamps(times.map((t) => sourceTime(l, t))) : null;
      let now: Picture | null = still ? { source: still, width: still.width, height: still.height } : null;
      for (const t of times) {
        stopped();
        await soundUntil(t + 1);
        const got = sink ? ((await sink.next()).value as { canvas: HTMLCanvasElement | OffscreenCanvas } | null | undefined) : null;
        // A moment the file has no frame for keeps the one before.
        if (got) now = { source: got.canvas, width: got.canvas.width, height: got.canvas.height };
        drawCut(ctx, width, height, cut, l, t, now, subs);
        await video.add(frame / CUT_FPS, 1 / CUT_FPS);
        frame++;
        if (frame % 15 === 0) p.onProgress(Math.min(0.99, frame / last));
      }
      await sink?.return?.(undefined);
      still?.close();
    }
  }
  await soundUntil(total);
  await output.finalize();
  p.onProgress(1);
  const type = { mp4: "video/mp4", webm: "video/webm", m4a: "audio/mp4", ogg: "audio/ogg" }[ext];
  return { blob: new Blob([target.buffer!], { type }), ext };
}
