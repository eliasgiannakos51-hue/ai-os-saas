"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * THE MICROPHONE, asked for once at Start, and how loud the person is.
 *
 * Asking here, by itself, is what gives a clear answer — allowed, refused, or
 * no microphone — where the browser's recogniser only fails later and
 * vaguely. The same line then moves the core with the real voice.
 *
 * On an iPhone or iPad the line is closed again at once: there, an open
 * microphone and the browser's recogniser cannot run together, and hearing
 * the words matters more than drawing them.
 */
export type MicState = "unknown" | "ok" | "denied" | "none";

const isApplePhone = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

export function useMicLevel() {
  const [mic, setMic] = useState<MicState>("unknown");
  const stream = useRef<MediaStream | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const meter = useRef<{ node: AnalyserNode; data: Uint8Array<ArrayBuffer> } | null>(null);

  const close = useCallback(() => {
    for (const t of stream.current?.getTracks() ?? []) t.stop();
    stream.current = null;
    meter.current = null;
    void audio.current?.close().catch(() => {});
    audio.current = null;
  }, []);

  const open = useCallback(async (): Promise<MicState> => {
    close();
    let state: MicState = "ok";
    try {
      const got = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (isApplePhone()) for (const t of got.getTracks()) t.stop();
      else {
        stream.current = got;
        const ctx = new AudioContext();
        audio.current = ctx;
        const node = ctx.createAnalyser();
        node.fftSize = 512;
        ctx.createMediaStreamSource(got).connect(node);
        meter.current = { node, data: new Uint8Array(new ArrayBuffer(node.fftSize)) };
      }
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      state = name === "NotAllowedError" || name === "SecurityError" ? "denied" : "none";
    }
    setMic(state);
    return state;
  }, [close]);

  /** 0..1, read once per frame; null when there is no open line to measure. */
  const read = useCallback((): number | null => {
    const m = meter.current;
    if (!m) return null;
    m.node.getByteTimeDomainData(m.data);
    let sum = 0;
    for (const v of m.data) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / m.data.length) * 5);
  }, []);

  useEffect(() => close, [close]);
  return { mic, open, close, read };
}
