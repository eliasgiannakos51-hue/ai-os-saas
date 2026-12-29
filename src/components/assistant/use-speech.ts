"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * EARS AND VOICE FOR THE ASSISTANT, from the browser itself.
 *
 * Ears: the browser's own speech recognition (Chrome, Edge, Safari) —
 * free, live, and the only kind that can listen for a name between turns.
 * Where a browser has none, `supported` is false and the shell records a
 * clip for api/voice/transcribe instead (components/voice/use-recorder.ts).
 *
 * Voice: the browser's own speech in the page's language. It costs
 * nothing and starts at once; while it speaks the ears are paused, so the
 * assistant never hears itself and answers its own sentence.
 */

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function recognitionClass(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** The speech-recognition language for an IONEXA locale. */
export function speechLang(locale: string): string {
  const map: Record<string, string> = { el: "el-GR", en: "en-US", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", pt: "pt-PT", nl: "nl-NL", tr: "tr-TR", ar: "ar-SA", ja: "ja-JP", zh: "zh-CN" };
  return map[locale] ?? "en-US";
}

export function useSpeech(locale: string, handlers: { onFinal: (text: string) => void; onInterim?: (text: string) => void; onDenied?: () => void }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  /** Listening wanted: keeps a continuous session alive across the browser's own pauses. */
  const wantRef = useRef<{ on: boolean; continuous: boolean }>({ on: false, continuous: false });
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const speakingRef = useRef(false);

  useEffect(() => {
    setSupported(recognitionClass() !== null);
  }, []);

  const begin = useCallback(() => {
    const Klass = recognitionClass();
    if (!Klass || speakingRef.current) return;
    const rec = new Klass();
    rec.lang = speechLang(locale);
    rec.continuous = wantRef.current.continuous;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0].transcript.trim();
        if (r.isFinal) { if (text) handlersRef.current.onFinal(text); }
        else interim += `${text} `;
      }
      handlersRef.current.onInterim?.(interim.trim());
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        wantRef.current.on = false;
        handlersRef.current.onDenied?.();
      }
    };
    rec.onend = () => {
      recRef.current = null;
      // The browser ends a session after a silence; a continuous listener starts the next one.
      if (wantRef.current.on && wantRef.current.continuous && !speakingRef.current) window.setTimeout(begin, 250);
      else setListening(false);
    };
    try {
      rec.start();
      recRef.current = rec;
      setListening(true);
    } catch {
      setListening(false);
    }
  }, [locale]);

  const listen = useCallback((continuous: boolean) => {
    wantRef.current = { on: true, continuous };
    recRef.current?.abort();
    begin();
  }, [begin]);

  const stopListening = useCallback(() => {
    wantRef.current.on = false;
    recRef.current?.stop();
    recRef.current = null;
    setListening(false);
  }, []);

  const hush = useCallback(() => {
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
  }, []);

  /** Says it aloud; resolves when it has been said or was cut off. */
  const say = useCallback((text: string): Promise<void> => {
    return new Promise((resolve) => {
      const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
      if (!synth || !text.trim()) return resolve();
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const lang = speechLang(locale);
      u.lang = lang;
      const voice = synth.getVoices().find((v) => v.lang === lang) ?? synth.getVoices().find((v) => v.lang.startsWith(lang.slice(0, 2)));
      if (voice) u.voice = voice;
      // The ears pause while it speaks, and come back as they were.
      const resume = wantRef.current.on && wantRef.current.continuous;
      recRef.current?.abort();
      recRef.current = null;
      speakingRef.current = true;
      setSpeaking(true);
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(guard);
        speakingRef.current = false;
        setSpeaking(false);
        if (resume && wantRef.current.on) window.setTimeout(begin, 200);
        resolve();
      };
      u.onend = done;
      u.onerror = done;
      // Some browsers never fire onend (Safari now and then, a browser with
      // no voices at all): the sentence's own length decides when it is over.
      const guard = window.setTimeout(done, Math.min(30_000, 1500 + text.length * 90));
      synth.speak(u);
    });
  }, [begin, locale]);

  useEffect(() => () => {
    wantRef.current.on = false;
    recRef.current?.abort();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  return { supported, listening, speaking, listen, stopListening, say, hush };
}
