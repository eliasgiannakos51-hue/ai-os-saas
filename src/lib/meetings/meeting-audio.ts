import { MEETING_BARS, bitsFor, peaksFrom } from "@/lib/meetings/stage";

/**
 * A RECORDING, MADE SMALL AND KEPT WITH THE PERSON (docs/design/approved/03-Meetings.png).
 * Of whatever size and kind it was, one channel of speech goes to be listened to, and the
 * same small file stays in this browser (IndexedDB) so that the meeting can be heard again
 * here. Nowhere else: the server keeps none of it, and neither does this, once deleted.
 */
const RATE = 16_000;
/** A few minutes at a time, so that an hour of sound is never in memory at once. */
const PIECE = 240;
export type Kept = { blob: Blob; peaks: number[]; seconds: number };

export async function packMeeting(file: Blob, onProgress: (share: number) => void): Promise<Kept> {
  const mb = await import("mediabunny");
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack().catch(() => null);
  if (!track || !(await track.canDecode())) throw new Error("unreadable");
  const seconds = await input.computeDuration(), bitrate = bitsFor(seconds);
  if (!(await mb.canEncodeAudio("opus", { numberOfChannels: 1, sampleRate: RATE, bitrate }).catch(() => false))) throw new Error("no_encoder");
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: new mb.WebMOutputFormat(), target });
  // As many bits as were counted and no more, in pieces of 60 ms: in the usual 20 the file around
  // the sound would be a third of it, and half an hour would not fit in what a request carries.
  const audio = new mb.AudioBufferSource({ codec: "opus", bitrate, bitrateMode: "constant", onEncoderConfig: (config) => { (config as AudioEncoderConfig & { opus?: { frameDuration: number } }).opus = { frameDuration: 60_000 }; } });
  output.addAudioTrack(audio);
  await output.start();
  const loud: number[] = [];
  for (let from = 0; from < seconds; from += PIECE) {
    const length = Math.min(PIECE, seconds - from);
    const mix = new OfflineAudioContext(1, Math.max(1, Math.ceil(length * RATE)), RATE);
    for await (const piece of new mb.AudioBufferSink(track).buffers(from, from + length)) {
      const node = mix.createBufferSource();
      node.buffer = piece.buffer;
      node.connect(mix.destination);
      const when = piece.timestamp - from, skip = Math.max(0, -when);
      if (piece.buffer.duration > skip) node.start(Math.max(0, when), skip);
    }
    const made = await mix.startRendering();
    await audio.add(made);
    const samples = made.getChannelData(0);
    for (let i = 0; i < samples.length; i += RATE / 2) { let most = 0; for (let n = i; n < Math.min(samples.length, i + RATE / 2); n += 7) most = Math.max(most, Math.abs(samples[n])); loud.push(most); }
    onProgress(Math.min(1, (from + length) / seconds));
  }
  await output.finalize();
  return { blob: new Blob([target.buffer!], { type: "audio/webm" }), peaks: peaksFrom(loud, MEETING_BARS), seconds };
}

const NAME = "ionexa-meetings";
function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const ask = indexedDB.open(NAME, 1);
    ask.onupgradeneeded = () => { ask.result.createObjectStore("audio"); };
    ask.onerror = () => reject(ask.error ?? new Error("storage"));
    ask.onsuccess = () => {
      const tx = ask.result.transaction("audio", mode), got = work(tx.objectStore("audio"));
      tx.oncomplete = () => { ask.result.close(); resolve(got.result); };
      tx.onerror = tx.onabort = () => { ask.result.close(); reject(tx.error ?? new Error("storage")); };
    };
  });
}
export const keepSound = (meeting: string, sound: Kept) => run("readwrite", (s) => s.put(sound, meeting));
export const soundOf = (meeting: string): Promise<Kept | null> => run<unknown>("readonly", (s) => s.get(meeting)).then((k) => (k as Kept | undefined) ?? null).catch(() => null);
export const forgetSound = (meeting: string) => run("readwrite", (s) => s.delete(meeting) as IDBRequest<undefined>).catch(() => undefined);
