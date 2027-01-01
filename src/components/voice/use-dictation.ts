"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AUDIO_CONSTRAINTS, PREFERRED_MIME_TYPES, frameRms } from "@/lib/voice/voice-config";
import { PIECE, isVoice, learnRoom, pieceEnds } from "@/lib/voice/dictation";

/**
 * ONE OPEN MICROPHONE, MANY SMALL RECORDINGS (lib/voice/dictation.ts says why). Each piece is a
 * recording of its own, because half of one cannot be opened by anybody; the next starts before
 * the last is closed, so no syllable falls between them. Pieces are written side by side and
 * given in the order they were said. A piece with no voice in it is never sent.
 *
 * `finish()` closes the microphone and waits for what was already said to be written.
 */
export type DictationProblem = "denied" | "unsupported" | "failed";
type Piece = { recorder: MediaRecorder; chunks: Blob[]; from: number; spoke: number };

export function useDictation({ write, onText, onProblem }: {
  /** One piece to text; null when there was nothing in it. Throws to stop: what it threw was already said to the person. */
  write: (audio: Blob, seconds: number) => Promise<string | null>;
  onText: (text: string) => void;
  onProblem: (problem: DictationProblem) => void;
}) {
  const [on, setOn] = useState(false), [writing, setWriting] = useState(0), [level, setLevel] = useState(0);
  const calls = useRef({ write, onText, onProblem });
  calls.current = { write, onText, onProblem };
  const live = useRef<{ stream: MediaStream; context: AudioContext | null; timer: number; piece: Piece; close: () => void } | null>(null);
  const line = useRef<Promise<unknown>>(Promise.resolve()), starting = useRef(false), gone = useRef(false);

  const stop = useCallback(() => {
    const it = live.current;
    if (!it) return;
    live.current = null;
    window.clearInterval(it.timer);
    it.close();
    setOn(false); setLevel(0);
  }, []);

  const start = useCallback(async () => {
    if (live.current || starting.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return calls.current.onProblem("unsupported");
    starting.current = true;
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS }); }
    catch { starting.current = false; return calls.current.onProblem("denied"); }
    starting.current = false;
    if (gone.current) return stream.getTracks().forEach((t) => t.stop());

    const type = PREFERRED_MIME_TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
    const open = (): Piece => {
      const recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32_000 } : undefined), chunks: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.start();
      return { recorder, chunks, from: performance.now(), spoke: 0 };
    };
    /** Closed, and sent if somebody spoke in it. */
    const close = (piece: Piece) => {
      const seconds = Math.max(1, Math.round((performance.now() - piece.from) / 1000)), spoke = piece.spoke >= PIECE.minSpeechMs;
      const audio = new Promise<Blob>((done) => {
        piece.recorder.onstop = () => done(new Blob(piece.chunks, { type: piece.recorder.mimeType || type || "audio/webm" }));
        try { piece.recorder.stop(); } catch { done(new Blob()); }
      });
      if (!spoke) return;
      setWriting((n) => n + 1);
      const text = audio.then((blob) => (blob.size > 0 ? calls.current.write(blob, seconds) : null));
      text.catch(() => undefined);
      line.current = line.current.then(() => text).then((said) => { if (said && !gone.current) calls.current.onText(said); }, () => stop()).finally(() => { if (!gone.current) setWriting((n) => n - 1); });
    };

    let first: Piece;
    try { first = open(); } catch { stream.getTracks().forEach((t) => t.stop()); return calls.current.onProblem("unsupported"); }
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const context = Context ? new Context() : null, ear = context?.createAnalyser() ?? null;
    if (context && ear) { ear.fftSize = 1024; context.createMediaStreamSource(stream).connect(ear); void context.resume().catch(() => undefined); }
    const frame = new Uint8Array(new ArrayBuffer(1024)), began = performance.now();
    let room = 0.01, heardAt = began, last = began;
    const it = {
      stream, context, piece: first,
      close: () => { close(it.piece); stream.getTracks().forEach((t) => t.stop()); void context?.close().catch(() => undefined); },
      timer: window.setInterval(() => {
        const now = performance.now(), step = Math.min(500, now - last);
        last = now;
        let loud = 1;
        if (ear) { ear.getByteTimeDomainData(frame); loud = frameRms(frame); }
        const voice = !ear || isVoice(loud, room);
        if (voice) { heardAt = now; it.piece.spoke += step; } else room = learnRoom(room, loud);
        setLevel((was) => { const next = Math.round(Math.min(1, loud * 8) * 10) / 10; return next === was ? was : next; });
        if (now - began >= PIECE.maxTotalMs || now - heardAt >= PIECE.nobodyMs) return stop();
        if (!pieceEnds({ lastedMs: now - it.piece.from, spokeMs: it.piece.spoke, quietMs: now - heardAt })) return;
        const done = it.piece;
        try { it.piece = open(); } catch { return stop(); }
        close(done);
      }, 50),
    };
    live.current = it;
    // The telephone rang, the headphones were pulled out: the browser ends the sound by itself.
    stream.getAudioTracks()[0]?.addEventListener("ended", () => { if (live.current === it) stop(); });
    setOn(true);
  }, [stop]);

  const finish = useCallback(async () => { stop(); await line.current; }, [stop]);
  // Nothing keeps listening after the page that asked for it is gone.
  useEffect(() => { gone.current = false; return () => { gone.current = true; stop(); }; }, [stop]);
  return { on, writing: writing > 0, level, start, stop, finish };
}
