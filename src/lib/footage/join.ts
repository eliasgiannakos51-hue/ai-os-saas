import type { AudioCodec, VideoCodec } from "mediabunny";
import { markAiVideo } from "@/lib/footage/ai-video-mark";
import type { ClipSize, Ratio } from "@/lib/footage/plan";
import { SAMPLE_RATE, renderScore } from "@/lib/audio/render";
import type { Score } from "@/lib/audio/score";

/**
 * ONE VIDEO OUT OF ITS SCENES, put together in the person's browser: nothing is sent
 * anywhere, and nothing is paid. `mediabunny` (MPL-2.0) reads and writes the files and is
 * loaded only when somebody presses for one.
 *
 *   as they are   when every scene is a clip and there is nothing to add: the clips'
 *                 own frames and sound, one after the other, without being made again.
 *   drawn again   when there are words to set, a 4:5 frame to cut, music to put under, a
 *                 scene that is still a picture, or clips that were made differently.
 *                 As fast as the computer can, not in real time.
 */
export type JoinScene = { picture: string | null; clip: string | null; seconds: number; words: string };
export type Joined = { blob: Blob; ext: "mp4" | "webm"; again: boolean };

const LONG: Record<ClipSize, number> = { "720p": 1280, "1080p": 1920, "2K": 2560, "4K": 3840 };
const FPS = 24;
/** The frame of the file: even numbers, because the encoders want them. */
export function frameOf(ratio: Ratio, size: ClipSize): { width: number; height: number } {
  const [w, h] = ratio.split(":").map(Number);
  const short = (LONG[size] * 9) / 16;
  const even = (n: number) => 2 * Math.round(n / 2);
  return w >= h ? { width: even((short * w) / h), height: even(short) } : { width: even(short), height: even((short * h) / w) };
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** The words of a scene, low in the frame, broken into lines that fit: the player shows them in the same place. */
export function drawWords(ctx: Ctx, words: string, width: number, height: number): void {
  if (!words) return;
  const size = Math.min(width, height) * 0.075;
  ctx.font = `700 ${size}px Inter, "Helvetica Neue", Arial, "Noto Sans", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const most = width * 0.86;
  const lines: string[] = [];
  let line = "";
  // A language without spaces breaks between letters; one with them, between words.
  const pieces = /\s/.test(words.trim()) ? words.trim().split(/(\s+)/) : [...words.trim()];
  for (const p of pieces) {
    if (line.trim() && ctx.measureText(line + p).width > most) { lines.push(line.trim()); line = p.trimStart(); } else line += p;
  }
  if (line.trim()) lines.push(line.trim());
  const step = size * 1.2;
  let y = height * 0.9 - (lines.length - 1) * step;
  ctx.lineJoin = "round";
  ctx.lineWidth = size / 7;
  for (const l of lines) {
    ctx.strokeStyle = "rgb(0 0 0 / 0.7)";
    ctx.strokeText(l, width / 2, y);
    ctx.fillStyle = "white";
    ctx.fillText(l, width / 2, y);
    y += step;
  }
}
/** A picture held for a scene comes slowly nearer, so that a draft is a video and not a slide. */
export const nearer = (at: number, seconds: number) => 1 + 0.06 * Math.min(1, Math.max(0, at / seconds));
function cover(ctx: Ctx, source: CanvasImageSource, sw: number, sh: number, width: number, height: number, zoom: number): void {
  const k = Math.max(width / sw, height / sh) * zoom;
  ctx.drawImage(source, (width - sw * k) / 2, (height - sh * k) / 2, sw * k, sh * k);
}

export async function joinScenes(p: { scenes: readonly JoinScene[]; ratio: Ratio; size: ClipSize; sound: boolean; music: Score | null; credits?: string; onProgress: (share: number) => void; signal?: AbortSignal }): Promise<Joined> {
  const mb = await import("mediabunny");
  const stopped = () => { if (p.signal?.aborted) throw new DOMException("stopped", "AbortError"); };
  const scenes = p.scenes;
  const files = await Promise.all(scenes.map(async (s) => (s.clip ? (await fetch(s.clip, { signal: p.signal })).blob() : null)));
  stopped();
  const open = (b: Blob) => new mb.Input({ source: new mb.BlobSource(b), formats: mb.ALL_FORMATS });
  const inputs = files.map((f) => (f ? open(f) : null));
  const tracks = await Promise.all(inputs.map(async (i) => (i ? { video: await i.getPrimaryVideoTrack(), audio: await i.getPrimaryAudioTrack() } : null)));
  const bytes = (d: AllowSharedBufferSource | undefined) => (d ? Array.from(new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d)).join() : "");

  const finish = async (output: InstanceType<typeof mb.Output>, target: InstanceType<typeof mb.BufferTarget>, ext: "mp4" | "webm", again: boolean): Promise<Joined> => {
    await output.finalize();
    const marked = markAiVideo(new Uint8Array(target.buffer!));
    p.onProgress(1);
    return { blob: new Blob([marked], { type: ext === "mp4" ? "video/mp4" : "video/webm" }), ext, again };
  };

  // -- as they are --
  const plain = !p.music && !p.credits && p.ratio !== "4:5" && scenes.every((s) => s.clip && !s.words) && tracks.every((t) => t?.video);
  if (plain) {
    const first = tracks[0]!;
    const videoConfigs = await Promise.all(tracks.map((t) => t!.video!.getDecoderConfig()));
    const audioConfigs = p.sound ? await Promise.all(tracks.map((t) => t!.audio?.getDecoderConfig() ?? null)) : [];
    const same = (list: readonly (VideoDecoderConfig | AudioDecoderConfig | null)[]) => list.every((c) => JSON.stringify([c?.codec, bytes(c?.description)]) === JSON.stringify([list[0]?.codec, bytes(list[0]?.description)]));
    const sizes = new Set(tracks.map((t) => `${t!.video!.displayWidth}x${t!.video!.displayHeight}`));
    const videoCodec = await first.video!.getCodec(), audioCodec = p.sound && first.audio ? await first.audio.getCodec() : null;
    const mp4 = new mb.Mp4OutputFormat({ fastStart: "in-memory" });
    const fits = (c: string | null) => c !== null && (mp4.getSupportedCodecs() as string[]).includes(c);
    if (same(videoConfigs) && same(audioConfigs) && sizes.size === 1 && fits(videoCodec) && (!audioCodec || fits(audioCodec))) {
      const target = new mb.BufferTarget();
      const output = new mb.Output({ format: mp4, target });
      const video = new mb.EncodedVideoPacketSource(videoCodec as VideoCodec);
      const audio = audioCodec ? new mb.EncodedAudioPacketSource(audioCodec as AudioCodec) : null;
      output.addVideoTrack(video);
      if (audio) output.addAudioTrack(audio);
      await output.start();
      let from = 0;
      for (const [i, t] of tracks.entries()) {
        let end = from;
        for await (const packet of new mb.EncodedPacketSink(t!.video!).packets()) {
          stopped();
          await video.add(packet.clone({ timestamp: from + Math.max(0, packet.timestamp) }), i === 0 ? { decoderConfig: videoConfigs[0]! } : undefined);
          end = Math.max(end, from + packet.timestamp + packet.duration);
        }
        if (audio && t!.audio) for await (const packet of new mb.EncodedPacketSink(t!.audio).packets()) {
          stopped();
          if (packet.timestamp < 0) continue;
          await audio.add(packet.clone({ timestamp: from + packet.timestamp }), i === 0 ? { decoderConfig: audioConfigs[0]! as AudioDecoderConfig } : undefined);
          end = Math.max(end, from + packet.timestamp + packet.duration);
        }
        from = end;
        p.onProgress((i + 1) / (tracks.length + 1));
      }
      return finish(output, target, "mp4", false);
    }
  }

  // -- drawn again --
  const { width, height } = frameOf(p.ratio, p.size);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  const bitrate = Math.round(width * height * FPS * 0.16);
  const choose = async (format: InstanceType<typeof mb.Mp4OutputFormat> | InstanceType<typeof mb.WebMOutputFormat>) => {
    const supported = format.getSupportedCodecs() as string[];
    const v = await mb.getFirstEncodableVideoCodec((["avc", "hevc", "vp9", "av1", "vp8"] as VideoCodec[]).filter((c) => supported.includes(c)), { width, height, bitrate });
    const a = await mb.getFirstEncodableAudioCodec((["aac", "opus"] as AudioCodec[]).filter((c) => supported.includes(c)), { numberOfChannels: 2, sampleRate: 48_000, bitrate: 160_000 });
    return v ? { v, a } : null;
  };
  const asMp4 = new mb.Mp4OutputFormat({ fastStart: "in-memory" }), asWebm = new mb.WebMOutputFormat();
  const inMp4 = await choose(asMp4);
  const codecs = inMp4 ?? (await choose(asWebm));
  if (!codecs) throw new Error("no_encoder");
  const ext = inMp4 ? "mp4" : "webm";
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: inMp4 ? asMp4 : asWebm, target });
  const video = new mb.CanvasSource(canvas, { codec: codecs.v, bitrate });
  output.addVideoTrack(video, { frameRate: FPS });
  const wantsSound = codecs.a !== null && (p.sound || p.music !== null);
  const audio = wantsSound ? new mb.AudioBufferSource({ codec: codecs.a!, bitrate: 160_000 }) : null;
  if (audio) output.addAudioTrack(audio);
  await output.start();

  const score = p.music ? await renderScore(p.music) : null;
  const closing = p.credits ? 3 : 0;
  const total = scenes.reduce((n, s) => n + s.seconds, 0) + closing;
  let from = 0;
  let frame = 0;
  /** One scene's sound: its clip's own, and the music under it, as loud as leaves the voices in front. */
  const soundOf = async (i: number, seconds: number, at: number): Promise<AudioBuffer> => {
    const mix = new OfflineAudioContext(2, Math.round(seconds * 48_000), 48_000);
    const track = p.sound ? tracks[i]?.audio : null;
    if (track && (await track.canDecode())) for await (const piece of new mb.AudioBufferSink(track).buffers()) {
      if (piece.timestamp >= seconds) break;
      const node = mix.createBufferSource();
      node.buffer = piece.buffer;
      node.connect(mix.destination);
      node.start(Math.max(0, piece.timestamp));
    }
    if (score) {
      const buffer = mix.createBuffer(2, score[0].length, SAMPLE_RATE);
      score.forEach((c, n) => buffer.copyToChannel(new Float32Array(c), n));
      const node = mix.createBufferSource(), level = mix.createGain();
      node.buffer = buffer;
      node.loop = true;
      const loud = track ? 0.28 : 0.8;
      level.gain.setValueAtTime(at === 0 ? 0 : loud, 0);
      if (at === 0) level.gain.linearRampToValueAtTime(loud, 0.6);
      if (at + seconds >= total - 0.01) { level.gain.setValueAtTime(loud, Math.max(0, seconds - 2)); level.gain.linearRampToValueAtTime(0, seconds); }
      node.connect(level).connect(mix.destination);
      node.start(0, at % buffer.duration);
    }
    return mix.startRendering();
  };
  for (const [i, s] of scenes.entries()) {
    stopped();
    const still = s.clip || !s.picture ? null : await createImageBitmap(await (await fetch(s.picture, { signal: p.signal })).blob());
    const track = tracks[i]?.video ?? null;
    const frames = Math.round(s.seconds * FPS);
    const times = Array.from({ length: frames }, (_, n) => n / FPS);
    const sink = track ? new mb.CanvasSink(track, { width, height, fit: "cover", poolSize: 2 }).canvasesAtTimestamps(times) : null;
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, width, height);
    for (let n = 0; n < frames; n++) {
      stopped();
      const got = sink ? ((await sink.next()).value as { canvas: HTMLCanvasElement | OffscreenCanvas } | null | undefined) : null;
      if (got) ctx.drawImage(got.canvas, 0, 0, width, height);
      else if (still) cover(ctx, still, still.width, still.height, width, height, nearer(n / FPS, s.seconds));
      // A moment the clip has no frame for keeps the one before, its words already on it.
      if (got || still) drawWords(ctx, s.words, width, height);
      await video.add(frame / FPS, 1 / FPS);
      frame++;
      if (n % 12 === 0) p.onProgress(Math.min(0.99, (from + n / FPS) / total));
    }
    still?.close();
    if (audio) await audio.add(await soundOf(i, frames / FPS, from));
    from += frames / FPS;
  }
  if (closing) {
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "white";
    ctx.textAlign = "center";
    const size = Math.min(width, height) * 0.045;
    ctx.font = `500 ${size}px Inter, "Helvetica Neue", Arial, sans-serif`;
    p.credits!.split("\n").forEach((l, n, all) => ctx.fillText(l, width / 2, height / 2 + (n - (all.length - 1) / 2) * size * 1.7, width * 0.9));
    for (let n = 0; n < closing * FPS; n++) { await video.add(frame / FPS, 1 / FPS); frame++; }
    if (audio) await audio.add(await soundOf(-1, closing, from));
  }
  return finish(output, target, ext, true);
}
