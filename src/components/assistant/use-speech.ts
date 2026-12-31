"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * EARS AND VOICE FOR THE ASSISTANT, from the browser itself.
 *
 * Ears: the browser's own speech recognition (Chrome, Edge, Safari) — free,
 * live, and the only kind that can listen for a name between turns. Where a
 * browser has none, `supported` is false and the brain records a clip for
 * api/voice/transcribe instead (components/voice/use-recorder.ts).
 *
 * EVERY WAY THE EARS CAN FAIL IS SAID (2026-12-31). Until then only a refused
 * permission was reported: a browser whose recogniser could not reach its
 * service ("network"), found no microphone ("audio-capture"), heard nothing
 * ("no-speech") or never answered at all said nothing, and the page stayed on
 * «Ακούει» for ever — the owner's «ούτε να του μιλήσεις δεν μπορείς».
 *
 * Voice: the browser's own speech, a sentence at a time (lib/assistant/speakable.ts),
 * so the first is heard while the rest is still being written. unlock() has to
 * run inside a press: Safari, and every browser on an iPhone, refuse to speak
 * until the page has spoken once from one. That press is «Start».
 *
 * WHILE IT SPEAKS (2026-12-31): with `over` the ears stay open and everything
 * they hear goes there, with what is being said, because most of it is its own
 * voice coming back (lib/assistant/barge.ts tells the two apart). Without it —
 * a phone, where listening cuts the sound, or a person who turned it off —
 * they are paused.
 *
 * AFTER IT SPOKE the open ears stay open, so an answer given at once is heard
 * (starting a new session leaves half a second deaf). A sentence that began
 * while the voice could still be in it goes through `own` first, which leaves
 * only the person's part.
 */

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

/** denied: the person or the browser refused the microphone. service: this
 *  browser's recogniser is off, unreachable or does not answer. noMic: there is
 *  no microphone. silence: nothing was heard. language: it cannot hear this one. */
export type MicProblem = "denied" | "service" | "noMic" | "silence" | "language";

const PROBLEMS: Record<string, MicProblem> = {
  "not-allowed": "denied", "service-not-allowed": "service", network: "service", "audio-capture": "noMic", "no-speech": "silence", "language-not-supported": "language",
};
/** A sentence first heard this soon after the voice ended may still be the voice. */
const TAIL_MS = 700;
/** The recogniser has this long to say it started before it counts as dead. */
const START_WITHIN_MS = 5000;

