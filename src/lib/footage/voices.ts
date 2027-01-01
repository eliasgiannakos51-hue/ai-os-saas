import "server-only";
import { SPEECH_MODEL, STABILITY, speechUsd, type SpeechStyle } from "@/lib/footage/speech";
import { mp3Ms } from "@/lib/footage/mp3";
import { readPicture, storePicture } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { elevenLabsBase, speechConfigured } from "@/lib/voice/voice-providers";

/**
 * THE VOICES OF AUDIO AND AVATARS: ElevenLabs' own ready-made ones, asked for from the
 * account, so that the list is what can be used today. A voice that somebody made of a
 * person is never listed and never used, whoever's account it is in.
 */
export type ListedVoice = { id: string; name: string; gender: string; age: string; about: string };
export const voicesReady = speechConfigured;

const key = () => process.env.ELEVENLABS_API_KEY ?? "";
const KEEP_MS = 60 * 60_000;
let kept: { at: number; list: ListedVoice[] } | null = null;

export async function listVoices(): Promise<ListedVoice[]> {
  if (!voicesReady()) return [];
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.list;
  try {
    const answer = await fetch(`${elevenLabsBase()}/voices`, { headers: { "xi-api-key": key() }, signal: AbortSignal.timeout(15_000) });
    if (!answer.ok) throw new Error(`voices ${answer.status}`);
    const data = (await answer.json()) as { voices?: { voice_id?: unknown; name?: unknown; category?: unknown; labels?: Record<string, unknown> | null }[] };
    const word = (v: unknown) => (typeof v === "string" ? v.slice(0, 40) : "");
    const list = (data.voices ?? [])
      .filter((v) => v.category === "premade" && typeof v.voice_id === "string" && /^[A-Za-z0-9]{10,40}$/.test(v.voice_id))
      // «Sarah - Mature, Reassuring, Confident» is a name and a description.
      .map((v) => ({ id: v.voice_id as string, name: word(v.name).split(/\s+[-–]\s+/)[0] || "·", gender: word(v.labels?.gender), age: word(v.labels?.age), about: word(v.labels?.descriptive ?? v.labels?.description) }));
    if (list.length > 0) kept = { at: Date.now(), list };
    return list;
  } catch (err) {
    logApiError("speech", err, { stage: "voices" });
    return kept?.list ?? [];
  }
}
/** Asked of the provider's list and not of whoever sends it: a voice that is not ready-made is not spoken with. */
export const isOurs = async (voiceId: string) => (await listVoices()).some((v) => v.id === voiceId);

export type Spoken = { ok: true; data: Buffer; ms: number; usd: number } | { ok: false; kind: "provider" | "refused" | "aborted"; detail: string };
export async function speakLine(p: { text: string; voiceId: string; style: SpeechStyle; signal?: AbortSignal }): Promise<Spoken> {
  try {
    for (let attempt = 0; ; attempt++) {
      const limit = AbortSignal.timeout(90_000);
      const answer = await fetch(`${elevenLabsBase()}/text-to-speech/${p.voiceId}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": key(), "Content-Type": "application/json", Accept: "audio/mpeg" },
        body: JSON.stringify({ text: p.text, model_id: SPEECH_MODEL, voice_settings: { stability: STABILITY[p.style], similarity_boost: 0.75 } }),
        signal: p.signal ? AbortSignal.any([p.signal, limit]) : limit,
      });
      // Too many at once on this account: once it has breathed, again.
      if (answer.status === 429 && attempt < 3) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
      if (!answer.ok) {
        const said = (await answer.text().catch(() => "")).slice(0, 300);
        return { ok: false, kind: /content_against_policy|moderation|safety/i.test(said) ? "refused" : "provider", detail: `${answer.status} ${said}` };
      }
      const data = Buffer.from(await answer.arrayBuffer());
      const ms = mp3Ms(data);
      return ms > 0 ? { ok: true, data, ms, usd: speechUsd(p.text.length) } : { ok: false, kind: "provider", detail: "not an MP3 of the kind that was asked for" };
    }
  } catch (err) {
    return p.signal?.aborted ? { ok: false, kind: "aborted", detail: "stopped" } : { ok: false, kind: "provider", detail: err instanceof Error ? err.name : "failed" };
  }
}

const HELLO: Record<string, string> = {
  el: "Γεια σου. Έτσι ακούγομαι.", en: "Hello. This is how I sound.", de: "Hallo. So klinge ich.", es: "Hola. Así sueno yo.", fr: "Bonjour. Voici ma voix.",
  it: "Ciao. Questa è la mia voce.", pt: "Olá. É assim que eu soo.", ja: "こんにちは。こんな声です。", zh: "你好，这就是我的声音。", ar: "مرحبًا. هكذا يبدو صوتي.",
};
/** How a voice sounds in a language: a few words, spoken once for everybody, kept, and free to hear. */
export async function sampleOf(voiceId: string, language: string): Promise<Buffer | null> {
  const lang = language in HELLO ? language : "en";
  const path = `shared/voices/${voiceId}-${lang}.mp3`;
  const have = await readPicture(path);
  if (have) return have.data;
  if (!(await isOurs(voiceId))) return null;
  const made = await speakLine({ text: HELLO[lang], voiceId, style: "calm" });
  if (!made.ok) { logApiError("speech", new Error(made.detail), { stage: "sample" }); return null; }
  await storePicture(path, made.data, "audio/mpeg", true);
  return made.data;
}
