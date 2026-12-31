"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * WHAT THE ASSISTANT SEES: the person's screen, shared through the browser's
 * own picker, or the camera. Both open only on a press, the browser shows its
 * own sign while they are open, and closing the page closes them.
 *
 * WHAT LEAVES IS ONE PICTURE AT A TIME. The stream stays on this device;
 * snap() takes one frame, and that frame goes with a question
 * (lib/chat/attach-client.ts, into the person's own private folder). While it
 * is open every question takes the picture of that moment, and a watch
 * (use-watch.ts) takes one when something changed; the page says both.
 */
export type SightKind = "screen" | "camera";
export type SightProblem = "denied" | "unsupported" | "failed";

/** The longest side sent: enough to read a screen's text, no more than the model takes. */
const LONGEST = 1568;

export function useSight() {
  const [open, setOpen] = useState<SightKind | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const eye = useRef<HTMLVideoElement | null>(null);

  const close = useCallback(() => {
    for (const t of streamRef.current?.getTracks() ?? []) t.stop();
    streamRef.current = null;
    if (eye.current) eye.current.srcObject = null;
    setStream(null);
    setOpen(null);
  }, []);

  const start = useCallback(async (kind: SightKind): Promise<SightProblem | null> => {
    const media = navigator.mediaDevices as MediaDevices | undefined;
    if (!media || (kind === "screen" && !media.getDisplayMedia)) return "unsupported";
    close();
    try {
      const got = kind === "screen"
        ? await media.getDisplayMedia({ video: true, audio: false })
        : await media.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      streamRef.current = got;
      // The browser's own «Stop sharing» ends it too.
      got.getVideoTracks()[0]?.addEventListener("ended", close);
      const v = eye.current ?? document.createElement("video");
      eye.current = v;
      v.muted = true;
      v.playsInline = true;
      v.srcObject = got;
      await v.play();
      setStream(got);
      setOpen(kind);
      return null;
    } catch (err) {
      close();
      return err instanceof DOMException && err.name === "NotAllowedError" ? "denied" : "failed";
    }
  }, [close]);

  /** What is open now, to be compared on the page and nowhere else. */
  const frame = useCallback((): HTMLVideoElement | null => (streamRef.current && eye.current?.videoWidth ? eye.current : null), []);

  /** One frame of what is open now, as a picture file. */
  const snap = useCallback(async (): Promise<File | null> => {
    const v = eye.current;
    if (!v || !streamRef.current || !v.videoWidth) return null;
    const k = Math.min(1, LONGEST / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * k);
    c.height = Math.round(v.videoHeight * k);
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.86));
    return blob ? new File([blob], "view.jpg", { type: "image/jpeg" }) : null;
  }, []);

  useEffect(() => close, [close]);
  return { open, stream, start, close, snap, frame };
}