function recognitionClass(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const LANG_TAGS: Record<string, string> = { el: "el-GR", en: "en-US", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", pt: "pt-PT", nl: "nl-NL", tr: "tr-TR", ar: "ar-SA", ja: "ja-JP", zh: "zh-CN" };
/** The speech-recognition language for an IONEXA locale. */
export function speechLang(locale: string): string {
  return LANG_TAGS[locale] ?? "en-US";
}

/** The browser's best voice for a language: a natural one before a plain one, on this device before over the network. */
export function bestVoice(voices: readonly SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | null {
  const same = (a: string, b: string) => a.replace("_", "-").localeCompare(b, "en", { sensitivity: "base" }) === 0;
  const fit = voices.filter((v) => same(v.lang.slice(0, 2), lang.slice(0, 2)));
  const score = (v: SpeechSynthesisVoice) => (same(v.lang, lang) ? 4 : 0) + (/natural|premium|enhanced|neural|siri/i.test(v.name) ? 3 : 0) + (/google/i.test(v.name) ? 1 : 0);
  return [...fit].sort((a, b) => score(b) - score(a))[0] ?? null;
}

export type Caption = { text: string; /** how many characters of it have been said */ said: number } | null;
/** Fetches a sentence in the studio voice; null when it cannot, and the browser's own is used. */
type StudioVoice = (text: string) => Promise<string | null>;

export function useSpeech(opts: {
  lang: string;
  rate: number;
  pitch: number;
  studio: StudioVoice | null;
  onFinal: (text: string) => void;
  onInterim?: (text: string) => void;
  onProblem?: (problem: MicProblem) => void;
  /** A single listen ended and nothing was heard. */
  onQuiet?: () => void;
  /** Hears what is said over its own voice; null keeps the ears shut while it speaks. */
  over?: ((text: string, final: boolean, saying: string) => void) | null;
  /** The person's part of a sentence that may have begun in its own voice; "" for none. */
  own?: (text: string, saying: string) => string;
}) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [caption, setCaption] = useState<Caption>(null);
  const [hasVoice, setHasVoice] = useState<boolean | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const recRef = useRef<Recognition | null>(null);
  /** Listening wanted: keeps a continuous session alive across the browser's own pauses. */
  const wantRef = useRef<{ on: boolean; continuous: boolean }>({ on: false, continuous: false });
  const speakingRef = useRef(false);
  /** 0..1, raised at each spoken word and falling after it; the core moves with it. */
  const beatRef = useRef(0);
  const failures = useRef(0);
  /** The sentence it is saying and the two before it: an echo arrives late. */
  const saying = useRef<string[]>([]);
  /** When the voice last ended by itself. */
  const quietAt = useRef(-Infinity);

  useEffect(() => {
    setSupported(recognitionClass() !== null);
    const synth = window.speechSynthesis as SpeechSynthesis | undefined;
    if (!synth) { setHasVoice(false); return; }
    // The list arrives late in Chrome: asked now, and again when it says so.
    const look = () => { const all = synth.getVoices(); if (all.length > 0) setHasVoice(bestVoice(all, opts.lang) !== null); };
    look();
    synth.addEventListener?.("voiceschanged", look);
    return () => synth.removeEventListener?.("voiceschanged", look);
  }, [opts.lang]);

  // ------------------------------------------------------------ ears
  const begin = useCallback(() => {
    const Klass = recognitionClass();
    if (!Klass || (speakingRef.current && !optsRef.current.over) || recRef.current) return;
    const rec = new Klass();
    rec.lang = optsRef.current.lang;
    rec.continuous = wantRef.current.continuous;
    rec.interimResults = true;
    let heard = false;
    let problem: MicProblem | null = null;
    /** When each sentence still being heard was first heard. */
    const since = new Map<number, number>();
    const watch = window.setTimeout(() => { problem = "service"; rec.abort(); if (recRef.current === rec) rec.onend?.(); }, START_WITHIN_MS);
    rec.onstart = () => { window.clearTimeout(watch); setListening(true); };
    rec.onresult = (e) => {
      window.clearTimeout(watch);
      failures.current = 0;
      if (recRef.current !== rec) return; // a session already thrown away
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        let text = e.results[i][0].transcript.trim();
        const from = since.get(i) ?? performance.now();
        if (e.results[i].isFinal) since.delete(i); else since.set(i, from);
        // Asked again for each piece: the one before may just have silenced it.
        if (speakingRef.current) { if (text) optsRef.current.over?.(text, e.results[i].isFinal, saying.current.join(" ")); continue; }
        if (from < quietAt.current + TAIL_MS && optsRef.current.own) text = optsRef.current.own(text, saying.current.join(" "));
        if (e.results[i].isFinal) { if (text) { heard = true; optsRef.current.onFinal(text); } }
        else interim += `${text} `;
      }
      optsRef.current.onInterim?.(interim.trim());
    };
    rec.onerror = (e) => { if (e.error !== "aborted") problem = PROBLEMS[e.error] ?? "service"; };
    rec.onend = () => {
      window.clearTimeout(watch);
      if (recRef.current !== rec) return; // replaced or stopped by us
      recRef.current = null;
      const { on, continuous } = wantRef.current;
      if (problem && problem !== "silence") {
        // A dropped line comes back by itself twice; after that it is said.
        failures.current += 1;
        if (problem === "service" && on && continuous && failures.current <= 2) { window.setTimeout(begin, 800 * failures.current); return; }
        wantRef.current.on = false;
        setListening(false);
        optsRef.current.onProblem?.(problem);
        return;
      }
      // The browser ends a session after a silence; a continuous listener starts the next one.
      if (on && continuous && (!speakingRef.current || optsRef.current.over)) { window.setTimeout(begin, 250); return; }
      setListening(false);
      if (on && !continuous) { wantRef.current.on = false; if (!heard) optsRef.current.onQuiet?.(); }
    };
    recRef.current = rec;
    try { rec.start(); } catch { window.clearTimeout(watch); recRef.current = null; setListening(false); optsRef.current.onProblem?.("service"); }
  }, []);

  const drop = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    try { rec?.abort(); } catch { /* already over */ }
  }, []);

  const listen = useCallback((continuous: boolean) => {
    wantRef.current = { on: true, continuous };
    failures.current = 0;
    drop();
    begin();
  }, [begin, drop]);

  const stopListening = useCallback(() => {
    wantRef.current.on = false;
    drop();
    setListening(false);
  }, [drop]);

  // ------------------------------------------------------------ voice
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const queue = useRef<{ items: string[]; closed: boolean; running: boolean; run: number; done: (() => void)[] }>({ items: [], closed: true, running: false, run: 0, done: [] });

  /** One sentence in the browser's voice; resolves when it ended, was cut, or never reported back. */
  const sayOne = useCallback((text: string): Promise<void> => new Promise((resolve) => {
    const synth = window.speechSynthesis as SpeechSynthesis | undefined;
    if (!synth) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    utterRef.current = u; // kept: a collected utterance never says it ended
    const { lang, rate, pitch } = optsRef.current;
    u.lang = lang; u.rate = rate; u.pitch = pitch;
    const voice = bestVoice(synth.getVoices(), lang);
    if (voice) u.voice = voice;
    let over = false;
    const end = () => { if (over) return; over = true; window.clearTimeout(guard); resolve(); };
    const guard = window.setTimeout(end, 2500 + (text.length * 110) / rate);
    u.onboundary = (e) => { beatRef.current = 1; setCaption({ text, said: Math.min(text.length, e.charIndex + (e.charLength || 4)) }); };
    u.onend = end;
    u.onerror = end;
    synth.resume(); // Chrome can be left paused by an earlier cancel
    synth.speak(u);
  }), []);

  /** One sentence as a clip from the studio voice. */
  const playOne = useCallback((url: string, text: string): Promise<void> => new Promise((resolve) => {
    const a = audioRef.current ?? new Audio();
    audioRef.current = a;
    urlRef.current = url;
    let over = false;
    const end = () => { if (over) return; over = true; window.clearTimeout(guard); a.onended = a.onerror = a.ontimeupdate = null; URL.revokeObjectURL(url); resolve(); };
    const guard = window.setTimeout(end, 60_000);
    a.ontimeupdate = () => { beatRef.current = 0.9; if (a.duration > 0) setCaption({ text, said: Math.round((text.length * a.currentTime) / a.duration) }); };
    a.onended = end;
    a.onerror = end;
    a.src = url;
    a.play().catch(end);
  }), []);

  const pump = useCallback(async () => {
    const q = queue.current;
    if (q.running) return;
    q.running = true;
    const run = q.run;
    const resume = wantRef.current.on && wantRef.current.continuous;
    if (!resume || !optsRef.current.over) drop();
    speakingRef.current = true;
    while (q.run === run) {
      const text = q.items.shift();
      if (text === undefined) {
        if (q.closed) break;
        await new Promise((r) => window.setTimeout(r, 40));
        continue;
      }
      setCaption({ text, said: 0 });
      saying.current = [...saying.current.slice(-2), text];
      const url = optsRef.current.studio ? await optsRef.current.studio(text) : null;
      if (q.run !== run) { if (url) URL.revokeObjectURL(url); break; }
      if (url) await playOne(url, text); else await sayOne(text);
    }
    if (q.run !== run) return; // hushed: hush() has already tidied up
    q.running = false;
    speakingRef.current = false;
    setCaption(null);
    const kept = recRef.current !== null && Boolean(optsRef.current.over);
    if (kept) quietAt.current = performance.now();
    else drop();
    for (const d of q.done.splice(0)) d();
    if (resume && wantRef.current.on) { if (!kept) window.setTimeout(begin, 250); }
    else setListening(false);
  }, [begin, drop, playOne, sayOne]);

  /** Start saying something whose end is not known yet. */
  const open = useCallback(() => { queue.current.closed = false; void pump(); }, [pump]);
  const push = useCallback((parts: string[]) => { queue.current.items.push(...parts); }, []);
  /** No more is coming; resolves when the last of it was said or cut off. */
  const close = useCallback((): Promise<void> => {
    const q = queue.current;
    q.closed = true;
    return q.running ? new Promise((r) => q.done.push(r)) : Promise.resolve();
  }, []);

  /** Silence, now. `mid`: the person is in the middle of a sentence that silenced it, so the ears that heard its beginning stay for the rest. */
  const hush = useCallback((mid = false) => {
    const q = queue.current;
    const resume = q.running && wantRef.current.on && wantRef.current.continuous;
    quietAt.current = -Infinity;
    if (q.running && !mid) drop();
    q.run += 1;
    q.items = [];
    q.closed = true;
    q.running = false;
    speakingRef.current = false;
    window.speechSynthesis?.cancel();
    audioRef.current?.pause();
    audioRef.current?.onended?.(new Event("ended"));
    setCaption(null);
    for (const d of q.done.splice(0)) d();
    if (resume) window.setTimeout(begin, 250);
  }, [begin, drop]);

  /** Called from a press: lets this page make sound later, without one. */
  const unlock = useCallback(() => {
    try {
      const synth = window.speechSynthesis as SpeechSynthesis | undefined;
      if (synth) { synth.cancel(); const u = new SpeechSynthesisUtterance(" "); u.volume = 0; synth.speak(u); }
      const a = audioRef.current ?? new Audio();
      audioRef.current = a;
      a.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
      void a.play().catch(() => {});
    } catch { /* a browser with no sound at all still shows its words */ }
  }, []);

  useEffect(() => () => {
    wantRef.current.on = false;
    queue.current.run += 1;
    drop();
    audioRef.current?.pause();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, [drop]);

  return useMemo(() => ({ supported, listening, caption, hasVoice, beatRef, listen, stopListening, open, push, close, hush, unlock }),
    [supported, listening, caption, hasVoice, listen, stopListening, open, push, close, hush, unlock]);
}
