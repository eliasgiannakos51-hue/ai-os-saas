import type { Media } from "@/lib/editing/cut-plan";

/**
 * WHAT IS IN A FILE THE PERSON ADDED, and its sound on its own, in the person's browser.
 */
export const MEDIA_ACCEPT = "video/*,audio/*,image/*,.mkv,.mov";
const SPEECH_RATE = 16_000;
const SPEECH_BITS = { numberOfChannels: 1, sampleRate: SPEECH_RATE, bitrate: 24_000 };
const writesOpus = async () => { const mb = await import("mediabunny"); return mb.canEncodeAudio("opus", SPEECH_BITS).catch(() => false); };
/** What is heard is sent for its words in pieces: ten minutes of speech at 24 kbit/s are under two megabytes; where the browser cannot write that, two minutes as they are. */
export const speechPiece = async () => ((await writesOpus()) ? 600 : 120);

/** Null when the browser cannot open it. */
export async function readMedia(file: File, id: string): Promise<Media | null> {
  const name = file.name.replace(/\.[^.]{1,5}$/, "").slice(0, 80) || "·";
  if (file.type.startsWith("image/")) {
    const picture = await createImageBitmap(file).catch(() => null);
    if (!picture) return null;
    const { width, height } = picture;
    picture.close();
    return { id, name, kind: "photo", seconds: 0, width, height, sound: false };
  }
  const mb = await import("mediabunny");
  try {
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
    const [video, audio, seconds] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack(), input.computeDuration()]);
    if (video && !(await video.canDecode())) return null;
    if (!video && !(audio && (await audio.canDecode()))) return null;
    return { id, name, kind: video ? "video" : "audio", seconds: Math.round(seconds * 1000) / 1000, width: video ? await video.getDisplayWidth() : 0, height: video ? await video.getDisplayHeight() : 0, sound: Boolean(audio) };
  } catch {
    return null;
  }
}

/** The sound of a file as one channel, piece by piece: what its words and its quiet parts are found in. */
export async function* speechOf(file: Blob, seconds: number, each: number, signal?: AbortSignal): AsyncGenerator<{ from: number; samples: Float32Array<ArrayBuffer>; rate: number }> {
  const mb = await import("mediabunny");
  const track = await new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS }).getPrimaryAudioTrack();
  if (!track || !(await track.canDecode())) return;
  for (let from = 0; from < seconds; from += each) {
    const length = Math.min(each, seconds - from);
    const mix = new OfflineAudioContext(1, Math.max(1, Math.ceil(length * SPEECH_RATE)), SPEECH_RATE);
    for await (const piece of new mb.AudioBufferSink(track).buffers(from, from + length)) {
      if (signal?.aborted) throw new DOMException("stopped", "AbortError");
      const node = mix.createBufferSource();
      node.buffer = piece.buffer;
      node.connect(mix.destination);
      const when = piece.timestamp - from, skip = Math.max(0, -when);
      if (piece.buffer.duration > skip) node.start(Math.max(0, when), skip);
    }
    yield { from, samples: (await mix.startRendering()).getChannelData(0) as Float32Array<ArrayBuffer>, rate: SPEECH_RATE };
  }
}
/** Small enough to send: Opus in Ogg, or a plain WAV where the browser cannot write it. */
export async function packSpeech(samples: Float32Array<ArrayBuffer>, rate: number): Promise<Blob> {
  const mb = await import("mediabunny");
  if (await writesOpus()) {
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: new mb.OggOutputFormat(), target });
    const audio = new mb.AudioBufferSource({ codec: "opus", bitrate: 24_000 });
    output.addAudioTrack(audio);
    await output.start();
    const buffer = new AudioBuffer({ length: samples.length, numberOfChannels: 1, sampleRate: rate });
    buffer.copyToChannel(samples, 0);
    await audio.add(buffer);
    await output.finalize();
    return new Blob([target.buffer!], { type: "audio/ogg" });
  }
  const { wavBytes } = await import("@/lib/audio/render");
  return new Blob([wavBytes([samples], rate)], { type: "audio/wav" });
}

/** A few small pictures out of a video, or the photo itself: what the one who plans the montage looks at. */
export async function framesOf(file: Blob, media: Media, times: readonly number[], edge = 512): Promise<{ at: number; data: string }[]> {
  const draw = async (source: CanvasImageSource, w: number, h: number) => {
    const k = Math.min(1, edge / Math.max(w, h));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.7 })).arrayBuffer());
    let s = "";
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(s);
  };
  if (media.kind === "photo") {
    const picture = await createImageBitmap(file);
    const data = await draw(picture, picture.width, picture.height);
    picture.close();
    return [{ at: 0, data }];
  }
  const mb = await import("mediabunny");
  const track = await new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS }).getPrimaryVideoTrack();
  if (!track) return [];
  const out: { at: number; data: string }[] = [];
  let n = 0;
  for await (const got of new mb.CanvasSink(track, { poolSize: 1 }).canvasesAtTimestamps([...times])) { const at = times[n++]; if (got) out.push({ at, data: await draw(got.canvas, got.canvas.width, got.canvas.height) }); }
  return out;
}
