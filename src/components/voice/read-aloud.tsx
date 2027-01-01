"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Square, Volume2 } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { useCredits } from "@/components/credits/credits-context";
import { useVoiceAvailability } from "@/components/voice/voice-availability";
import { useVoiceErrorText } from "@/components/voice/use-voice-error-text";
import { keepReading, readReading, readingParts } from "@/lib/voice/reading";
import { PLAYBACK_RATES, type VoiceKey } from "@/lib/voice/voice-config";
import { SPOKEN_CHARS_PER_MINUTE } from "@/lib/voice/voice-pricing";

/**
 * «ΔΙΑΒΑΣΕ ΤΟ», one button in the row under an answer (docs/MASTER.md 3.6 and 13.3, the switch
 * "chat-stage"). Its price is on it before it is pressed. Pressed again it stops, and so does
 * whatever else was being read: one voice at a time in the page. The sound is never kept.
 */
let hush: (() => void) | null = null;
/** A moment of silence, one sample long. */
const NOTHING = "data:audio/wav;base64,UklGRiUAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQIAAAAAAA==";

export function useReading(onFault: (body: unknown) => void, onCharged: () => void) {
  const [state, setState] = useState<"off" | "fetching" | "reading">("off");
  const turn = useRef(0), sound = useRef<HTMLAudioElement | null>(null), calls = useRef({ onFault, onCharged });
  calls.current = { onFault, onCharged };
  const stop = useCallback(() => {
    turn.current += 1;
    sound.current?.pause();
    sound.current = null;
    setState("off");
  }, []);
  useEffect(() => stop, [stop]);

  const read = useCallback(async (parts: string[], voice: VoiceKey, rate: number) => {
    hush?.();
    const mine = ++turn.current, here = () => turn.current === mine;
    hush = stop;
    const fetchPart = async (text: string) => {
      const answer = await fetch("/api/voice/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, voice }) }).catch(() => null);
      if (!answer?.ok) { if (here()) { calls.current.onFault(answer ? await answer.json().catch(() => null) : null); stop(); } return null; }
      if (Number(answer.headers.get("X-Voice-Credits") ?? 0) > 0) calls.current.onCharged();
      return URL.createObjectURL(await answer.blob());
    };
    setState("fetching");
    // One element for the whole answer, started in the press itself: an iPhone plays later only
    // what a finger has already played, and the first words come from the server a second after.
    const audio = new Audio(NOTHING);
    sound.current = audio;
    void audio.play().catch(() => undefined);
    let next: Promise<string | null> = fetchPart(parts[0]);
    for (let i = 0; i < parts.length && here(); i += 1) {
      const url = await next;
      if (!url) return;
      if (here()) {
        if (i + 1 < parts.length) next = fetchPart(parts[i + 1]);
        audio.src = url; audio.playbackRate = rate;
        setState("reading");
        await new Promise<void>((done) => {
          audio.onended = () => done(); audio.onerror = () => done(); audio.onpause = () => { if (!audio.ended && !here()) done(); };
          audio.play().catch(() => done());
        });
      }
      URL.revokeObjectURL(url);
    }
    if (here()) { sound.current = null; setState("off"); }
  }, [stop]);
  const speed = useCallback((rate: number) => { if (sound.current) sound.current.playbackRate = rate; }, []);
  return { state, read, stop, speed };
}

export function ReadAloud({ text, className }: { text: string; className: string }) {
  const t = useTranslations("voice"), { addToast } = useToast(), { refresh } = useCredits(), availability = useVoiceAvailability(), say = useVoiceErrorText();
  const [rate, setRate] = useState(1);
  const voice = useReading((body) => addToast(body ? say(body as Parameters<typeof say>[0]) : t("errors.failed"), "error"), refresh);
  if (!availability.speakAvailable || !availability.hasMinutes) return null;
  const parts = readingParts(text);
  if (parts.length === 0) return null;
  const credits = Math.max(1, Math.ceil((parts.reduce((n, p) => n + p.length, 0) / SPOKEN_CHARS_PER_MINUTE) * availability.creditsPerMinute.speak));
  const press = () => {
    if (voice.state !== "off") { voice.stop(); availability.refresh(); return; }
    const kept = readReading();
    setRate(kept.rate);
    void voice.read(parts, kept.voice, kept.rate);
  };
  const faster = () => {
    const at = PLAYBACK_RATES.findIndex((r) => r === rate), next = PLAYBACK_RATES[(at + 1) % PLAYBACK_RATES.length];
    setRate(next); voice.speed(next); keepReading({ ...readReading(), rate: next });
  };
  return (
    <>
      <button type="button" onClick={press} aria-label={voice.state === "off" ? t("reading.read", { credits }) : t("reading.stop")} title={voice.state === "off" ? t("reading.read", { credits }) : t("reading.stop")} data-testid="answer-read" data-state={voice.state} className={`${className} !w-auto min-w-[44px] gap-1.5 px-2 ${voice.state === "off" ? "" : "text-foreground"}`}>
        {voice.state === "fetching" ? <ThinkingIndicator size="sm" tone="accent" /> : voice.state === "reading" ? <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
        {voice.state === "off" && <span className="text-[11px] tabular-nums" aria-hidden="true">{t("reading.price", { credits })}</span>}
      </button>
      {voice.state !== "off" && <button type="button" onClick={faster} aria-label={t("speed")} data-testid="answer-read-speed" className={`${className} text-xs tabular-nums`}>{rate}×</button>}
    </>
  );
}
